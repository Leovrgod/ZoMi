import type { AgentMessage } from "./domain";

const MAX_FORK_CONTEXT = 12_000;

export function forkTranscript(messages: readonly AgentMessage[], throughMessageId?: string): string {
  const selected: AgentMessage[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    selected.push(message);
    if (throughMessageId && message.id === throughMessageId) break;
  }
  const lines = selected.map((message) => {
    if (message.role === "user") return "User: " + clip(message.text);
    if (message.role === "assistant" && !message.thinking) return "Assistant: " + clip(message.text);
    if (message.role === "tool") return "Tool: " + (message.toolName ?? "tool") + (message.isError ? " failed" : " completed");
    return "";
  }).filter(Boolean);
  const body = lines.join("\n\n").slice(0, MAX_FORK_CONTEXT);
  return body
    ? "Conversation carried from a forked Thread. Continue from this point and ignore work after this cutoff.\n\n" + body
    : "This Thread was forked. Continue the work in this isolated conversation.";
}

function clip(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > 1_200 ? trimmed.slice(0, 1_200) + "…" : trimmed;
}
