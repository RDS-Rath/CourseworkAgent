import { useEffect, useRef, useState } from "react";
import type { Workspace } from "../useWorkspace";

interface StorageProps {
  workspace: Workspace;
}

export function LoadScreen({ workspace }: StorageProps) {
  const [confirming, setConfirming] = useState(false);
  const error = workspace.loadError;

  useEffect(() => {
    setConfirming(false);
  }, [error]);

  return (
    <div className="app">
      <main className="content">
        <div className="page page-narrow">
          {workspace.phase === "loading" ? (
            <p role="status" className="muted">
              Loading workspace...
            </p>
          ) : error ? (
            <section role="alert" className="card storage-card">
              <h1>Workspace could not be opened</h1>
              {confirming ? (
                <>
                  <p className="confirm-text">
                    Restore the last valid backup? It replaces the unreadable workspace.
                  </p>
                  <div className="storage-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>
                      Cancel
                    </button>
                    <button type="button" className="btn btn-danger" onClick={workspace.restoreBackup}>
                      Restore backup
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p>{error.message}</p>
                  {workspace.path !== "" && (
                    <p className="muted">
                      Storage: <span className="storage-path">{workspace.path}</span>
                    </p>
                  )}
                  <p className="muted">Nothing has been changed on disk.</p>
                  <div className="storage-actions">
                    <button type="button" className="btn btn-primary" onClick={workspace.retryLoad}>
                      Retry
                    </button>
                    {error.canRestore && (
                      <button type="button" className="btn btn-secondary" onClick={() => setConfirming(true)}>
                        Restore last valid backup
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export function SaveAlert({ workspace }: StorageProps) {
  if (workspace.phase !== "ready" || workspace.save.status !== "error" || workspace.closing !== null) {
    return null;
  }
  return (
    <div className="save-alert" role="alert">
      <span>
        {workspace.save.message ?? "The workspace could not be saved."} Your changes are kept in this
        window.
      </span>
      <button type="button" className="btn btn-secondary btn-small" onClick={workspace.retrySave}>
        Retry save
      </button>
    </div>
  );
}

export function CloseDialog({ workspace }: StorageProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState(false);
  const closing = workspace.closing;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [closing]);

  useEffect(() => {
    setConfirming(false);
  }, [closing]);

  if (closing === null) return null;

  const failed = closing === "failed";

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-labelledby="close-title"
      onCancel={(event) => event.preventDefault()}
    >
      <div className="dialog-head">
        <h2 id="close-title">{failed ? "Changes could not be saved" : "Saving before closing"}</h2>
      </div>
      <div className="dialog-body">
        {failed ? (
          confirming ? (
            <p className="confirm-text">
              Close and discard the changes that were not saved? This cannot be undone.
            </p>
          ) : (
            <>
              <p>{workspace.save.message ?? "The workspace could not be saved."}</p>
              <p className="muted">Your work is still open in this window.</p>
            </>
          )
        ) : (
          <p role="status">Saving your latest changes...</p>
        )}
      </div>
      {failed && (
        <footer className="dialog-foot dialog-foot-end">
          {confirming ? (
            <>
              <button type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" onClick={workspace.discardAndClose}>
                Discard changes and close
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-secondary" autoFocus onClick={workspace.keepWorking}>
                Keep working
              </button>
              <button type="button" className="btn btn-primary" onClick={workspace.retrySave}>
                Retry save and close
              </button>
              <button type="button" className="btn btn-danger-outline" onClick={() => setConfirming(true)}>
                Close without saving
              </button>
            </>
          )}
        </footer>
      )}
    </dialog>
  );
}
