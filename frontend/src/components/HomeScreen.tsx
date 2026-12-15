import { ChevronRight, FileText, FolderPlus, Plus } from "lucide-react";
import type { Project } from "../types";
import { projectMeta } from "../projectMeta";

interface HomeScreenProps {
  projects: Project[];
  onNewProject: () => void;
  onOpenProject: (id: number) => void;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

export default function HomeScreen({ projects, onNewProject, onOpenProject }: HomeScreenProps) {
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
              <li key={project.id}>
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
                  <span className="recent-time">Created {timeFormat.format(project.createdAt)}</span>
                  <ChevronRight size={16} className="recent-chevron" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="footnote">
        Projects are held in memory for this session only and are cleared when the app closes.
      </p>
    </div>
  );
}
