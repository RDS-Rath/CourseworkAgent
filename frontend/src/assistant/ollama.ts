import { invoke, isTauri } from "@tauri-apps/api/core";
import type { ChatMessage } from "./context";

const FALLBACK = "The model request failed. Check the connection in Settings. (code: unknown)";
const SAFE_MESSAGE = /\(code: [a-z-]+\)$/;

function safeMessage(err: unknown): string {
  const providerErrors: Record<string, string> = {
    "Provider returned HTTP 401": "The provider rejected the API key. Update it in Settings. (code: api-auth)",
    "Provider returned HTTP 403": "This account cannot access that model. (code: api-forbidden)",
    "Provider returned HTTP 429": "The provider reports a usage or rate limit. (code: api-limit)",
    "Enter an API key in Settings.": "Enter an API key in Settings. (code: api-key-missing)",
    "The saved key cannot be read here. Forget it and enter it again.": "The saved key cannot be read here. Forget it and enter it again. (code: api-key-unreadable)",
    "Could not save the key on this computer.": "Could not save the key on this computer. (code: api-key-unsaved)",
    "Provider returned no supported models": "This key has no supported chat models. (code: api-no-models)",
    "Provider connection failed": "The provider connection failed or timed out. (code: api-connection)",
    "Provider returned no text": "The provider returned no text. (code: api-empty)"
  };
  if (typeof err === "string" && providerErrors[err]) return providerErrors[err];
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

/** Checks a key with the provider and keeps it only if it works. */
export async function connectProvider(provider: Provider, key: string, remember: boolean): Promise<LocalModel[]> {
  try {
    return await invoke<LocalModel[]>("connect_provider", { provider, key, remember });
  } catch (err) {
    throw new Error(safeMessage(err));
  }
}

export async function localChat(
  provider: Provider,
  model: string,
  system: string,
  messages: ChatMessage[],
  requireComplete = false,
): Promise<string> {
  try {
    return await invoke<string>(provider === "openai" || provider === "anthropic" ? "hosted_chat" : "local_chat", { provider, model, system, messages, requireComplete });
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
