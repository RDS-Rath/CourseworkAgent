import { useCallback, useLayoutEffect, useState } from "react";
import TopBar from "./components/TopBar";
import AppearanceDialog from "./components/AppearanceDialog";
import HomeScreen from "./components/HomeScreen";
import CreateProjectForm from "./components/CreateProjectForm";
import ProjectScreen from "./components/ProjectScreen";
import ProjectSettingsDialog from "./components/ProjectSettingsDialog";
import TrashDialog from "./components/TrashDialog";
import { CloseDialog, LoadScreen, SaveAlert } from "./components/StoragePanels";
import { applyAppearance, useSystemDark } from "./appearance";
import { SIDEBAR_DEFAULT_WIDTH } from "./state";
import { useWorkspace } from "./useWorkspace";
import type { ProjectDraft } from "./types";

type DialogState = { name: "settings"; projectId: number; trash: boolean } | { name: "trash" } | null;

export default function App() {
  const workspace = useWorkspace();
  const { state, dispatch } = workspace;
  const { projects, view, sidebarOpen, chatOpen, appearance } = state;
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const systemDark = useSystemDark();

  useLayoutEffect(() => applyAppearance(appearance, systemDark), [appearance, systemDark]);

  const openAppearance = useCallback(() => setAppearanceOpen(true), []);
  const closeAppearance = useCallback(() => setAppearanceOpen(false), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const openSettings = useCallback(
    (projectId: number, trash = false) => setDialog({ name: "settings", projectId, trash }),
    [],
  );
  const openTrash = useCallback(() => setDialog({ name: "trash" }), []);

  const goHome = useCallback(() => dispatch({ type: "goHome" }), []);
  const startCreate = useCallback(() => dispatch({ type: "startCreate" }), []);
  const createProject = (draft: ProjectDraft) =>
    dispatch({ type: "createProject", draft, now: new Date() });

  const activeProject =
    view.name === "project" ? projects.find((p) => p.id === view.id) : undefined;
  const settingsProject =
    dialog?.name === "settings" ? projects.find((p) => p.id === dialog.projectId) : undefined;
  const onHome = view.name !== "create" && !activeProject;
  const docOpen = activeProject !== undefined && activeProject.activeDocId !== null;

  if (workspace.phase === "loading" || workspace.phase === "failed") {
    return <LoadScreen workspace={workspace} />;
  }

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
        onProjectSettings={activeProject ? () => openSettings(activeProject.id) : undefined}
        trashCount={state.trash.length}
        onTrash={openTrash}
      />
      <SaveAlert workspace={workspace} />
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
            saveLabel={workspace.label}
            onProjectSettings={openSettings}
          />
        ) : (
          <HomeScreen
            projects={projects}
            saveLabel={workspace.label}
            storagePath={workspace.path}
            onNewProject={startCreate}
            onOpenProject={(projectId) => dispatch({ type: "openProject", projectId })}
            onProjectSettings={openSettings}
          />
        )}
      </main>
      {dialog?.name === "settings" && settingsProject && (
        <ProjectSettingsDialog
          key={settingsProject.id}
          project={settingsProject}
          startAtTrash={dialog.trash}
          onSave={(draft) => dispatch({ type: "updateProject", projectId: settingsProject.id, draft })}
          onTrash={() => {
            dispatch({ type: "trashProject", projectId: settingsProject.id, now: new Date() });
            closeDialog();
          }}
          onClose={closeDialog}
        />
      )}
      {dialog?.name === "trash" && (
        <TrashDialog trash={state.trash} projects={projects} dispatch={dispatch} onClose={closeDialog} />
      )}
      {appearanceOpen && (
        <AppearanceDialog
          appearance={appearance}
          panesAtDefault={state.sidebarWidth === SIDEBAR_DEFAULT_WIDTH && state.chatWidth === null}
          dispatch={dispatch}
          onClose={closeAppearance}
        />
      )}
      <CloseDialog workspace={workspace} />
    </div>
  );
}
