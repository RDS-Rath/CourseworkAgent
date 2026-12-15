import { useEffect, useLayoutEffect, useRef } from "react";
import type { Dispatch, FormEvent, KeyboardEvent } from "react";
import { ArrowUp, FilePlus, Layers, PanelRightClose, WifiOff } from "lucide-react";
import { chatTitle } from "../state";
import type { Action } from "../state";
import type { Chat } from "../types";

interface ChatPaneProps {
  projectId: number;
  chat: Chat;
  dockWidth?: number;
  dispatch: Dispatch<Action>;
  saveLabel: string;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const MAX_COMPOSER_HEIGHT = 168;

export default function ChatPane({ projectId, chat, dockWidth, dispatch, saveLabel }: ChatPaneProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatId = chat.id;
  const title = chatTitle(chat);
  const ready = chat.draft.trim() !== "";
  const docked = dockWidth !== undefined;

  useEffect(() => {
    if (!docked) inputRef.current?.focus();
  }, [chatId, docked]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [chatId, chat.notes.length]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, MAX_COMPOSER_HEIGHT)}px`;
  }, [chatId, chat.draft, dockWidth]);

  const addNote = () => {
    if (ready) dispatch({ type: "addNote", projectId, chatId, now: new Date() });
    inputRef.current?.focus();
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    addNote();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      addNote();
    }
  };

  return (
    <section
      id="chat-panel"
      className={docked ? "chat is-docked" : "chat"}
      style={docked ? { width: dockWidth } : undefined}
      aria-label="Notes"
    >
      <header className="chat-head">
        <h1 className="chat-title" title={title}>
          {title}
        </h1>
        {docked ? (
          <button
            type="button"
            className="icon-btn"
            aria-label="Hide notes panel"
            title="Hide notes panel"
            onClick={() => dispatch({ type: "toggleChat" })}
          >
            <PanelRightClose size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        ) : (
          <span className="chat-badge">
            <WifiOff size={12} strokeWidth={2} aria-hidden="true" />
            {saveLabel} · Offline
          </span>
        )}
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        {chat.notes.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-glyph" aria-hidden="true">
              <Layers size={18} strokeWidth={2} />
            </span>
            <h2>No notes yet</h2>
            <p>
              {docked
                ? "Write a note below. Nothing replies."
                : "Write a note below or start a document. Nothing replies."}
            </p>
            {!docked && (
              <button
                type="button"
                className="btn btn-secondary chat-empty-action"
                onClick={() => dispatch({ type: "newDoc", projectId })}
              >
                <FilePlus size={15} strokeWidth={2} aria-hidden="true" />
                New document
              </button>
            )}
          </div>
        ) : (
          <ol className="thread">
            {chat.notes.map((note) => (
              <li key={note.id} className="note">
                <p className="note-text">{note.text}</p>
                <time className="note-time" dateTime={note.createdAt.toISOString()}>
                  {timeFormat.format(note.createdAt)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </div>

      <form className="composer-dock" onSubmit={onSubmit}>
        <div className="composer">
          <textarea
            ref={inputRef}
            className="composer-input"
            rows={1}
            value={chat.draft}
            placeholder="Write a note"
            aria-label="Note"
            onChange={(event) =>
              dispatch({ type: "setDraft", projectId, chatId, draft: event.target.value })
            }
            onKeyDown={onKeyDown}
          />
          <button
            type="submit"
            className={ready ? "composer-send is-ready" : "composer-send"}
            aria-label="Add note"
            title="Add note"
          >
            <ArrowUp size={17} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
        <p className="composer-hint">
          {docked
            ? "Private notes. Open AI Chat to ask a question."
            : "Enter saves a note. Shift+Enter starts a new line. Notes stay private."}
        </p>
      </form>
    </section>
  );
}
