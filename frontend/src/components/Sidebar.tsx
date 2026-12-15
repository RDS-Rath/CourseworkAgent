import type { Dispatch, ReactNode } from "react";
import {
  BookOpen,
  File,
  FileText,
  Folder,
  FolderOpen,
  MessageSquare,
  MessagesSquare,
  Plus,
} from "lucide-react";
import { chatTitle, docTitle } from "../state";
import type { Action } from "../state";
import type { Project } from "../types";

interface SidebarProps {
  projects: Project[];
  activeProjectId: number;
  width: number;
  dispatch: Dispatch<Action>;
}

function Disclosure({ open }: { open: boolean }) {
  return (
    <svg className={open ? "disclosure is-open" : "disclosure"} viewBox="0 0 8 8" aria-hidden="true">
      <path d="M2.25 1 6.25 4l-4 3z" />
    </svg>
  );
}

interface TreeGroupProps {
  label: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
  children: ReactNode;
}

function TreeGroup({ label, icon, open, onToggle, action, children }: TreeGroupProps) {
  return (
    <li>
      <div className="tree-group">
        <button type="button" className="tree-row" onClick={onToggle} aria-expanded={open}>
          <Disclosure open={open} />
          {icon}
          <span className="tree-label">{label}</span>
        </button>
        {action}
      </div>
      {open && <div className="tree-children">{children}</div>}
    </li>
  );
}

function ProjectTree({
  project,
  active,
  dispatch,
}: {
  project: Project;
  active: boolean;
  dispatch: Dispatch<Action>;
}) {
  const projectId = project.id;
  const FolderIcon = project.expanded ? FolderOpen : Folder;

  return (
    <li>
      <button
        type="button"
        className={active ? "tree-row tree-project is-current" : "tree-row tree-project"}
        aria-expanded={project.expanded}
        title={project.title}
        onClick={() => dispatch({ type: active ? "toggleProject" : "openProject", projectId })}
      >
        <Disclosure open={project.expanded} />
        <FolderIcon size={15} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />
        <span className="tree-label">{project.title}</span>
      </button>
      {project.expanded && (
        <ul className="tree-children">
          <TreeGroup
            label="Chats"
            icon={<MessagesSquare size={14} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />}
            open={project.groups.chats}
            onToggle={() => dispatch({ type: "toggleGroup", projectId, group: "chats" })}
            action={
              <button
                type="button"
                className="tree-action"
                aria-label={`New chat in ${project.title}`}
                title="New chat"
                onClick={() => dispatch({ type: "newChat", projectId })}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            <ul className="tree-list">
              {project.chats.map((chat) => {
                const title = chatTitle(chat);
                const current = active && chat.id === project.activeChatId;
                return (
                  <li key={chat.id}>
                    <button
                      type="button"
                      className={current ? "tree-row tree-leaf is-selected" : "tree-row tree-leaf"}
                      aria-current={current ? "page" : undefined}
                      title={title}
                      onClick={() => dispatch({ type: "selectChat", projectId, chatId: chat.id })}
                    >
                      <MessageSquare size={13} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />
                      <span className="tree-label">{title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </TreeGroup>
          <TreeGroup
            label="Sources"
            icon={<BookOpen size={14} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />}
            open={project.groups.sources}
            onToggle={() => dispatch({ type: "toggleGroup", projectId, group: "sources" })}
          >
            <p className="tree-empty">No sources yet.</p>
          </TreeGroup>
          <TreeGroup
            label="Work"
            icon={<FileText size={14} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />}
            open={project.groups.work}
            onToggle={() => dispatch({ type: "toggleGroup", projectId, group: "work" })}
            action={
              <button
                type="button"
                className="tree-action"
                aria-label={`New document in ${project.title}`}
                title="New document"
                onClick={() => dispatch({ type: "newDoc", projectId })}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            {project.docs.length === 0 ? (
              <p className="tree-empty">No documents yet.</p>
            ) : (
              <ul className="tree-list">
                {project.docs.map((doc) => {
                  const title = docTitle(doc);
                  const current = active && doc.id === project.activeDocId;
                  return (
                    <li key={doc.id}>
                      <button
                        type="button"
                        className={current ? "tree-row tree-leaf is-selected" : "tree-row tree-leaf"}
                        aria-current={current ? "page" : undefined}
                        title={title}
                        onClick={() => dispatch({ type: "selectDoc", projectId, docId: doc.id })}
                      >
                        <File size={13} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />
                        <span className="tree-label">{title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </TreeGroup>
        </ul>
      )}
    </li>
  );
}

export default function Sidebar({ projects, activeProjectId, width, dispatch }: SidebarProps) {
  return (
    <aside id="project-panel" className="rail" style={{ width }} aria-label="Project explorer">
      <div className="rail-head">
        <button
          type="button"
          className="btn btn-primary rail-new"
          onClick={() => dispatch({ type: "startCreate" })}
        >
          <Plus size={15} strokeWidth={2.25} aria-hidden="true" />
          New project
        </button>
      </div>
      <h2 className="rail-eyebrow">Projects</h2>
      <nav className="rail-scroll" aria-label="Projects">
        <ul className="tree">
          {projects.map((project) => (
            <ProjectTree
              key={project.id}
              project={project}
              active={project.id === activeProjectId}
              dispatch={dispatch}
            />
          ))}
        </ul>
      </nav>
    </aside>
  );
}
