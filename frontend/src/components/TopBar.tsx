import { Layers, Palette, PanelLeft, PanelRight, Plus } from "lucide-react";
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
}: TopBarProps) {
  const chatLabel = chatOpen ? "Hide chat panel" : "Show chat panel";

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
          </>
        )}
      </div>
      <div className="topbar-right">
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
