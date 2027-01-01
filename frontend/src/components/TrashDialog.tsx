import { useEffect, useRef, useState } from "react";
import type { Dispatch } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { File, Folder, MessageSquare, Trash2, Undo2 } from "lucide-react";
import Modal from "./Modal";
import { countLabel } from "../projectMeta";
import { chatTitle, docTitle } from "../state";
import type { Action } from "../state";
import type { Project, TrashItem } from "../types";

interface TrashDialogProps {
  trash: TrashItem[];
  projects: Project[];
  dispatch: Dispatch<Action>;
  onClose: () => void;
}

const deletedFormat = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});

function itemTitle(entry: TrashItem): string {
  if (entry.kind === "project") return entry.item.title;
  return entry.kind === "doc" ? docTitle(entry.item) : chatTitle(entry.item);
}

function kindLabel(entry: TrashItem): string {
  return entry.kind === "project" ? "project" : entry.kind === "doc" ? "document" : "notes";
}

function parentTitle(projects: Project[], trash: TrashItem[], projectId: number): string {
  const project = projects.find((p) => p.id === projectId);
  if (project) return project.title;
  const entry = trash.find((t) => t.kind === "project" && t.item.id === projectId);
  if (entry && entry.kind === "project") return entry.item.title;
  return "Unknown project";
}

function TypeIcon({ entry }: { entry: TrashItem }) {
  if (entry.kind === "project") {
    return <Folder size={16} strokeWidth={1.8} className="trash-icon" aria-hidden="true" />;
  }
  if (entry.kind === "doc") {
    return <File size={16} strokeWidth={1.8} className="trash-icon" aria-hidden="true" />;
  }
  return <MessageSquare size={16} strokeWidth={1.8} className="trash-icon" aria-hidden="true" />;
}

export default function TrashDialog({ trash, projects, dispatch, onClose }: TrashDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previousRef = useRef<{ confirming: boolean; length: number } | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const confirmItem = trash.find((t) => t.item.id === confirmId);
  const confirming = confirmItem !== undefined;

  useEffect(() => {
    const previous = previousRef.current;
    if (previous && (previous.confirming || previous.length !== trash.length)) {
      bodyRef.current?.focus();
    }
    previousRef.current = { confirming, length: trash.length };
  }, [confirming, trash.length]);

  const close = () => dialogRef.current?.close();
  const confirmTitle = confirmItem ? itemTitle(confirmItem) : "";
  const confirmProject = confirmItem?.kind === "project" ? confirmItem.item : undefined;
  const confirmParentTitle =
    confirmItem && confirmItem.kind !== "project"
      ? parentTitle(projects, trash, confirmItem.projectId)
      : "";
  const childTrashCount = confirmProject
    ? trash.filter((t) => t.kind !== "project" && t.projectId === confirmProject.id).length
    : 0;

  return (
    <Modal
      dialogRef={dialogRef}
      titleId="trash-title"
      title={confirming ? "Delete permanently" : "Trash"}
      closeLabel="Close Trash"
      wide
      dismissOnBackdrop
      onClose={onClose}
      onEscape={confirming ? () => setConfirmId(null) : undefined}
    >
      {confirmItem ? (
        <>
          <div className="dialog-body">
            <p className="confirm-text">
              Permanently delete the {kindLabel(confirmItem)} <strong>“{confirmTitle}”</strong>
              {confirmItem.kind !== "project" ? ` from “${confirmParentTitle}”` : ""}?
            </p>
            {confirmProject && (
              <p className="muted">
                {`Its ${countLabel(confirmProject.chats.length, "note thread")}, ${countLabel(confirmProject.docs.length, "document")} and ${countLabel(confirmProject.sources.length, "source")}${childTrashCount > 0 ? `, and ${countLabel(childTrashCount, "item")} from this project already in Trash,` : ""} will be deleted with it.`}
              </p>
            )}
            <p className="muted">This cannot be undone.</p>
          </div>
          <footer className="dialog-foot dialog-foot-end">
            <button type="button" className="btn btn-secondary" autoFocus onClick={() => setConfirmId(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                dispatch({ type: "purgeTrash", id: confirmItem.item.id });
                if (confirmProject && isTauri()) {
                  void invoke("forget_project_tunnel", { project: confirmProject.id }).catch(() => {});
                }
                setConfirmId(null);
              }}
            >
              Delete permanently
            </button>
          </footer>
        </>
      ) : (
        <>
          <div className="dialog-body" ref={bodyRef} tabIndex={-1}>
            {trash.length === 0 ? (
              <div className="trash-empty">
                <span className="trash-empty-icon" aria-hidden="true">
                  <Trash2 size={24} strokeWidth={1.7} />
                </span>
                <h3>Trash is empty</h3>
                <p className="muted">
                  Projects, notes and documents you move to Trash stay here until you restore or delete them.
                </p>
              </div>
            ) : (
              <ul className="trash-list">
                {trash.map((entry) => {
                  const title = itemTitle(entry);
                  const parent = entry.kind === "project" ? null : parentTitle(projects, trash, entry.projectId);
                  const parentMissing =
                    entry.kind !== "project" && !projects.some((project) => project.id === entry.projectId);
                  const noteId = `trash-note-${entry.item.id}`;
                  return (
                    <li className="trash-row" key={entry.item.id}>
                      <TypeIcon entry={entry} />
                      <div className="trash-text">
                        <div className="trash-title" title={title}>
                          {title}
                        </div>
                        <div className="trash-meta">
                          {entry.kind === "project"
                            ? `Project · ${countLabel(entry.item.chats.length, "note thread")} · ${countLabel(entry.item.docs.length, "document")} · ${countLabel(entry.item.sources.length, "source")}`
                            : `${entry.kind === "doc" ? "Document" : "Notes"} · in ${parent}`}
                          {` · Deleted ${deletedFormat.format(entry.deletedAt)}`}
                        </div>
                        {parentMissing && (
                          <div className="trash-note" id={noteId}>
                            Restore “{parent}” first.
                          </div>
                        )}
                      </div>
                      <div className="trash-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-small"
                          aria-label={`Restore ${title}`}
                          aria-describedby={parentMissing ? noteId : undefined}
                          disabled={parentMissing}
                          onClick={() => dispatch({ type: "restoreTrash", id: entry.item.id })}
                        >
                          <Undo2 size={14} strokeWidth={2} aria-hidden="true" />
                          Restore
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-small is-danger"
                          aria-label={`Delete ${title} permanently`}
                          onClick={() => setConfirmId(entry.item.id)}
                        >
                          <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <footer className="dialog-foot dialog-foot-end">
            <button type="button" className="btn btn-primary" onClick={close}>
              Done
            </button>
          </footer>
        </>
      )}
    </Modal>
  );
}
