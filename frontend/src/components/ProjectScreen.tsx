import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Dispatch } from "react";
import Sidebar from "./Sidebar";
import ChatPane from "./ChatPane";
import AssistantPane from "../assistant/AssistantPane";
import DocPane from "./DocPane";
import ProjectStart from "./ProjectStart";
import Resizer from "./Resizer";
import SourceReader from "../sources/SourceReader";
import { SIDEBAR_DEFAULT_WIDTH } from "../state";
import type { Action } from "../state";
import type { Project } from "../types";

interface ProjectScreenProps {
  projects: Project[];
  project: Project;
  sidebarOpen: boolean;
  chatOpen: boolean;
  sidebarWidth: number;
  chatWidth: number | null;
  dispatch: Dispatch<Action>;
  saveLabel: string;
  onProjectSettings: (projectId: number, trash?: boolean) => void;
  onAddSources: (projectId: number) => void;
  onRemoveSource: (projectId: number, sourceId: number) => void;
}

const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 360;
const CHAT_MIN = 264;
const CHAT_MAX = 640;
const CHAT_RATIO = 0.31;
const CENTRE_MIN = 300;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export default function ProjectScreen({
  projects,
  project,
  sidebarOpen,
  chatOpen,
  sidebarWidth,
  chatWidth,
  dispatch,
  saveLabel,
  onProjectSettings,
  onAddSources,
  onRemoveSource,
}: ProjectScreenProps) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => window.innerWidth);

  useLayoutEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return;
    setWidth(workspace.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(workspace);
    return () => observer.disconnect();
  }, []);

  const projectId = project.id;
  const [cite, setCite] = useState<{ projectId: number; sourceId: number; query: string; occurrence?: number; seq: number } | null>(null);
  const seqRef = useRef(0);
  const currentIdRef = useRef(project.id);
  currentIdRef.current = project.id;

  const assistantProject = useMemo(
    () => ({
      id: project.id,
      title: project.title,
      institution: project.institution,
      module: project.module,
      sources: project.sources,
      createdAt: project.createdAt,
    }),
    [project.id, project.title, project.institution, project.module, project.sources, project.createdAt],
  );

  useEffect(() => {
    if (cite && (cite.projectId !== project.id || cite.sourceId !== project.activeSourceId)) setCite(null);
  }, [cite, project.id, project.activeSourceId]);

  const chat = project.chats.find((c) => c.id === project.activeChatId) ?? project.chats[0];
  const doc = project.docs.find((d) => d.id === project.activeDocId);
  const source = project.sources.find((item) => item.id === project.activeSourceId);
  const activeCite = cite && source && cite.projectId === project.id && cite.sourceId === source.id ? cite : null;
  const showStart = !source && !doc && project.sources.length === 0;
  const hasCentre = source !== undefined || doc !== undefined || showStart;
  const chatDocked = hasCentre && chatOpen;

  const sidebarMax = Math.max(
    SIDEBAR_MIN,
    Math.min(SIDEBAR_MAX, width - CENTRE_MIN - (chatDocked ? CHAT_MIN : 0)),
  );
  const railWidth = sidebarOpen ? clamp(sidebarWidth, SIDEBAR_MIN, sidebarMax) : 0;
  const chatMax = Math.max(CHAT_MIN, Math.min(CHAT_MAX, width - railWidth - CENTRE_MIN));
  const dockWidth = clamp(chatWidth ?? Math.round(width * CHAT_RATIO), CHAT_MIN, chatMax);

  return (
    <div className="workspace" ref={workspaceRef}>
      {sidebarOpen && (
        <Sidebar
          projects={projects}
          activeProjectId={project.id}
          width={railWidth}
          dispatch={dispatch}
          onProjectSettings={onProjectSettings}
          onAddSources={onAddSources}
          onRemoveSource={onRemoveSource}
        />
      )}
      {sidebarOpen && (
        <Resizer
          label="Resize project panel"
          controls="project-panel"
          edge="start"
          value={railWidth}
          min={SIDEBAR_MIN}
          max={sidebarMax}
          onResize={(next) => dispatch({ type: "setSidebarWidth", width: next })}
          onReset={() => dispatch({ type: "setSidebarWidth", width: SIDEBAR_DEFAULT_WIDTH })}
        />
      )}
      {source ? (
        <SourceReader
          key={`${source.id}:${activeCite?.seq ?? 0}`}
          filename={source.filename}
          content={source.content}
          query={activeCite?.query} occurrence={activeCite?.occurrence}
          onClose={() => dispatch({ type: "closeSource", projectId: project.id })}
        />
      ) : doc ? (
        <DocPane
          projectId={project.id}
          doc={doc}
          focused={!sidebarOpen && !chatOpen}
          dispatch={dispatch}
          saveLabel={saveLabel}
        />
      ) : showStart ? (
        <ProjectStart
          project={project}
          onAddSources={() => onAddSources(project.id)}
          onNewDoc={() => dispatch({ type: "newDoc", projectId: project.id })}
          onProjectSettings={() => onProjectSettings(project.id)}
        />
      ) : null}
      {chatDocked && (
        <Resizer
          label="Resize chat panel"
          controls="chat-panel"
          edge="end"
          value={dockWidth}
          min={CHAT_MIN}
          max={chatMax}
          onResize={(next) => dispatch({ type: "setChatWidth", width: next })}
          onReset={() => dispatch({ type: "setChatWidth", width: null })}
        />
      )}
      {(!hasCentre || chatOpen) &&
        (project.pane === "notes" ? (
          <ChatPane
            projectId={project.id}
            chat={chat}
            dockWidth={hasCentre ? dockWidth : undefined}
            dispatch={dispatch}
            saveLabel={saveLabel}
          />
        ) : (
          <div
            id="chat-panel"
            className={hasCentre ? "assistant-dock is-docked" : "assistant-dock"}
            style={hasCentre ? { width: dockWidth } : undefined}
          >
            <AssistantPane
              approvedPlans={project.docs.filter(d => d.title === "Approved work plan").map(d => d.body)}
              onSavePlan={body => dispatch({ type: "newDoc", projectId, initial: { title: "Approved work plan", body } })}
              key={project.id}
              project={assistantProject}
              documents={project.docs}
              activeDocId={project.activeDocId}
              onAccept={(proposal) => dispatch({ type: "acceptDeliverable", projectId, proposal })}
              onApply={(docId, expectedBody, body) => dispatch({ type: "applyProposal", projectId, docId, expectedBody, body })}
              run={project.assistant.run}
              onRun={(run) => dispatch({ type: "saveGuidedRun", projectId, run })}
              messages={project.assistant.messages}
              draft={project.assistant.draft}
              onDraft={(value) => dispatch({ type: "setAssistantDraft", projectId, draft: value })}
              onMessages={(messages) => dispatch({ type: "setAssistantMessages", projectId, messages })}
              onSource={(sourceId, query, occurrence) => {
                if (currentIdRef.current !== projectId || !project.sources.some((s) => s.id === sourceId)) return;
                seqRef.current += 1;
                setCite({ projectId, sourceId, query, occurrence, seq: seqRef.current });
                dispatch({ type: "openSource", projectId, sourceId });
              }}
            />
          </div>
        ))}
    </div>
  );
}
