import { CalendarDays, ChevronRight, FileText, FolderPlus, Plus, Settings } from "lucide-react";
import type { Project } from "../types";
import { formatDueDate, projectMeta } from "../projectMeta";

interface HomeScreenProps {
  projects: Project[];
  saveLabel: string;
  storagePath: string;
  onNewProject: () => void;
  onOpenProject: (id: number) => void;
  onProjectSettings: (id: number) => void;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export default function HomeScreen({
  projects,
  saveLabel,
  storagePath,
  onNewProject,
  onOpenProject,
  onProjectSettings,
}: HomeScreenProps) {
  return (
    <div className="page">
      <div className="page-head">
        <h1>Home</h1>
        <p className="muted">Create a project to start organising a piece of coursework.</p>
      </div>

      {projects.length === 0 ? (
        <section className="empty" aria-labelledby="empty-title">
          <span className="empty-icon" aria-hidden="true">
            <FolderPlus size={26} strokeWidth={1.75} />
          </span>
          <h2 id="empty-title">No projects yet</h2>
          <p className="muted">Projects you create will be listed here so you can reopen them.</p>
          <button type="button" className="btn btn-primary" onClick={onNewProject}>
            <Plus size={16} strokeWidth={2.25} aria-hidden="true" />
            New project
          </button>
        </section>
      ) : (
        <section aria-labelledby="recent-title">
          <h2 id="recent-title" className="section-title">
            Recent projects
          </h2>
          <ul className="recent">
            {projects.map((project) => (
              <li className="recent-item" key={project.id}>
                <button type="button" className="recent-row" onClick={() => onOpenProject(project.id)}>
                  <span className="recent-icon" aria-hidden="true">
                    <FileText size={18} strokeWidth={1.75} />
                  </span>
                  <span className="recent-text">
                    <span className="recent-title">{project.title}</span>
                    <span className="recent-meta">
                      {projectMeta(project) || "No institution or module"}
                    </span>
                  </span>
                  {project.dueDate && (
                    <span className="recent-due">
                      <CalendarDays size={13} aria-hidden="true" />
                      Due {formatDueDate(project.dueDate)} {project.dueTime}
                    </span>
                  )}
                  <span className="recent-time">Created {timeFormat.format(project.createdAt)}</span>
                  <ChevronRight size={16} className="recent-chevron" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn recent-settings"
                  aria-haspopup="dialog"
                  aria-label={`Project settings for ${project.title}`}
                  title="Project settings"
                  onClick={() => onProjectSettings(project.id)}
                >
                  <Settings size={16} strokeWidth={1.9} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="footnote">
        <span role="status">{saveLabel}</span>
        {storagePath !== "" ? (
          <>
            {" · Your work is saved automatically on this computer at "}
            <span className="storage-path">{storagePath}</span>
          </>
        ) : (
          <>
            {" · This is a browser preview. Nothing is stored and work is cleared when the page closes."}
          </>
        )}
      </p>
    </div>
  );
}
