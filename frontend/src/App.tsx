import { useRef, useState } from "react";
import TopBar from "./components/TopBar";
import HomeScreen from "./components/HomeScreen";
import CreateProjectForm from "./components/CreateProjectForm";
import ProjectScreen from "./components/ProjectScreen";
import type { Project, ProjectDraft, View } from "./types";

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [view, setView] = useState<View>({ name: "home" });
  const nextId = useRef(1);

  const goHome = () => setView({ name: "home" });
  const startCreate = () => setView({ name: "create" });
  const openProject = (id: number) => setView({ name: "project", id });

  const createProject = (draft: ProjectDraft) => {
    const project: Project = { id: nextId.current++, ...draft, createdAt: new Date() };
    setProjects((current) => [project, ...current]);
    openProject(project.id);
  };

  const activeProject =
    view.name === "project" ? projects.find((p) => p.id === view.id) : undefined;

  return (
    <div className="app">
      <TopBar onHome={goHome} onNewProject={startCreate} showNewProject={view.name !== "create"} />
      <main className="content">
        {view.name === "create" ? (
          <CreateProjectForm onCreate={createProject} onCancel={goHome} />
        ) : activeProject ? (
          <ProjectScreen project={activeProject} onBack={goHome} />
        ) : (
          <HomeScreen projects={projects} onNewProject={startCreate} onOpenProject={openProject} />
        )}
      </main>
    </div>
  );
}
