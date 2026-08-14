export interface SlashCommand { name: string; description: string; requiresArgument?: boolean }

export const SLASH_COMMANDS: SlashCommand[] = [
  { name: "/plan", description: "Plan a change without mutating the workspace" },
  { name: "/goal", description: "Start or inspect a persistent Goal", requiresArgument: true },
  { name: "/compact", description: "Compact the current Pi session" },
  { name: "/model", description: "Switch the active model", requiresArgument: true },
  { name: "/new", description: "Create a new Thread" },
  { name: "/fork", description: "Fork this Thread into a new conversation" },
  { name: "/review", description: "Open the Review panel" },
  { name: "/worktree", description: "Create a Thread on an isolated Git worktree" },
  { name: "/settings", description: "Open Settings" },
];

export interface ParsedSlashCommand { command: SlashCommand; argument: string }

export function parseSlashCommand(text: string): ParsedSlashCommand | null {
  const match = text.trim().match(/^(\/[a-z-]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  const command = SLASH_COMMANDS.find((item) => item.name === match[1].toLowerCase());
  return command ? { command, argument: match[2]?.trim() ?? "" } : null;
}
