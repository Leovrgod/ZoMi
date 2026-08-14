import hljs from "highlight.js";
import type { AgentImage, PiModelInfo, PiSessionUsage } from "../../shared/domain";

export function imageDataUrl(image: AgentImage): string {
  return "data:" + image.mimeType + ";base64," + image.data;
}

export function formatModel(model: PiModelInfo): string {
  return model.provider + " / " + model.name;
}

export function formatModelOption(model: PiModelInfo): string {
  return formatModel(model) + " · " + (model.input.includes("image") ? "image" : "text") + (model.authConfigured ? "" : " · auth needed");
}

export function compactCount(value: number): string {
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return (value / 1_000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, "") + "k";
  return (value / 1_000_000).toFixed(value < 10_000_000 ? 1 : 0).replace(/\.0$/, "") + "m";
}

export function usageLabel(usage: PiSessionUsage): string {
  const context = usage.contextUsage?.percent;
  return (context === null || context === undefined ? "Context —" : "Context " + Math.round(context) + "%") + " · " + compactCount(usage.tokens.total) + " tok";
}

export function usageTitle(usage: PiSessionUsage): string {
  const context = usage.contextUsage;
  const contextText = context
    ? (context.tokens === null ? "Context estimate unavailable" : compactCount(context.tokens) + " / " + compactCount(context.contextWindow) + " context tokens")
    : "Context estimate unavailable";
  return contextText + " · " + compactCount(usage.tokens.total) + " total tokens · " + usage.userMessages + " user · " + usage.assistantMessages + " assistant · " + usage.toolCalls + " tool calls";
}

export function modelOptionValue(provider: string, modelId: string): string {
  return JSON.stringify([provider, modelId]);
}

export function parseModelOptionValue(value: string): { provider: string; modelId: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== "string" || typeof parsed[1] !== "string") return undefined;
    return { provider: parsed[0], modelId: parsed[1] };
  } catch {
    return undefined;
  }
}

export const shortcutModifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl";

export function highlightSource(source: string, language?: string): string {
  if (!source) return "";
  if (language === "text") return escapeHtml(source);
  return language && hljs.getLanguage(language)
    ? hljs.highlight(source, { language }).value
    : hljs.highlightAuto(source).value;
}

function escapeHtml(source: string): string {
  return source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
