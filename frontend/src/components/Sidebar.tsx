import { useEffect, useRef, useState } from "react";
import type { Dispatch, KeyboardEvent, ReactNode } from "react";
import {
  BookOpen,
  File,
  FileText,
  Folder,
  FolderOpen,
  MessageSquare,
  MessagesSquare,
  MoreHorizontal,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from "lucide-react";
import { chatTitle, docTitle, isEmptyChat } from "../state";
import type { Action } from "../state";
import type { Project } from "../types";

interface SidebarProps {
  projects: Project[];
  activeProjectId: number;
  width: number;
  dispatch: Dispatch<Action>;
  onProjectSettings: (projectId: number, trash?: boolean) => void;
  onAddSources: (projectId: number) => void;
  onRemoveSource: (projectId: number, sourceId: number) => void;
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

interface ProjectMenuProps {
  projectId: number;
  title: string;
  current: boolean;
  onProjectSettings: (projectId: number, trash?: boolean) => void;
}

function ProjectMenu({ projectId, title, current, onProjectSettings }: ProjectMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeMenu = () => setOpen(false);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        closeMenu();
        return;
      }
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) closeMenu();
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    document.addEventListener("scroll", closeMenu, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
      document.removeEventListener("scroll", closeMenu, true);
    };
  }, [open]);

  const openMenu = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = 190;
    const height = 84;
    const margin = 8;
    const gap = 4;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    const below = rect.bottom + gap;
    const top =
      below + height > window.innerHeight ? Math.max(margin, rect.top - height - gap) : below;
    setPosition({ top, left });
    setOpen(true);
  };

  const choose = (trash: boolean) => {
    setOpen(false);
    triggerRef.current?.focus();
    onProjectSettings(projectId, trash);
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      setOpen(false);
      return;
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const activeIndex = items.findIndex((item) => item === document.activeElement);
    const focusItem = (index: number) =>
      items[((index % items.length) + items.length) % items.length].focus();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusItem(activeIndex < 0 ? 0 : activeIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusItem(activeIndex < 0 ? items.length - 1 : activeIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusItem(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusItem(items.length - 1);
    }
  };

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className={open || current ? "tree-action is-quiet is-shown" : "tree-action is-quiet"}
        aria-label={`Project menu for ${title}`}
        title="Project menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <MoreHorizontal size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          className="menu"
          role="menu"
          aria-label={`Project menu for ${title}`}
          style={{ top: position.top, left: position.left }}
          onKeyDown={onMenuKeyDown}
        >
          <button type="button" role="menuitem" tabIndex={-1} className="menu-item" onClick={() => choose(false)}>
            <Settings size={14} strokeWidth={1.9} aria-hidden="true" />
            Project settings
          </button>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="menu-item is-danger"
            onClick={() => choose(true)}
          >
            <Trash2 size={14} strokeWidth={1.9} aria-hidden="true" />
            Move to Trash…
          </button>
        </div>
      )}
    </>
  );
}

function ProjectTree({
  project,
  active,
  dispatch,
  onProjectSettings,
  onAddSources,
  onRemoveSource,
}: {
  project: Project;
  active: boolean;
  dispatch: Dispatch<Action>;
  onProjectSettings: (projectId: number, trash?: boolean) => void;
  onAddSources: (projectId: number) => void;
  onRemoveSource: (projectId: number, sourceId: number) => void;
}) {
  const projectId = project.id;
  const assistantCurrent = active && project.pane === "assistant";
  const FolderIcon = project.expanded ? FolderOpen : Folder;

  return (
    <li>
      <div className="tree-group">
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
        <ProjectMenu
          projectId={projectId}
          title={project.title}
          current={active}
          onProjectSettings={onProjectSettings}
        />
      </div>
      {project.expanded && (
        <ul className="tree-children">
          <li className="tree-leaf-row">
            <button
              type="button"
              className={assistantCurrent ? "tree-row tree-leaf is-selected" : "tree-row tree-leaf"}
              aria-current={assistantCurrent ? "page" : undefined}
              title="AI Chat"
              onClick={() => dispatch({ type: "openAssistant", projectId })}
            >
              <Sparkles size={13} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />
              <span className="tree-label">AI Chat</span>
            </button>
          </li>
          <TreeGroup
            label="Notes"
            icon={<MessagesSquare size={14} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />}
            open={project.groups.chats}
            onToggle={() => dispatch({ type: "toggleGroup", projectId, group: "chats" })}
            action={
              <button
                type="button"
                className="tree-action"
                aria-label={`New notes in ${project.title}`}
                title="New notes"
                onClick={() => dispatch({ type: "newChat", projectId })}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            <ul className="tree-list">
              {project.chats.map((chat) => {
                const title = chatTitle(chat);
                const current = active && project.pane === "notes" && chat.id === project.activeChatId;
                const soleEmpty = project.chats.length === 1 && isEmptyChat(chat);
                return (
                  <li className="tree-leaf-row" key={chat.id}>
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
                    <button
                      type="button"
                      className="tree-action is-quiet is-danger"
                      aria-label={`Move ${title} to Trash`}
                      title={soleEmpty ? "The only notes are already empty" : "Move to Trash"}
                      disabled={soleEmpty}
                      onClick={() =>
                        dispatch({ type: "trashChat", projectId, chatId: chat.id, now: new Date() })
                      }
                    >
                      <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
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
            action={
              <button
                type="button"
                className="tree-action"
                aria-label={`Add sources to ${project.title}`}
                title="Add sources"
                onClick={() => onAddSources(projectId)}
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            }
          >
            {project.sources.length === 0 ? (
              <p className="tree-empty">No sources yet.</p>
            ) : (
              <ul className="tree-list">
                {project.sources.map((source) => {
                  const current = active && source.id === project.activeSourceId;
                  return (
                    <li className="tree-leaf-row" key={source.id}>
                      <button
                        type="button"
                        className={current ? "tree-row tree-leaf is-selected" : "tree-row tree-leaf"}
                        aria-current={current ? "page" : undefined}
                        title={source.filename}
                        onClick={() => dispatch({ type: "openSource", projectId, sourceId: source.id })}
                      >
                        <FileText size={13} strokeWidth={1.8} className="tree-icon" aria-hidden="true" />
                        <span className="tree-label">{source.filename}</span>
                      </button>
                      <button
                        type="button"
                        className="tree-action is-quiet is-danger"
                        aria-label={`Remove ${source.filename}`}
                        title="Remove source…"
                        onClick={() => onRemoveSource(projectId, source.id)}
                      >
                        <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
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
                  const current = active && project.activeSourceId === null && doc.id === project.activeDocId;
                  return (
                    <li className="tree-leaf-row" key={doc.id}>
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
                      <button
                        type="button"
                        className="tree-action is-quiet is-danger"
                        aria-label={`Move ${title} to Trash`}
                        title="Move to Trash"
                        onClick={() =>
                          dispatch({ type: "trashDoc", projectId, docId: doc.id, now: new Date() })
                        }
                      >
                        <Trash2 size={13} strokeWidth={1.9} aria-hidden="true" />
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

export default function Sidebar({
  projects,
  activeProjectId,
  width,
  dispatch,
  onProjectSettings,
  onAddSources,
  onRemoveSource,
}: SidebarProps) {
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
              onProjectSettings={onProjectSettings}
              onAddSources={onAddSources}
              onRemoveSource={onRemoveSource}
            />
          ))}
        </ul>
      </nav>
    </aside>
  );
}
