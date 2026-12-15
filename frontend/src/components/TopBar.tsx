import { FilePlus, Layers, Palette, PanelLeft, PanelRight, Plus, Settings, Trash2 } from "lucide-react";
import type { Project } from "../types";

interface TopBarProps {
  onHome: () => void;
  project?: Project;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  chatOpen: boolean;
  onToggleChat?: () => void;
  onNewProject?: () => void;
  onAppearance: () => void;
  onProjectSettings?: () => void;
  onAddSources?: () => void;
  trashCount: number;
  onTrash: () => void;
}

export default function TopBar({
  onHome,
  project,
  sidebarOpen,
  onToggleSidebar,
  chatOpen,
  onToggleChat,
  onNewProject,
  onAppearance,
  onProjectSettings,
  onAddSources,
  trashCount,
  onTrash,
}: TopBarProps) {
  const chatLabel = chatOpen ? "Hide chat panel" : "Show chat panel";
  const trashItems = `${trashCount} ${trashCount === 1 ? "item" : "items"}`;
  const trashTitle = trashCount === 0 ? "Trash" : `Trash · ${trashItems}`;

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="brand" onClick={onHome} aria-label="CourseworkAgent home">
          <span className="brand-mark" aria-hidden="true">
            <Layers size={16} strokeWidth={2.25} />
          </span>
          <span className="brand-name">CourseworkAgent</span>
        </button>
        {project && (
          <>
            <button
              type="button"
              className="icon-btn"
              onClick={onToggleSidebar}
              aria-pressed={sidebarOpen}
              aria-label={sidebarOpen ? "Hide project panel" : "Show project panel"}
              title={sidebarOpen ? "Hide project panel" : "Show project panel"}
            >
              <PanelLeft size={17} strokeWidth={1.9} aria-hidden="true" />
            </button>
            <span className="crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="crumb" title={project.title}>
              {project.title}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-haspopup="dialog"
              aria-label="Project settings"
              title="Project settings"
              onClick={onProjectSettings}
            >
              <Settings size={16} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      <div className="topbar-right">
        {project && onAddSources && (
          <button type="button" className="btn btn-secondary btn-small" onClick={onAddSources}>
            <FilePlus size={14} strokeWidth={2} aria-hidden="true" />
            Add sources
          </button>
        )}
        {onToggleChat && (
          <button
            type="button"
            className={chatOpen ? "icon-btn is-on" : "icon-btn"}
            onClick={onToggleChat}
            aria-pressed={chatOpen}
            aria-label={chatLabel}
            title={chatLabel}
          >
            <PanelRight size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          className="icon-btn topbar-trash"
          onClick={onTrash}
          aria-haspopup="dialog"
          aria-label="Trash"
          title={trashTitle}
          aria-describedby={trashCount > 0 ? "topbar-trash-count" : undefined}
        >
          <Trash2 size={17} strokeWidth={1.9} aria-hidden="true" />
          {trashCount > 0 && (
            <span className="count-badge" aria-hidden="true">
              {trashCount > 99 ? "99+" : trashCount}
            </span>
          )}
        </button>
        {trashCount > 0 && (
          <span id="topbar-trash-count" className="sr-only">
            {trashItems} in Trash
          </span>
        )}
        <button
          type="button"
          className="icon-btn"
          onClick={onAppearance}
          aria-haspopup="dialog"
          aria-label="Appearance"
          title="Appearance"
        >
          <Palette size={17} strokeWidth={1.9} aria-hidden="true" />
        </button>
        {onNewProject && (
          <button type="button" className="btn btn-primary" onClick={onNewProject}>
            <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
            New project
          </button>
        )}
      </div>
    </header>
  );
}
