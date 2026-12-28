/** Magnitude stays the default until the user chooses another provider. */
export function pickProvider(saved: string | null): "magnitude" | "ollama" | "openai" | "anthropic" {
  return saved === "ollama" || saved === "openai" || saved === "anthropic" ? saved : "magnitude";
}

/** Keeps the user's saved model while the provider still offers it. */
export function pickModel(saved: string | null, models: { name: string }[]): string {
  if (saved && models.some((model) => model.name === saved)) return saved;
  return models[0]?.name ?? "";
}
