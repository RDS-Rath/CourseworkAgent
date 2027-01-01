import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { sharedSources } from "./sharedSources";
import type { Project } from "../types";

interface TunnelStatus { state: "idle" | "starting" | "ready" | "failed"; project: number | null }

/** Reconnects an opted-in project's tunnel when it is opened and reports what happened. */
export function useAutoReconnect(project: Project | undefined) {
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);

  useEffect(() => {
    setNotice(null);
    if (!project || !isTauri()) return;
    const sources = sharedSources(project.sources);
    if (!sources.length) return;
    const { id, title, createdAt } = project;
    const name = `“${title}”`;
    let active = true;
    let timer: number | undefined;
    const show = (text: string, failed = false) => { if (active) setNotice({ text, failed }); };

    async function watch(attempt: number) {
      try {
        const status = await invoke<TunnelStatus>("tunnel_status");
        if (!active) return;
        if (status.project !== id) setNotice(null);
        else if (status.state === "ready") show(`${name} is connected to ChatGPT and sharing its readable sources.`);
        else if (status.state === "failed") show(`Automatic reconnect failed for ${name}. Check the tunnel key in Settings, Web connections.`, true);
        else if (attempt < 10) timer = window.setTimeout(() => void watch(attempt + 1), 3000);
        else show(`${name} is still waiting for OpenAI. Check Settings, Web connections.`, true);
      } catch {
        show("Could not check the tunnel status.", true);
      }
    }

    async function reconnect() {
      try {
        const result = await invoke<"off" | "busy" | "started">("reconnect_tunnel", {
          project: id, created: createdAt.toISOString(), sources,
        });
        if (!active) return;
        if (result === "busy") show(`${name} was not reconnected because another project is still connected.`, true);
        if (result === "started") {
          show(`Reconnecting ${name} to ChatGPT with its readable sources…`);
          void watch(0);
        }
      } catch (error) {
        show(`Automatic reconnect failed for ${name}. ${typeof error === "string" ? error : ""}`, true);
      }
    }

    void reconnect();
    return () => { active = false; window.clearTimeout(timer); };
    // Only opening a project reconnects it. Editing it does not.
  }, [project?.id]);

  return { notice, dismiss: () => setNotice(null) };
}
