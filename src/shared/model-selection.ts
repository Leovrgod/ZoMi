import type { PiModelInfo } from "./domain";

/**
 * Resolve the human-facing /model argument against the live Pi catalog.
 * Qualified provider/model-id references are preferred because model ids and
 * names can legitimately repeat across providers.
 */
export function findPiModel(models: readonly PiModelInfo[], reference: string): PiModelInfo | undefined {
  const value = reference.trim();
  if (!value) return undefined;
  const normalized = value.toLocaleLowerCase();
  const qualifiedMatches = models.filter((model) => `${model.provider}/${model.id}`.toLocaleLowerCase() === normalized);
  if (qualifiedMatches.length === 1) return qualifiedMatches[0];
  if (qualifiedMatches.length > 1) return undefined;

  const idMatches = models.filter((model) => model.id === value);
  if (idMatches.length === 1) return idMatches[0];
  if (idMatches.length > 1) return undefined;

  const nameMatches = models.filter((model) => model.name.trim().toLocaleLowerCase() === normalized);
  return nameMatches.length === 1 ? nameMatches[0] : undefined;
}
