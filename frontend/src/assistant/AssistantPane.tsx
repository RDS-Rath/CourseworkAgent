import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { topicPrompt, planPrompt, revisionPrompt } from "./briefAnalysis";
import AgentConnection from './AgentConnection';
import type { SavedRun, WorkDoc } from "../types";
import DatasetCheck from "./DatasetCheck";
import GuidedRun from "./GuidedRun";
import BriefReview from "./BriefReview";
import { buildRequest, assignmentContext } from "./context";
import type { ChatMessage } from "./context";
import { visibleSourceText } from "../sources/SourceReader";
import { errorCode, isDesktop, listLocalModels, localChat } from "./ollama";
import type { LocalModel, Provider } from "./ollama";
import "./AssistantPane.css";

interface AssistantPaneProps {
  project: {
    id: number;
    title: string;
    institution: string;
    module: string;
    sources?: { id: number; filename: string; content: string }[];
  };
  documents: WorkDoc[];
  onApply: (id: number, expectedBody: string, body: string) => void;
  run?: SavedRun;
  onRun: (run: SavedRun) => void;
  messages: ChatMessage[];
  draft: string;
  onDraft: (value: string) => void;
  onMessages: (messages: ChatMessage[]) => void;
  approvedPlans: string[];
  onSavePlan: (body: string) => void;
  onSource: (id: number, query: string) => void;
}

const MODEL_KEY = "courseworkagent.assistant.model";
const PROVIDER_KEY = "courseworkagent.assistant.provider";
const UNKNOWN_ERROR = "Local AI chat failed. (code: unknown)";

type CheckState = "idle" | "checking" | "ready" | "error";

function savedProvider(): Provider {
  try {
    const provider = window.localStorage.getItem(PROVIDER_KEY);
    return provider === "magnitude" || provider === "ollama" ? provider : "magnitude";
  } catch {
    return "magnitude";
  }
}

function storeProvider(provider: Provider): void {
  try {
    window.localStorage.setItem(PROVIDER_KEY, provider);
  } catch {
    return;
  }
}

function savedModel(provider: Provider): string | null {
  try {
    return window.localStorage.getItem(`${MODEL_KEY}.${provider}`);
  } catch {
    return null;
  }
}

function storeModel(provider: Provider, model: string): void {
  try {
    window.localStorage.setItem(`${MODEL_KEY}.${provider}`, model);
  } catch {
    // A blocked localStorage does not affect the selected value in memory.
  }
}

function messageFromError(err: unknown): string {
  return err instanceof Error ? err.message : UNKNOWN_ERROR;
}

function WorkingIndicator({ label }: { label: string }) {
  return (
    <span className="ap-working">
      <span className="ap-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      {label}
    </span>
  );
}

export default function AssistantPane({ project, run, onRun, documents, onApply, messages, draft, onDraft, onMessages, onSource, onSavePlan, approvedPlans }: AssistantPaneProps) {
  const desktop = isDesktop();
  const [cli, setCli] = useState<"codex" | "claude" | null>(null);
  const mountedRef = useRef(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [provider, setProvider] = useState<Provider>(savedProvider);
  const [checkState, setCheckState] = useState<CheckState>("idle");
  const [hasChecked, setHasChecked] = useState(false);
  const [models, setModels] = useState<LocalModel[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [checkError, setCheckError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const [choice,setChoice] = useState("");
  const [change,setChange] = useState("");
  const providerName = provider === "magnitude" ? "Magnitude" : "Ollama";

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, pending, sendError]);

  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : undefined;
  const checking = checkState === "checking";
  const unreachable = checkState === "error" && errorCode(checkError) === `${provider}-unreachable`;
  const showSetup = desktop && ((checkState === "ready" && models.length === 0) || unreachable);
  const canSend = desktop && checkState === "ready" && selectedModel !== "" && draft.trim() !== "" && !pending;
  const canRetry = desktop && checkState === "ready" && selectedModel !== "" && !pending && lastMessage?.role === "user";

  async function checkModels(): Promise<void> {
    if (!desktop) return;
    setCheckState("checking");
    setCheckError(null);
    try {
      const nextModels = await listLocalModels(provider);
      if (!mountedRef.current) return;
      setModels(nextModels);
      const saved = savedModel(provider);
      setSelectedModel(saved && nextModels.some((model) => model.name === saved) ? saved : nextModels[0]?.name ?? "");
      setHasChecked(true);
      setCheckState("ready");
    } catch (err) {
      if (!mountedRef.current) return;
      setModels([]);
      setSelectedModel("");
      setCheckError(messageFromError(err));
      setHasChecked(true);
      setCheckState("error");
    }
  }

  function chooseProvider(nextProvider: Provider): void {
    if (nextProvider === provider) return;
    setProvider(nextProvider);
    storeProvider(nextProvider);
    setCheckState("idle");
    setHasChecked(false);
    setModels([]);
    setSelectedModel("");
    setCheckError(null);
  }

  function fillStarter(): void {
    onDraft("From the assignment brief, list the deliverables I need to produce and tell me the next decision I should make.");
    textareaRef.current?.focus();
  }

  async function requestReply(conversation: ChatMessage[], question: string, model: string): Promise<void> {
    setSendError(null);
    setPending(true);
    try {
      const passages = await assignmentContext(project, question);
      const included = new Set(passages.map(p => p.sourceId));
      const skippedIds = (project.sources ?? []).filter(s => !included.has(s.id)).map(s => s.id);
      const refs = passages.map(({ sourceId, start, end }) => ({sourceId, start, end}));
      const request = buildRequest(project, conversation, passages);
      const reply = await localChat(provider, model, request.system, request.messages);
      if (!mountedRef.current) return;
      onMessages([...conversation, { role: "assistant", content: reply, refs, skippedIds }]);
    } catch (err) {
      if (!mountedRef.current) return;
      setSendError(messageFromError(err));
    } finally {
      if (mountedRef.current) setPending(false);
    }
  }

  function requestPlan(text: string) {
    if (pending) return;
    if (!selectedModel || checkState !== "ready") {
      onDraft(text);
      textareaRef.current?.focus();
      return;
    }
    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    onMessages(next);
    onDraft("");
    void requestReply(next,text,selectedModel);
  }

  function send(): void {
    if (!canSend) return;
    const text = draft.trim();
    const next: ChatMessage[] = [...messages, { role: "user", content: text }];
    onMessages(next);
    onDraft("");
    void requestReply(next, text, selectedModel);
  }

  function retry(): void {
    if (!canRetry || !lastMessage) return;
    void requestReply(messages, lastMessage.content, selectedModel);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    send();
  }

  function onComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && canSend) {
      event.preventDefault();
      send();
    }
  }

  return (
    <section className="assistant-pane" aria-label="Local AI chat">
      <header className="ap-header">
        <div className="ap-heading">
          <h1>Local AI chat</h1>

        </div>
      </header>

      {!desktop && <p className="ap-notice">Local AI chat is available in the desktop app.</p>}

      {showSetup && (
        <div className="ap-setup">
          <p>Set up a local model to start:</p>
          {provider === "magnitude" ? (
            <ol>
              <li>Open Magnitude on this computer.</li>
              <li>Load a model in Magnitude (this app never downloads models).</li>
              <li>Click Refresh.</li>
            </ol>
          ) : (
            <ol>
              <li>Install Ollama from ollama.com and start it.</li>
              <li>
                In a terminal, download a model yourself, for example <code>ollama pull llama3.2</code> (this app never
                downloads models).
              </li>
              <li>Click Refresh.</li>
            </ol>
          )}
        </div>
      )}
      {checkState === "error" && !unreachable && (
        <p className="ap-error" role="alert">
          {checkError}
        </p>
      )}

      <div className="ap-thread-scroll" ref={scrollRef} role="log" aria-live="polite" aria-label="Local AI conversation">
        <div className="ap-thread-inner">

          {desktop && !!project.sources?.length && <GuidedRun key={project.id} project={project} saved={run} onSave={onRun} documents={documents} onApply={onApply} onKeep={onSavePlan} provider={provider} model={selectedModel} disabled={!selectedModel || checkState !== "ready" || pending} onSource={onSource} />}
          {desktop && <DatasetCheck sources={project.sources ?? []} />}
          {!!project.sources?.length && <BriefReview sources={project.sources} onSource={onSource} disabled={pending} onRequest={requestPlan} />}
          {messages.length === 0 && !pending && (
            <div className="ap-empty">
              <p>
                Chat reads short briefs in full. For longer material it uses matching passages and assignment requirements.
              </p>
              {(project.sources ?? []).length > 0 && (
                <button type="button" className="btn btn-secondary btn-small ap-starter" onClick={fillStarter}>
                  Ask for deliverables and next decision
                </button>
              )}
            </div>
          )}
          {messages.length > 0 && (
            <ol className="ap-thread">
              {messages.map((message, index) => (
                <li
                  key={index}
                  className={message.role === "user" ? "ap-message ap-message-user" : "ap-message ap-message-assistant"}
                >
                  <span className="ap-role">{message.role === "user" ? "You" : "Local AI"}</span>
                  <p className="ap-text">
                    {message.role === "user" ? message.content :
                      message.content.split(/(\*\*[^*\n]+\*\*)/g).map((part, n) =>
                        n % 2 ? <strong key={n}>{part.slice(2, -2)}</strong> : part)}
                  </p>
                  {index === messages.length - 1 && message.role === "assistant" && messages[index-1]?.content === topicPrompt && <div className="plan-actions">
                    {message.content.split(/\n/).filter(line => /^\s*\**[1-3][.)]/.test(line)).slice(0,3).map((line,n) =>
                      <button type="button" className="btn btn-secondary" key={n} disabled={pending} onClick={() => requestPlan(planPrompt + "\nSelected topic: " + line)}>Choose option {n+1}</button>)}
                    <label>Your own topic<input value={choice} onChange={e => setChoice(e.target.value)} /></label>
                    <button type="button" className="btn btn-secondary" disabled={!choice.trim() || pending} onClick={() => requestPlan(planPrompt + "\nSelected topic: " + choice.trim())}>Use my topic</button>
                  </div>}
                  {index === messages.length - 1 && message.role === "assistant" && [planPrompt, revisionPrompt].some(prefix => messages[index-1]?.content.startsWith(prefix)) && <div className="plan-actions">
                    <label>Change to the plan<input value={change} onChange={e => setChange(e.target.value)} /></label>
                    <button type="button" className="btn btn-secondary" disabled={!change.trim() || pending} onClick={() => {requestPlan(revisionPrompt + change.trim());setChange("");}}>Revise plan</button>
                    <button type="button" className="btn btn-primary" disabled={approvedPlans.includes(message.content)} onClick={() => onSavePlan(message.content)}>{approvedPlans.includes(message.content) ? "Approved in Work" : "Approve plan"}</button>
                  </div>}
                  {message.refs && (
                    <div className="ap-context">
                      {message.refs.length ? "Sources sent" : "No matching sources sent"}
                      {!!message.skippedIds?.length && <details><summary>Sources skipped ({message.skippedIds.length})</summary><ul>{message.skippedIds.map(id => <li key={id}>{project.sources?.find(source => source.id === id)?.filename ?? "Removed source"}</li>)}</ul></details>}
                      {message.refs.map(({ sourceId, start, end }, i) => {
                        const source = project.sources?.find((s) => s.id === sourceId);
                        if (!source) return <span key={i}>Source removed</span>;
                        return (
                          <button key={i} type="button" className="ap-context-item"
                            aria-label={`Open ${source.filename} at this excerpt`}
                            title={source.filename}
                            onClick={() => onSource(sourceId,
                              visibleSourceText(source.filename, source.content).slice(start, end))}>
                            {source.filename}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
          {pending && (
            <div className="ap-thinking">
              <WorkingIndicator label="Local AI is thinking" />
            </div>
          )}
          {!pending && lastMessage?.role === "user" && (
            <div className="ap-retry-row">
              {sendError ? (
                <p className="ap-error" role="alert">
                  {sendError}
                </p>
              ) : (
                <p>No reply yet.</p>
              )}
              <button type="button" className="btn btn-secondary btn-small" disabled={!canRetry} onClick={retry}>
                Retry
              </button>
            </div>
          )}
        </div>
      </div>

      {cli && <AgentConnection key={project.id} agent={cli} onClose={() => setCli(null)} project={project} onSource={onSource} />}
      <form className="ap-composer" onSubmit={onSubmit}>
        <textarea
          ref={textareaRef}
          value={draft}
          rows={3}
          maxLength={3000}
          placeholder="Ask about this project"
          aria-label="Message local AI"
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={onComposerKeyDown}
        />
        <div className="ap-composer-row">
          <div className="agent-toolbar">
            <select aria-label="Choose an agent" className="agent-picker" value={provider} disabled={!desktop || checking || pending}
              onChange={event => {
                const value = event.target.value;
                if (value === "claude" || value === "codex") setCli(value);
                else if (value === "magnitude" || value === "ollama") chooseProvider(value);
              }}>
              <optgroup label="Chat on this device"><option value="magnitude">Magnitude</option><option value="ollama">Ollama</option></optgroup>
              <optgroup label="External CLI setup"><option value="codex">Codex CLI…</option><option value="claude">Claude Code…</option></optgroup>
            </select>
        <div className="ap-connect-row">
          <button
            type="button"
            className="btn btn-secondary btn-small ap-check"
            aria-label={hasChecked ? `Refresh ${providerName} models` : `Connect to ${providerName}`}
            disabled={!desktop || checking || pending}
            onClick={() => void checkModels()}
          >
            {hasChecked ? "Refresh" : "Connect"}
          </button>
          {checking && <WorkingIndicator label="Checking" />}
          {checkState === "ready" && models.length > 0 && (
            <label className="ap-model-label">
              <span>Model</span>
              <select
                value={selectedModel}
                title={selectedModel}
                disabled={pending}
                onChange={(event) => {
                  setSelectedModel(event.target.value);
                  storeModel(provider, event.target.value);
                }}
              >
                {models.map((model) => (
                  <option key={model.name} value={model.name} title={model.name}>
                    {model.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={!canSend}>
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
