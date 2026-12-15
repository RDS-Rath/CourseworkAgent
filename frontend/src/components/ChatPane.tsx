import { useEffect, useLayoutEffect, useRef } from "react";
import type { Dispatch, FormEvent, KeyboardEvent } from "react";
import { ArrowUp, Layers, WifiOff } from "lucide-react";
import { chatTitle } from "../state";
import type { Action } from "../state";
import type { Chat } from "../types";

interface ChatPaneProps {
  projectId: number;
  chat: Chat;
  dispatch: Dispatch<Action>;
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const MAX_COMPOSER_HEIGHT = 168;

export default function ChatPane({ projectId, chat, dispatch }: ChatPaneProps) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatId = chat.id;
  const title = chatTitle(chat);
  const ready = chat.draft.trim() !== "";

  useEffect(() => {
    inputRef.current?.focus();
  }, [chatId]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [chatId, chat.notes.length]);

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, MAX_COMPOSER_HEIGHT)}px`;
  }, [chatId, chat.draft]);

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
    <section className="chat" aria-label="Chat">
      <header className="chat-head">
        <h1 className="chat-title" title={title}>
          {title}
        </h1>
        <span className="chat-badge">
          <WifiOff size={12} strokeWidth={2} aria-hidden="true" />
          Session only · Offline
        </span>
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        {chat.notes.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-glyph" aria-hidden="true">
              <Layers size={18} strokeWidth={2} />
            </span>
            <h2>What are you working on?</h2>
            <p>
              Write a note below to start this chat. Notes are kept for this session only. The app
              is offline, so nothing is sent anywhere and nothing replies.
            </p>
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
          Enter adds the note, Shift+Enter starts a new line. Local notes only, no AI replies.
        </p>
      </form>
    </section>
  );
}
