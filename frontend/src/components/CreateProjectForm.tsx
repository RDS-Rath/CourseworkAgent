import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { ProjectDraft } from "../types";

interface CreateProjectFormProps {
  onCreate: (draft: ProjectDraft) => void;
  onCancel: () => void;
}

export default function CreateProjectForm({ onCreate, onCancel }: CreateProjectFormProps) {
  const [title, setTitle] = useState("");
  const [institution, setInstitution] = useState("");
  const [module, setModule] = useState("");
  const [showError, setShowError] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const titleMissing = title.trim() === "";
  const invalid = showError && titleMissing;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (titleMissing) {
      setShowError(true);
      titleRef.current?.focus();
      return;
    }
    onCreate({ title: title.trim(), institution: institution.trim(), module: module.trim() });
  };

  return (
    <div className="page page-narrow">
      <form className="card form" onSubmit={submit} noValidate aria-labelledby="create-title">
        <div className="form-head">
          <h1 id="create-title">New project</h1>
          <p className="muted">Only a title is needed. You can leave the rest blank.</p>
        </div>

        <div className="field">
          <label htmlFor="project-title">
            Project title <span className="required">required</span>
          </label>
          <input
            id="project-title"
            ref={titleRef}
            type="text"
            value={title}
            maxLength={120}
            autoComplete="off"
            aria-invalid={invalid}
            aria-describedby={invalid ? "project-title-error" : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          {invalid && (
            <p id="project-title-error" className="field-error" role="alert">
              Enter a project title.
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="project-institution">
            Institution <span className="optional">optional</span>
          </label>
          <input
            id="project-institution"
            type="text"
            value={institution}
            maxLength={120}
            autoComplete="off"
            onChange={(event) => setInstitution(event.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="project-module">
            Module <span className="optional">optional</span>
          </label>
          <input
            id="project-module"
            type="text"
            value={module}
            maxLength={120}
            autoComplete="off"
            onChange={(event) => setModule(event.target.value)}
          />
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Create project
          </button>
        </div>
      </form>
    </div>
  );
}
