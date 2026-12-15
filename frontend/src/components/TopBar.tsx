import { Layers, Plus } from "lucide-react";

interface TopBarProps {
  onHome: () => void;
  onNewProject: () => void;
  showNewProject: boolean;
}

export default function TopBar({ onHome, onNewProject, showNewProject }: TopBarProps) {
  return (
    <header className="topbar">
      <button type="button" className="brand" onClick={onHome} aria-label="CourseworkAgent home">
        <span className="brand-mark" aria-hidden="true">
          <Layers size={18} strokeWidth={2.25} />
        </span>
        <span className="brand-name">CourseworkAgent</span>
      </button>
      {showNewProject && (
        <button type="button" className="btn btn-primary" onClick={onNewProject}>
          <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
          New project
        </button>
      )}
    </header>
  );
}
