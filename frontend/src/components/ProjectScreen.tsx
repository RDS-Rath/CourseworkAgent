import { useLayoutEffect, useRef, useState } from "react";
import type { Dispatch } from "react";
import Sidebar from "./Sidebar";
import ChatPane from "./ChatPane";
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

  const chat = project.chats.find((c) => c.id === project.activeChatId) ?? project.chats[0];
  const doc = project.docs.find((d) => d.id === project.activeDocId);
  const source = project.sources.find((item) => item.id === project.activeSourceId);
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
          key={source.id}
          filename={source.filename}
          content={source.content}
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
      {(!hasCentre || chatOpen) && (
        <ChatPane
          projectId={project.id}
          chat={chat}
          dockWidth={hasCentre ? dockWidth : undefined}
          dispatch={dispatch}
          saveLabel={saveLabel}
        />
      )}
    </div>
  );
}
