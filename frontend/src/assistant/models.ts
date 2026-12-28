/** Keeps the user's saved model while the provider still offers it. */
export function pickModel(saved: string | null, models: { name: string }[]): string {
  if (saved && models.some((model) => model.name === saved)) return saved;
  return models[0]?.name ?? "";
}
