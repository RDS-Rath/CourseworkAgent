import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { Dispatch } from "react";
import { initialState, reducer } from "./state";
import type { Action, AppState } from "./state";
import { parseSnapshot, serializeState } from "./snapshot";
import {
  destroyWindow,
  isDesktop,
  loadBackup,
  loadWorkspace,
  registerClose,
  SaveQueue,
} from "./storage";
import type { SaveStatus, WorkspaceRow } from "./storage";

export type Phase = "loading" | "ready" | "temporary" | "failed";
export type Closing = null | "saving" | "failed";

export interface Workspace {
  state: AppState;
  dispatch: Dispatch<Action>;
  phase: Phase;
  loadError: { message: string; canRestore: boolean } | null;
  save: { status: SaveStatus; message?: string };
  path: string;
  label: string;
  closing: Closing;
  retryLoad(): void;
  restoreBackup(): void;
  retrySave(): void;
  keepWorking(): void;
  discardAndClose(): void;
}

const LOAD_FAILED = "The workspace could not be loaded. (code: load-failed)";

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function useWorkspace(): Workspace {
  const [state, rawDispatch] = useReducer(reducer, initialState);
  const [phase, setPhase] = useState<Phase>(() => (isDesktop() ? "loading" : "temporary"));
  const [loadError, setLoadError] = useState<Workspace["loadError"]>(null);
  const [save, setSave] = useState<{ status: SaveStatus; message?: string }>({ status: "saved" });
  const [path, setPath] = useState("");
  const [closing, setClosing] = useState<Closing>(null);

  const stateRef = useRef(state);
  stateRef.current = state;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const queueRef = useRef<SaveQueue | null>(null);
  const scheduledRef = useRef<AppState | null>(null);
  const frozenRef = useRef(false);
  const genRef = useRef(0);
  const rowRef = useRef<WorkspaceRow | null>(null);
  const closingRef = useRef<Closing>(null);

  const updateClosing = useCallback((next: Closing) => {
    closingRef.current = next;
    setClosing(next);
  }, []);

  const dispatch = useCallback((action: Action) => {
    if (!frozenRef.current) rawDispatch(action);
  }, []);

  const onStatus = useCallback((status: SaveStatus, message?: string) => {
    setSave({ status, message });
  }, []);

  const sync = useCallback(() => {
    const queue = queueRef.current;
    if (!queue) return;
    const current = stateRef.current;
    if (current === scheduledRef.current) return;
    scheduledRef.current = current;
    setSave({ status: "saving" });
    queue.schedule(() => serializeState(current), current.purgeSeq);
  }, []);

  const begin = useCallback(
    (loaded: AppState, row: WorkspaceRow, dirty: boolean) => {
      queueRef.current = new SaveQueue(row.revision, loaded.purgeSeq, onStatus);
      scheduledRef.current = dirty ? null : loaded;
      rawDispatch({ type: "hydrate", state: loaded });
      setPath(row.path);
      setSave({ status: "saved" });
      setLoadError(null);
      setPhase("ready");
    },
    [onStatus],
  );

  const load = useCallback(async () => {
    const gen = ++genRef.current;
    setPhase("loading");
    let row: WorkspaceRow;
    try {
      row = await loadWorkspace();
    } catch (err) {
      if (gen !== genRef.current) return;
      setLoadError({ message: errorMessage(err, LOAD_FAILED), canRestore: false });
      setPhase("failed");
      return;
    }
    if (gen !== genRef.current) return;
    rowRef.current = row;
    setPath(row.path);
    if (row.snapshot === null) {
      begin(initialState, row, false);
      return;
    }
    try {
      const loaded = parseSnapshot(row.snapshot);
      if (gen !== genRef.current) return;
      begin({ ...loaded, view: { name: "home" } }, row, false);
    } catch (err) {
      if (gen !== genRef.current) return;
      setLoadError({ message: errorMessage(err, LOAD_FAILED), canRestore: row.hasBackup });
      setPhase("failed");
    }
  }, [begin]);

  const finishClose = useCallback(() => {
    const queue = queueRef.current;
    if (!queue) return;
    frozenRef.current = true;
    updateClosing("saving");
    sync();
    void queue.flush().then(
      () => {
        void destroyWindow().catch(() => {
          frozenRef.current = false;
          updateClosing(null);
        });
      },
      () => updateClosing("failed"),
    );
  }, [sync, updateClosing]);

  const requestClose = useCallback(() => {
    if (phaseRef.current !== "ready") {
      void destroyWindow().catch(() => undefined);
      return;
    }
    if (closingRef.current === "saving") return;
    finishClose();
  }, [finishClose]);

  useEffect(() => {
    if (!isDesktop()) return;
    const unlisten = registerClose(requestClose);
    void load();
    return () => {
      genRef.current++;
      void unlisten.then((un) => un()).catch(() => undefined);
    };
  }, [load, requestClose]);

  useEffect(() => {
    if (phase === "ready") sync();
  }, [state, phase, sync]);

  const retryLoad = useCallback(() => {
    void load();
  }, [load]);

  const restoreBackup = useCallback(() => {
    const row = rowRef.current;
    if (!row) return;
    const gen = ++genRef.current;
    setPhase("loading");
    void (async () => {
      try {
        const text = await loadBackup();
        if (gen !== genRef.current) return;
        if (text === null) throw new Error("No backup is available. (code: no-backup)");
        begin(parseSnapshot(text), row, true);
      } catch (err) {
        if (gen !== genRef.current) return;
        setLoadError({ message: errorMessage(err, LOAD_FAILED), canRestore: row.hasBackup });
        setPhase("failed");
      }
    })();
  }, [begin]);

  const retrySave = useCallback(() => {
    if (closingRef.current === "failed") {
      finishClose();
      return;
    }
    void queueRef.current?.flush().catch(() => undefined);
  }, [finishClose]);

  const keepWorking = useCallback(() => {
    frozenRef.current = false;
    updateClosing(null);
  }, [updateClosing]);

  const discardAndClose = useCallback(() => {
    void destroyWindow().catch(() => undefined);
  }, []);

  let label = "Temporary session, not saved";
  if (phase === "loading") label = "Loading";
  else if (phase === "failed") label = "Not loaded";
  else if (phase === "ready") {
    if (save.status === "saving") label = "Saving...";
    else if (save.status === "error") label = "Not saved";
    else label = `Saved to ${/^[A-Za-z]:/.test(path) ? path.slice(0, 2) : "disk"}`;
  }

  return {
    state,
    dispatch,
    phase,
    loadError,
    save,
    path,
    label,
    closing,
    retryLoad,
    restoreBackup,
    retrySave,
    keepWorking,
    discardAndClose,
  };
}
