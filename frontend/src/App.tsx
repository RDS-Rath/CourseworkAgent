import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useAutoReconnect } from "./assistant/useAutoReconnect";
import TopBar from "./components/TopBar";
import AppearanceDialog from "./components/AppearanceDialog";
import HomeScreen from "./components/HomeScreen";
import { FolderBrowser } from "./FolderBrowser";
import CreateProjectForm from "./components/CreateProjectForm";
import ProjectScreen from "./components/ProjectScreen";
import ProjectSettingsDialog from "./components/ProjectSettingsDialog";
import RemoveSourceDialog from "./components/RemoveSourceDialog";
import IntakeNotice from "./components/IntakeNotice";
import TrashDialog from "./components/TrashDialog";
import { CloseDialog, LoadScreen, SaveAlert } from "./components/StoragePanels";
import { applyAppearance, useSystemDark } from "./appearance";
import { SOURCE_ACCEPT, type SourceFile } from "./sources/intake";
import { useSourceIntake } from "./sources/useSourceIntake";
import { hasCentrePane, SIDEBAR_DEFAULT_WIDTH } from "./state";
import { useWorkspace } from "./useWorkspace";
import type { ProjectDraft } from "./types";

type DialogState =
  | { name: "settings"; projectId: number; trash: boolean }
  | { name: "trash" }
  | { name: "removeSource"; projectId: number; sourceId: number }
  | null;

export default function App() {
  const workspace = useWorkspace();
  const { state, dispatch } = workspace;
  const stateRef = useRef(state);
  stateRef.current = state;
  const intake = useSourceIntake(stateRef, dispatch);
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
  const createProject = (draft: ProjectDraft, files: SourceFile[]) =>
    dispatch({ type: "createProject", draft, files, now: new Date() });

  const activeProject =
    view.name === "project" ? projects.find((p) => p.id === view.id) : undefined;
  const settingsProject =
    dialog?.name === "settings" ? projects.find((p) => p.id === dialog.projectId) : undefined;
  const removeSourceProject =
    dialog?.name === "removeSource" ? projects.find((p) => p.id === dialog.projectId) : undefined;
  const removeSource =
    dialog?.name === "removeSource"
      ? removeSourceProject?.sources.find((source) => source.id === dialog.sourceId)
      : undefined;
  const reconnect = useAutoReconnect(activeProject);
  const onHome = view.name !== "create" && !activeProject;
  const docOpen = activeProject !== undefined && hasCentrePane(activeProject);

  if (workspace.phase === "loading" || workspace.phase === "failed") {
    return <LoadScreen workspace={workspace} />;
  }

  return (
    <div className="app">
      <input
        ref={intake.inputRef}
        type="file"
        multiple
        accept={SOURCE_ACCEPT}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={intake.onFiles}
      />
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
        onAddSources={activeProject ? () => intake.pick(activeProject.id) : undefined}
        trashCount={state.trash.length}
        onTrash={openTrash}
      />
      <SaveAlert workspace={workspace} />
      {intake.notice && <IntakeNotice notice={intake.notice} onDismiss={intake.dismiss} />}
      {reconnect.notice && (
        <div className={reconnect.notice.failed ? "intake-notice is-error" : "intake-notice"} role="status">
          <div className="intake-text"><p>{reconnect.notice.text}</p></div>
          <button type="button" className="btn btn-secondary btn-small" onClick={reconnect.dismiss}>
            Dismiss
          </button>
        </div>
      )}
      {activeProject?.folderKey && <FolderBrowser key={activeProject.id} folderKey={activeProject.folderKey} onFiles={files=>intake.importFiles(activeProject.id,files)} />}
      <main onDragOver={e=>{if(activeProject)e.preventDefault();}} onDrop={e=>{if(activeProject){e.preventDefault();intake.importFiles(activeProject.id,Array.from(e.dataTransfer.files));}}} className={activeProject ? "content content-fixed" : "content"}>
        {view.name === "create" ? (
          <CreateProjectForm state={state} onCreate={createProject} onCancel={goHome} />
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
            onAddSources={intake.pick}
            onRemoveSource={(projectId, sourceId) => setDialog({ name: "removeSource", projectId, sourceId })}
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
      {dialog?.name === "removeSource" && removeSourceProject && removeSource && (
        <RemoveSourceDialog
          project={removeSourceProject}
          source={removeSource}
          dispatch={dispatch}
          onClose={closeDialog}
        />
      )}
      {dialog?.name === "settings" && settingsProject && (
        <ProjectSettingsDialog
          key={settingsProject.id}
          project={settingsProject}
          startAtTrash={dialog.trash}
          onSave={(draft) => dispatch({ type: "updateProject", projectId: settingsProject.id, draft })}
          onTrash={() => {
            dispatch({ type: "trashProject", projectId: settingsProject.id, now: new Date() });
            if (isTauri()) void invoke("stop_project_tunnel", { project: settingsProject.id }).catch(() => {});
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
