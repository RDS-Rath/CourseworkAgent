import { invoke, isTauri } from "@tauri-apps/api/core";
import type { ChatMessage } from "./context";

const FALLBACK = "Local AI chat failed. (code: unknown)";
const SAFE_MESSAGE = /\(code: [a-z-]+\)$/;

function safeMessage(err: unknown): string {
  return typeof err === "string" && SAFE_MESSAGE.test(err) ? err : FALLBACK;
}

export type Provider = "magnitude" | "ollama" | "openai" | "anthropic";

export interface LocalModel {
  name: string;
  label: string;
}

export async function listLocalModels(provider: Provider): Promise<LocalModel[]> {
  try {
    return await invoke<LocalModel[]>(provider === "openai" || provider === "anthropic" ? "hosted_models" : "list_local_models", { provider });
  } catch (err) {
    throw new Error(safeMessage(err));
  }
}

export async function localChat(
  provider: Provider,
  model: string,
  system: string,
  messages: ChatMessage[],
): Promise<string> {
  try {
    return await invoke<string>(provider === "openai" || provider === "anthropic" ? "hosted_chat" : "local_chat", { provider, model, system, messages });
  } catch (err) {
    throw new Error(safeMessage(err));
  }
}

export function errorCode(err: unknown): string {
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const match = message.match(/\(code: ([a-z-]+)\)$/);
  return match ? match[1] : "unknown";
}

export function isDesktop(): boolean {
  return isTauri();
}
