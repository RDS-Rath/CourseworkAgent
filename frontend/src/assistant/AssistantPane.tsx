import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { topicPrompt, planPrompt, revisionPrompt } from "./briefAnalysis";
import { Settings } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import WebProject from "./WebProject";
import Modal from "../components/Modal";
import BriefReview from "./BriefReview";
import DatasetCheck from "./DatasetCheck";
import ReviewPanel from "../review/ReviewPanel";
import DeliverablePanel from "./DeliverablePanel";
import type { Deliverable } from "../deliverable";
import GuidedRun, { DECISION_LIMIT } from "./GuidedRun";
import type { DecisionMode, GuidedRunHandle } from "./GuidedRun";
import type { SavedRun, WorkDoc } from "../types";
import { buildRequest, assignmentContext } from "./context";
import type { ChatMessage } from "./context";
import { visibleSourceText } from "../sources/SourceReader";
import { connectProvider, errorCode, isDesktop, listLocalModels, localChat } from "./ollama";
import { pickModel, pickProvider } from "./models";
import type { LocalModel, Provider } from "./ollama";
import "./AssistantPane.css";

interface AssistantPaneProps {
  project: {
    id: number;
    title: string;
    institution: string;
    module: string;
    sources?: { id: number; filename: string; content: string }[];
    createdAt: Date;
  };
  documents: WorkDoc[];
  activeDocId: number | null;
  onAccept: (proposal: Deliverable) => void;
  onApply: (id: number, expectedBody: string, body: string) => void;
  run?: SavedRun;
  onRun: (run: SavedRun) => void;
  messages: ChatMessage[];
  draft: string;
  onDraft: (value: string) => void;
  onMessages: (messages: ChatMessage[]) => void;
  approvedPlans: string[];
  onSavePlan: (body: string) => void;
  onSource: (id: number, query: string, occurrence?: number) => void;
}

const MODEL_KEY = "courseworkagent.assistant.model";
const PROVIDER_KEY = "courseworkagent.assistant.provider";
const UNKNOWN_ERROR = "Local AI chat failed. (code: unknown)";

type CheckState = "idle" | "checking" | "ready" | "error";
type KeyStatus = "none" | "session" | "saved" | "unreadable";

const KEY_STATUS_TEXT: Record<KeyStatus, string> = {
  none: "No key saved.",
  session: "Key held until the app closes.",
  saved: "Key saved for your Windows account in this workspace.",
  unreadable: "The saved key cannot be read here. Forget it or enter it again.",
};

function savedProvider(): Provider {
  try {
    return pickProvider(window.localStorage.getItem(PROVIDER_KEY));
  } catch {
    return pickProvider(null);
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

export default function AssistantPane({ project, run, onRun, documents, activeDocId, onAccept, onApply, messages, draft, onDraft, onMessages, onSource, onSavePlan, approvedPlans }: AssistantPaneProps) {
  const desktop = isDesktop();
  const [settings, setSettings] = useState(false);
  const [webError, setWebError] = useState("");
  const settingsRef = useRef<HTMLDialogElement>(null);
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
  // While the planner waits for an answer, the composer sends that answer and not a chat message.
  const guidedRef = useRef<GuidedRunHandle>(null);
  const [decisionMode, setDecisionMode] = useState<DecisionMode>("none");

  const [choice,setChoice] = useState("");
  const [change,setChange] = useState("");
  const providerName = { magnitude: "Magnitude", ollama: "Ollama", openai: "OpenAI", anthropic: "Claude" }[provider];
  const hosted = provider === "openai" || provider === "anthropic";
  const [section, setSection] = useState<"models" | "web">("models");
  const [keyStatus, setKeyStatus] = useState<KeyStatus>("none");
  const [keyDraft, setKeyDraft] = useState("");
  const [modelNote, setModelNote] = useState("");
  // Bumped whenever the provider changes so a late model list is ignored.
  const checkRef = useRef(0);
  // A remembered or session key reconnects the chosen hosted provider without opening Settings.
  useEffect(() => {
    if (!desktop || !hosted) return;
    let active = true;
    void invoke<KeyStatus>("provider_key_status", { provider })
      .then((status) => {
        if (!active) return;
        setKeyStatus(status);
        if (status === "saved" || status === "session") void checkModels();
      })
      .catch(() => { if (active) setKeyStatus("none"); });
    return () => { active = false; };
  }, [provider]);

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
  const showSetup = desktop && !hosted && ((checkState === "ready" && models.length === 0) || unreachable);
  const chatReady = desktop && checkState === "ready" && selectedModel !== "" && draft.trim() !== "" && !pending;
  const answerReady = desktop && decisionMode === "awaiting" && checkState === "ready" && selectedModel !== ""
    && draft.trim() !== "" && draft.trim().length <= DECISION_LIMIT && !pending;
  const canSend = decisionMode === "none" ? chatReady : answerReady;
  const canRetry = desktop && checkState === "ready" && selectedModel !== "" && !pending && lastMessage?.role === "user";

  async function checkModels(load = () => listLocalModels(provider)): Promise<boolean> {
    if (!desktop) return false;
    const check = ++checkRef.current;
    setCheckState("checking");
    setCheckError(null);
    setModelNote("");
    try {
      const nextModels = await load();
      if (!mountedRef.current || check !== checkRef.current) return false;
      setModels(nextModels);
      const saved = savedModel(provider);
      const picked = pickModel(saved, nextModels);
      setSelectedModel(picked);
      if (picked && !saved) storeModel(provider, picked);
      else if (picked && picked !== saved) setModelNote(`${saved} is no longer offered. Using ${picked}.`);
      setHasChecked(true);
      setCheckState("ready");
      return true;
    } catch (err) {
      if (!mountedRef.current || check !== checkRef.current) return false;
      setModels([]);
      setSelectedModel("");
      setCheckError(messageFromError(err));
      setHasChecked(true);
      setCheckState("error");
      return false;
    }
  }

  async function saveAndConnect(remember: boolean): Promise<void> {
    const connected = await checkModels(() => connectProvider(provider, keyDraft, remember));
    if (!connected || !mountedRef.current) return;
    setKeyDraft("");
    setKeyStatus(remember ? "saved" : "session");
  }

  async function forgetKey(): Promise<void> {
    setWebError("");
    try {
      await invoke("forget_provider_key", { provider });
      checkRef.current += 1;
      setKeyStatus("none");
      setModels([]);
      setSelectedModel("");
      setCheckError(null);
      setModelNote("");
      setHasChecked(false);
      setCheckState("idle");
    } catch {
      setWebError("Could not remove the saved key.");
    }
  }

  function chooseProvider(nextProvider: Provider): void {
    if (nextProvider === provider) return;
    checkRef.current += 1;
    setProvider(nextProvider);
    storeProvider(nextProvider);
    setKeyStatus("none");
    setModelNote("");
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

  // Sends the composer text to the paused run. The draft is cleared only once the answer is recorded.
  async function answerPlanner(): Promise<void> {
    const accepted = await guidedRef.current?.answer(draft.trim());
    if (accepted && mountedRef.current) onDraft("");
  }

  function send(): void {
    if (!canSend) return;
    if (decisionMode === "awaiting") {
      void answerPlanner();
      return;
    }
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

  async function openWeb(provider: "openai" | "anthropic") {
    setWebError("");
    try { await invoke("open_provider_web", { provider }); }
    catch (error) { setWebError(String(error)); }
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
          <h1>{hosted ? providerName + " chat" : "Local AI chat"}</h1>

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

          {desktop && !!project.sources?.length && <GuidedRun key={project.id} ref={guidedRef} project={project} saved={run} onSave={onRun} documents={documents} onApply={onApply} onKeep={onSavePlan} provider={provider} model={selectedModel} disabled={!selectedModel || checkState !== "ready" || pending} onSource={onSource} onDecisionMode={setDecisionMode} />}
          {desktop && <DatasetCheck key={project.id} sources={project.sources ?? []} />}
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
                  <span className="ap-role">{message.role === "user" ? "You" : "Assistant"}</span>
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
          {desktop && <ReviewPanel key={"review-"+project.id} project={project} documents={documents} provider={provider} model={selectedModel} ready={checkState === "ready" && !pending} />}
          {desktop && <DeliverablePanel key={project.id} project={project} documents={documents} activeDocId={activeDocId} provider={provider} model={selectedModel} disabled={!selectedModel || checkState !== "ready" || pending} onAccept={onAccept} />}
          {pending && (
            <div className="ap-thinking">
              <WorkingIndicator label="Preparing reply" />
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

      {settings && <Modal dialogRef={settingsRef} titleId="model-settings" title="Pantheon settings" closeLabel="Close model settings" onClose={() => { setKeyDraft(""); setSettings(false); }}>
        <div className="cli-setup">
          <nav className="settings-tabs" aria-label="Settings sections"><button type="button" aria-pressed={section === "models"} onClick={() => setSection("models")}>Models and providers</button><button type="button" aria-pressed={section === "web"} onClick={() => setSection("web")}>Web connections</button></nav>
          {section === "models" && <><h3>Models and providers</h3>
          <label>Provider <select value={provider} disabled={checking || pending}
            onChange={event => { setKeyDraft(""); chooseProvider(event.target.value as Provider); }}>
            <option value="magnitude">Magnitude</option>
            <option value="ollama">Ollama</option><option value="openai">OpenAI API</option><option value="anthropic">Claude API</option>
          </select></label>
          {(!hosted || keyStatus === "saved" || keyStatus === "session") &&
          <button type="button" className="btn btn-secondary btn-small" disabled={!desktop || checking || pending}
            onClick={() => void checkModels()}>{checking ? "Checking…" : hasChecked ? "Refresh models" : "Connect"}</button>}
          {hosted && <><label>{providerName} API key <input type="password" autoComplete="off" value={keyDraft} onChange={event => setKeyDraft(event.target.value)} /></label>
            <p>Chat connects directly to {providerName}. No tunnel is needed, and this key is separate from any tunnel key. Sending a message shares its project context and uses your API billing.</p>
            <button type="button" className="btn btn-primary btn-small" disabled={!desktop || !keyDraft.trim() || checking || pending} onClick={() => void saveAndConnect(true)}>{checking ? "Connecting…" : "Save and connect"}</button>
            <button type="button" className="btn btn-secondary btn-small" disabled={!desktop || !keyDraft.trim() || checking || pending} onClick={() => void saveAndConnect(false)}>Use for this session only</button>
            <p role="status">{KEY_STATUS_TEXT[keyStatus]}</p>
            {keyStatus !== "none" && <button type="button" className="btn btn-secondary btn-small" disabled={checking || pending} onClick={() => void forgetKey()}>Forget API key</button>}</>}
          {models.length > 0 && <label>Model <select value={selectedModel} disabled={pending}
            onChange={event => { setSelectedModel(event.target.value); storeModel(provider, event.target.value); setModelNote(""); }}>
            {models.map(model => <option key={model.name} value={model.name}>{model.label}</option>)}
          </select></label>}
          <p role="status">{checkError ?? (models.length ? models.length + " models available. " + modelNote : "")}</p>
          </>}
          {section === "web" && <><h3>Web connections</h3>
          <p>Continue in your browser and sign in with the provider there.</p>
          <WebProject key={project.id} project={project} onSource={(id,text)=>{setSettings(false);onSource(id,text);}} />
          <button type="button" className="btn btn-secondary btn-small" onClick={() => void openWeb("openai")}>Open ChatGPT</button>
          <button type="button" className="btn btn-secondary btn-small" onClick={() => void openWeb("anthropic")}>Open Claude</button>
          </>}
          {webError && <p role="alert">{webError}</p>}
        </div>
      </Modal>}
      <form className="ap-composer" onSubmit={onSubmit}>
        <textarea
          ref={textareaRef}
          value={draft}
          rows={3}
          maxLength={decisionMode === "none" ? 3000 : DECISION_LIMIT}
          placeholder={decisionMode === "none" ? "Ask about this project" : "Answer the planner's question"}
          aria-label="Message local AI"
          disabled={decisionMode === "sending"}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={onComposerKeyDown}
        />
        {decisionMode !== "none" && <p>{draft.trim().length} of {DECISION_LIMIT} characters</p>}
        <div className="ap-composer-row">
          <div className="agent-toolbar">
            <button type="button" className="icon-btn" aria-label="Model settings" title="Pantheon settings" onClick={() => setSettings(true)}><Settings size={16} /></button>
            {models.length === 0 && <button type="button" className="btn btn-secondary btn-small" onClick={() => setSettings(true)}>{providerName} · Choose model</button>}
          {checkState === "ready" && models.length > 0 && (
            <label className="ap-model-label">

              <select
                value={selectedModel}
                title={selectedModel}
                aria-label="Chat model"
                className="agent-picker"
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
          <button type="submit" className="btn btn-primary" disabled={!canSend}>
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
