import { ArrowLeft, FileText } from "lucide-react";
import type { Project } from "../types";
import { projectMeta } from "../projectMeta";

interface ProjectScreenProps {
  project: Project;
  onBack: () => void;
}

export default function ProjectScreen({ project, onBack }: ProjectScreenProps) {
  const meta = projectMeta(project);

  return (
    <div className="page">
      <button type="button" className="btn btn-ghost back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        Back to Home
      </button>

      <div className="page-head">
        <h1>{project.title}</h1>
        {meta && <p className="muted">{meta}</p>}
      </div>

      <section className="empty" aria-labelledby="project-empty-title">
        <span className="empty-icon" aria-hidden="true">
          <FileText size={26} strokeWidth={1.75} />
        </span>
        <h2 id="project-empty-title">This project is empty</h2>
        <p className="muted">
          The project workspace is not part of this build yet. You can return Home and reopen this
          project from Recent projects.
        </p>
      </section>
    </div>
  );
}
