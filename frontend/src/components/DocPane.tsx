import { useEffect, useRef, useState } from "react";
import type { Dispatch, KeyboardEvent } from "react";
import { Download, FileText, Maximize2, Minimize2, X } from "lucide-react";
import { downloadWorkFile } from "../download";
import DiffView from "./DiffView";
import "../assistant/AssistantPane.css";
import { UNTITLED_DOC, wordCount } from "../state";
import type { Action } from "../state";
import type { WorkDoc } from "../types";

interface DocPaneProps {
  projectId: number;
  doc: WorkDoc;
  focused: boolean;
  dispatch: Dispatch<Action>;
  saveLabel: string;
}

export default function DocPane({ projectId, doc, focused, dispatch, saveLabel }: DocPaneProps) {
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const docId = doc.id;
  const [notice, setNotice] = useState("");
  const versions = doc.versions ?? [];
  useEffect(() => setNotice(""), [docId, doc.title, doc.body]);
  const download = async () => {
    setNotice(await downloadWorkFile(doc.title, doc.body));
  };
  const words = wordCount(doc.body);
  const fresh = doc.title === UNTITLED_DOC && doc.body === "";
  const freshRef = useRef(fresh);
  freshRef.current = fresh;

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (freshRef.current) {
      titleRef.current?.focus();
      titleRef.current?.select();
    }
  }, [docId]);

  const rename = (title: string) =>
    dispatch({ type: "renameDoc", projectId, docId, title: title.replace(/\s*\n\s*/g, " ") });

  const onNameKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
  };

  const onTitleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      bodyRef.current?.focus();
    }
  };

  const focusLabel = focused ? "Show side panels" : "Focus on document";

  return (
    <section className="doc" aria-label="Document">
      <header className="doc-bar">
        <FileText size={15} strokeWidth={1.8} className="doc-bar-icon" aria-hidden="true" />
        <input
          className="doc-name"
          value={doc.title}
          placeholder={UNTITLED_DOC}
          aria-label="Document name"
          title="Rename document"
          spellCheck={false}
          onChange={(event) => rename(event.target.value)}
          onKeyDown={onNameKeyDown}
        />
        <span className="doc-bar-space" />
        <button
          type="button"
          className="icon-btn"
          aria-label="Download file"
          title="Download file"
          data-testid="work-download"
          onClick={download}
        >
          <Download size={15} strokeWidth={1.9} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-pressed={focused}
          aria-label={focusLabel}
          title={focusLabel}
          onClick={() => dispatch({ type: "toggleFocus" })}
        >
          {focused ? (
            <Minimize2 size={15} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Maximize2 size={15} strokeWidth={1.9} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close document"
          title="Close document"
          onClick={() => dispatch({ type: "closeDoc", projectId })}
        >
          <X size={16} strokeWidth={1.9} aria-hidden="true" />
        </button>
      </header>

      {notice && <p className="doc-history" role="status" data-testid="work-download-status">{notice}</p>}
      <details className="doc-history" key={docId} data-testid="work-history">
        <summary data-testid="work-history-toggle">Version history ({versions.length})</summary>
        <button type="button" className="btn btn-secondary btn-small" data-testid="work-save-version"
          disabled={versions[versions.length - 1] === doc.body}
          onClick={() => dispatch({ type: "saveWorkVersion", projectId, docId })}>Save current version</button>
        <p>Restoring keeps the current text as a new version, so you can undo it. Up to 10 versions are kept.</p>
        {versions.map((body, version) => (
          <details key={version} data-testid={`work-version-${version + 1}`}>
            <summary>Version {version + 1}{version === versions.length - 1 ? " (latest saved)" : ""}</summary>
            <p>Changes from this version to the current text</p>
            <DiffView testId={`work-version-diff-${version + 1}`} before={body} after={doc.body} />
            <button type="button" className="btn btn-secondary btn-small" data-testid={`work-restore-${version + 1}`}
              disabled={body === doc.body}
              onClick={() => dispatch({ type: "restoreWorkVersion", projectId, docId, version, expectedRevision: doc.revision ?? 0 })}>
              Restore version {version + 1}
            </button>
          </details>
        )).reverse()}
      </details>

      <div className="doc-scroll" ref={scrollRef}>
        <article className="paper">
          <div className="paper-grow paper-title">
            <div className="paper-mirror" aria-hidden="true">
              {doc.title || UNTITLED_DOC}
              {"\u200b"}
            </div>
            <textarea
              ref={titleRef}
              rows={1}
              value={doc.title}
              placeholder={UNTITLED_DOC}
              aria-label="Document title"
              onChange={(event) => rename(event.target.value)}
              onKeyDown={onTitleKeyDown}
            />
          </div>
          <div className="paper-grow paper-body">
            <div className="paper-mirror" aria-hidden="true">
              {doc.body}
              {"\u200b"}
            </div>
            <textarea
              ref={bodyRef}
              value={doc.body}
              placeholder="Start writing"
              aria-label="Document text"
              onChange={(event) =>
                dispatch({ type: "setDocBody", projectId, docId, body: event.target.value })
              }
            />
          </div>
        </article>
      </div>

      <footer className="doc-status">
        <span aria-live="off">
          {words} {words === 1 ? "word" : "words"}
        </span>
        <span className="doc-status-note">{saveLabel}</span>
      </footer>
    </section>
  );
}
