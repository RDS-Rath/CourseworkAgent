import { useCallback, useLayoutEffect, useReducer, useState } from "react";
import TopBar from "./components/TopBar";
import AppearanceDialog from "./components/AppearanceDialog";
import HomeScreen from "./components/HomeScreen";
import CreateProjectForm from "./components/CreateProjectForm";
import ProjectScreen from "./components/ProjectScreen";
import { applyAppearance, useSystemDark } from "./appearance";
import { SIDEBAR_DEFAULT_WIDTH, initialState, reducer } from "./state";
import type { ProjectDraft } from "./types";

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const { projects, view, sidebarOpen, chatOpen, appearance } = state;
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const systemDark = useSystemDark();

  useLayoutEffect(() => applyAppearance(appearance, systemDark), [appearance, systemDark]);

  const openAppearance = useCallback(() => setAppearanceOpen(true), []);
  const closeAppearance = useCallback(() => setAppearanceOpen(false), []);

  const goHome = useCallback(() => dispatch({ type: "goHome" }), []);
  const startCreate = useCallback(() => dispatch({ type: "startCreate" }), []);
  const createProject = (draft: ProjectDraft) =>
    dispatch({ type: "createProject", draft, now: new Date() });

  const activeProject =
    view.name === "project" ? projects.find((p) => p.id === view.id) : undefined;
  const onHome = view.name !== "create" && !activeProject;
  const docOpen = activeProject !== undefined && activeProject.activeDocId !== null;

  return (
    <div className="app">
      <TopBar
        onHome={goHome}
        project={activeProject}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => dispatch({ type: "toggleSidebar" })}
        chatOpen={chatOpen}
        onToggleChat={docOpen ? () => dispatch({ type: "toggleChat" }) : undefined}
        onNewProject={onHome ? startCreate : undefined}
        onAppearance={openAppearance}
      />
      <main className={activeProject ? "content content-fixed" : "content"}>
        {view.name === "create" ? (
          <CreateProjectForm onCreate={createProject} onCancel={goHome} />
        ) : activeProject ? (
          <ProjectScreen
            projects={projects}
            project={activeProject}
            sidebarOpen={sidebarOpen}
            chatOpen={chatOpen}
            sidebarWidth={state.sidebarWidth}
            chatWidth={state.chatWidth}
            dispatch={dispatch}
          />
        ) : (
          <HomeScreen
            projects={projects}
            onNewProject={startCreate}
            onOpenProject={(projectId) => dispatch({ type: "openProject", projectId })}
          />
        )}
      </main>
      {appearanceOpen && (
        <AppearanceDialog
          appearance={appearance}
          panesAtDefault={state.sidebarWidth === SIDEBAR_DEFAULT_WIDTH && state.chatWidth === null}
          dispatch={dispatch}
          onClose={closeAppearance}
        />
      )}
    </div>
  );
}
