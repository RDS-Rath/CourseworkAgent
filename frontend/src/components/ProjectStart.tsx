import { FilePlus } from "lucide-react";
import { formatDueDate, projectMeta } from "../projectMeta";
import type { Project } from "../types";

interface ProjectStartProps {
  project: Project;
  onAddSources: () => void;
  onNewDoc: () => void;
  onProjectSettings: () => void;
}

export default function ProjectStart({
  project,
  onAddSources,
  onNewDoc,
  onProjectSettings,
}: ProjectStartProps) {
  const meta = projectMeta(project);

  return (
    <section className="start" aria-label="Get started">
      <div className="start-column">
        <p className="start-eyebrow">Project</p>
        <h1>{project.title}</h1>
        <div className="start-context">
          {meta ? (
            <p>
              {meta}
              {project.dueDate ? ` · Due ${formatDueDate(project.dueDate)}` : ""}
            </p>
          ) : (
            <p className="muted">
              No university or module set.{" "}
              <button type="button" className="btn btn-ghost btn-small" onClick={onProjectSettings}>
                Add in project settings
              </button>
            </p>
          )}
        </div>
        <h2>Add the assignment brief and marking rubric</h2>
        <p className="muted">
          Choose one or more .html, .htm, .txt or .md files. Each file is copied into this project as a
          read-only source and stays on this device.
        </p>
        <div className="start-actions">
          <button type="button" className="btn btn-primary" onClick={onAddSources}>
            <FilePlus size={16} strokeWidth={2.25} aria-hidden="true" />
            Add sources
          </button>
          <button type="button" className="btn btn-secondary" onClick={onNewDoc}>
            New document
          </button>
        </div>
        <p className="muted">Up to 1 MB per file. Other formats are not supported yet.</p>
      </div>
    </section>
  );
}
