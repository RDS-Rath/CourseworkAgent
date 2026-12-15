import type { Dispatch } from "react";
import Sidebar from "./Sidebar";
import ChatPane from "./ChatPane";
import type { Action } from "../state";
import type { Project } from "../types";

interface ProjectScreenProps {
  projects: Project[];
  project: Project;
  sidebarOpen: boolean;
  dispatch: Dispatch<Action>;
}

export default function ProjectScreen({ projects, project, sidebarOpen, dispatch }: ProjectScreenProps) {
  const chat = project.chats.find((c) => c.id === project.activeChatId) ?? project.chats[0];

  return (
    <div className="workspace">
      {sidebarOpen && <Sidebar projects={projects} activeProjectId={project.id} dispatch={dispatch} />}
      <ChatPane projectId={project.id} chat={chat} dispatch={dispatch} />
    </div>
  );
}
