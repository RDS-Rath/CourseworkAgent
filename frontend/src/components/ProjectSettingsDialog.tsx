import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { Trash2 } from "lucide-react";
import Modal from "./Modal";
import { countLabel } from "../projectMeta";
import type { Project, ProjectDraft } from "../types";

interface ProjectSettingsDialogProps {
  project: Project;
  startAtTrash: boolean;
  onSave: (draft: ProjectDraft) => void;
  onTrash: () => void;
  onClose: () => void;
}

export default function ProjectSettingsDialog({
  project,
  startAtTrash,
  onSave,
  onTrash,
  onClose,
}: ProjectSettingsDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(project.title);
  const [institution, setInstitution] = useState(project.institution);
  const [module, setModule] = useState(project.module);
  const [dueTime, setDueTime] = useState(project.dueTime ?? "");
  const [dueDate, setDueDate] = useState(project.dueDate ?? "");
  const [showError, setShowError] = useState(false);
  const [confirming, setConfirming] = useState(startAtTrash);

  const titleMissing = title.trim() === "";
  const invalid = showError && titleMissing;
  const chatCount = project.chats.length;
  const docCount = project.docs.length;
  const noteCount = project.chats.reduce((count, chat) => count + chat.notes.length, 0);
  const close = () => dialogRef.current?.close();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (titleMissing) {
      setShowError(true);
      titleRef.current?.focus();
      return;
    }
    const validDueDate = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
    onSave({
      title: title.trim(),
      institution: institution.trim(),
      module: module.trim(),
      ...(validDueDate ? { dueDate, dueTime: dueTime || undefined } : {}),
    });
    close();
  };

  const cancelConfirm = () => {
    if (startAtTrash) close();
    else setConfirming(false);
  };

  return (
    <Modal
      dialogRef={dialogRef}
      titleId="project-settings-title"
      title={confirming ? "Move project to Trash" : "Project settings"}
      closeLabel="Close project settings"
      dismissOnBackdrop={false}
      onClose={onClose}
      onEscape={confirming && !startAtTrash ? () => setConfirming(false) : undefined}
    >
      {confirming ? (
        <>
          <div className="dialog-body">
            <p className="confirm-text">
              Move <strong>“{project.title}”</strong> to Trash?
            </p>
            <p className="muted">
              Its {countLabel(chatCount, "note thread")} and {countLabel(docCount, "document")} move with it. You can
              restore the project from Trash with everything intact.
            </p>
          </div>
          <footer className="dialog-foot dialog-foot-end">
            <button type="button" className="btn btn-secondary" autoFocus onClick={cancelConfirm}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                close();
                onTrash();
              }}
            >
              <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
              Move to Trash
            </button>
          </footer>
        </>
      ) : (
        <form className="dialog-form" noValidate onSubmit={submit}>
          <div className="dialog-body">
            <div className="field">
              <label htmlFor="settings-title">
                Project title <span className="required">required</span>
              </label>
              <input
                id="settings-title"
                ref={titleRef}
                type="text"
                value={title}
                maxLength={120}
                autoComplete="off"
                aria-invalid={invalid}
                aria-describedby={invalid ? "settings-title-error" : undefined}
                onChange={(event) => setTitle(event.target.value)}
              />
              {invalid && (
                <p id="settings-title-error" className="field-error" role="alert">
                  Enter a project title.
                </p>
              )}
            </div>

            <div className="field">
              <label htmlFor="settings-institution">
                Institution <span className="optional">optional</span>
              </label>
              <input
                id="settings-institution"
                type="text"
                value={institution}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => setInstitution(event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="settings-module">
                Module <span className="optional">optional</span>
              </label>
              <input
                id="settings-module"
                type="text"
                value={module}
                maxLength={120}
                autoComplete="off"
                onChange={(event) => setModule(event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="settings-due">
                Deadline <span className="optional">optional</span>
              </label>
              <input
                id="settings-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>

            <div className="field"><label htmlFor="settings-time">Submission time</label>
              <input id="settings-time" type="time" value={dueTime} onChange={event => setDueTime(event.target.value)} />
            </div>
            <section className="setting" aria-labelledby="settings-contents">
              <h3 id="settings-contents" className="setting-title">
                Contents
              </h3>
              <p className="setting-hint">
                {countLabel(chatCount, "note thread")} · {countLabel(docCount, "document")} ·{" "}
                {countLabel(noteCount, "note")}
              </p>
            </section>

            <section className="setting danger-zone setting-row" aria-labelledby="settings-danger">
              <div>
                <h3 id="settings-danger" className="setting-title">
                  Move to Trash
                </h3>
                <p className="setting-hint">
                  Removes the project from Home and the explorer. You can restore it from Trash.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-danger-outline btn-small"
                onClick={() => setConfirming(true)}
              >
                <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
                Move to Trash
              </button>
            </section>
          </div>

          <footer className="dialog-foot dialog-foot-end">
            <button type="button" className="btn btn-secondary" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Save changes
            </button>
          </footer>
        </form>
      )}
    </Modal>
  );
}
