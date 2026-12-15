import { useRef } from "react";
import type { Dispatch } from "react";
import Modal from "./Modal";
import type { Action } from "../state";
import type { Project, Source } from "../types";

interface RemoveSourceDialogProps {
  project: Project;
  source: Source;
  dispatch: Dispatch<Action>;
  onClose: () => void;
}

export default function RemoveSourceDialog({
  project,
  source,
  dispatch,
  onClose,
}: RemoveSourceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const close = () => dialogRef.current?.close();

  return (
    <Modal
      dialogRef={dialogRef}
      titleId="remove-source-title"
      title="Remove source"
      closeLabel="Close"
      dismissOnBackdrop
      onClose={onClose}
    >
      <div className="dialog-body">
        <p className="confirm-text">
          Remove <strong>“{source.filename}”</strong> from “{project.title}”?
        </p>
        <p className="muted">
          The copy kept in this project is deleted. The original file on your computer is not changed.
          This cannot be undone.
        </p>
      </div>
      <footer className="dialog-foot dialog-foot-end">
        <button type="button" className="btn btn-secondary" autoFocus onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            dispatch({ type: "removeSource", projectId: project.id, sourceId: source.id });
            close();
          }}
        >
          Remove source
        </button>
      </footer>
    </Modal>
  );
}
