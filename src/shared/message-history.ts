import type { AgentMessage } from "./domain";

function upsertMessage(messages: AgentMessage[], next: AgentMessage): AgentMessage[] {
  const index = messages.findIndex((message) => message.id === next.id);
  if (index < 0) return [...messages, next];
  const copy = [...messages];
  copy[index] = { ...copy[index], ...next };
  return copy;
}

/**
 * History is loaded asynchronously while live Pi events can already be
 * arriving. Merge the persisted snapshot with those live messages instead of
 * letting a late history response erase a streamed tool card or delta.
 */
export function mergeMessageHistory(history: AgentMessage[], live: AgentMessage[]): AgentMessage[] {
  return live.reduce((merged, message) => upsertMessage(merged, message), [...history]);
}
