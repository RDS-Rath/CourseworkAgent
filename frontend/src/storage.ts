// Desktop persistence adapter over the native Tauri commands. Independent of UI state.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const DEBOUNCE_MS = 250;
const MAX_WAIT_MS = 1500;
const STALE_CODE = "(code: stale-revision)";

/** The stored workspace row as returned by the native layer. */
export interface WorkspaceRow {
  snapshot: string | null;
  revision: number;
  path: string;
  hasBackup: boolean;
}

export type SaveStatus = "saving" | "saved" | "error";
/** A snapshot, or a function that produces it only when the write actually starts. */
export type SnapshotSource = string | (() => string);
interface Pending {
  snapshot: SnapshotSource;
  purgeSeq: number;
}

// Only fixed native messages ending in "(code: ...)" pass through, so errors never carry workspace content.
function safeMessage(err: unknown, fallback: string): string {
  return typeof err === "string" && /\(code: [a-z-]+\)$/.test(err) ? err : fallback;
}

async function call<T>(command: string, fallback: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (err) {
    throw new Error(safeMessage(err, fallback));
  }
}

/** True when running inside the Tauri desktop shell. */
export function isDesktop(): boolean {
  return isTauri();
}

/** Loads the current snapshot (null for a new workspace) and its revision. */
export async function loadWorkspace(): Promise<WorkspaceRow> {
  return call<WorkspaceRow>("load_workspace", "The workspace could not be loaded. (code: load-failed)");
}

/** Loads the previous snapshot kept as a backup, if any. */
export async function loadBackup(): Promise<string | null> {
  return call<string | null>("load_backup", "The workspace backup could not be loaded. (code: load-failed)");
}

/**
 * Intercepts window close requests: the close is always prevented and `handler` runs instead.
 * Call `destroyWindow()` once it is safe to close. Resolves to an unlisten function.
 */
export async function registerClose(handler: () => void): Promise<() => void> {
  return getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    try {
      void Promise.resolve(handler()).catch(() => undefined);
    } catch {
      // The window stays open; the caller decides when to destroy it.
    }
  });
}

/** Closes the window without raising another close request. */
export async function destroyWindow(): Promise<void> {
  await getCurrentWindow().destroy();
}

/**
 * Serialises compare-and-swap saves of whole-workspace snapshots.
 * Edits are coalesced (latest wins) and debounced; a failed save keeps the latest
 * edit pending until the next `schedule` or `flush`, with no automatic retry.
 */
export class SaveQueue {
  private pending: Pending | null = null;
  private firstUnsavedAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private active: Promise<void> | null = null;
  private flushAll = false;
  private stale: string | null = null;

  constructor(
    private revision: number,
    private savedPurgeSeq: number,
    private readonly onStatus: (status: SaveStatus, message?: string) => void,
  ) {}

  /** Queues the latest snapshot. A `purgeSeq` above the last saved one makes the save drop the backup. */
  schedule(snapshot: SnapshotSource, purgeSeq: number): void {
    this.pending = { snapshot, purgeSeq: Math.max(purgeSeq, this.pending?.purgeSeq ?? purgeSeq) };
    if (this.stale) return this.emit("error", this.stale);
    this.firstUnsavedAt ??= Date.now();
    this.arm();
  }

  /** Saves now. Resolves once the latest queued edit is committed; rejects if it could not be saved. */
  flush(): Promise<void> {
    return this.drain(true);
  }

  private arm(): void {
    clearTimeout(this.timer);
    if (this.active) return; // Re-armed when the in-flight write finishes.
    const deadline = (this.firstUnsavedAt ?? Date.now()) + MAX_WAIT_MS;
    const delay = Math.max(0, Math.min(DEBOUNCE_MS, deadline - Date.now()));
    this.timer = setTimeout(() => void this.drain(false).catch(() => undefined), delay);
  }

  private drain(all: boolean): Promise<void> {
    clearTimeout(this.timer);
    if (all) this.flushAll = true;
    if (this.active) return this.active;
    if (!this.pending) {
      this.flushAll = false;
      return Promise.resolve();
    }
    return (this.active = this.run());
  }

  private async run(): Promise<void> {
    let failed = false;
    try {
      while (this.pending) {
        await this.write(this.pending);
        if (!this.flushAll) break;
      }
    } catch (err) {
      failed = true;
      throw err;
    } finally {
      this.active = null;
      this.flushAll = false;
      if (this.pending && !failed) this.arm();
    }
  }

  private async write(batch: Pending): Promise<void> {
    this.pending = null;
    this.firstUnsavedAt = null;
    this.emit("saving");
    try {
      if (this.stale) throw this.stale;
      // A source that throws (an invalid state) fails the save before anything is written.
      const snapshot = typeof batch.snapshot === "function" ? batch.snapshot() : batch.snapshot;
      this.revision = await invoke<number>("save_workspace", {
        snapshot,
        expectedRevision: this.revision,
        purge: batch.purgeSeq > this.savedPurgeSeq,
      });
    } catch (err) {
      const message = safeMessage(err, "The workspace could not be saved. (code: save-failed)");
      // A stale revision is permanent for this queue: never overwrite another window's changes.
      if (message.endsWith(STALE_CODE)) this.stale = message;
      const newer = this.pending as Pending | null; // May have been set by schedule() during the write.
      this.pending = newer ? { ...newer, purgeSeq: Math.max(newer.purgeSeq, batch.purgeSeq) } : batch;
      this.firstUnsavedAt = null;
      this.emit("error", message);
      throw new Error(message);
    }
    this.savedPurgeSeq = Math.max(this.savedPurgeSeq, batch.purgeSeq);
    if (!this.pending) this.emit("saved");
  }

  private emit(status: SaveStatus, message?: string): void {
    try {
      this.onStatus(status, message);
    } catch {
      // A failing status listener must not break the save queue.
    }
  }
}
