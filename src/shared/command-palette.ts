export type CommandPaletteKind = "command" | "thread";

export interface CommandPaletteItem {
  id: string;
  kind: CommandPaletteKind;
  title: string;
  hint?: string;
  keywords: string;
}

export function filterPaletteItems(items: CommandPaletteItem[], query: string): CommandPaletteItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => {
    return item.title.toLowerCase().includes(needle)
      || (item.hint ?? "").toLowerCase().includes(needle)
      || item.keywords.toLowerCase().includes(needle);
  });
}

export function defaultCommandItems(hasProject: boolean, hasThread: boolean): CommandPaletteItem[] {
  return [
    { id: "new-thread", kind: "command" as const, title: "New Thread", hint: "⌘N", keywords: "new thread conversation task" },
    { id: "new-worktree", kind: "command" as const, title: "New Worktree Thread", hint: "Isolated checkout", keywords: "worktree git parallel branch" },
    { id: "open-project", kind: "command" as const, title: "Open Project", keywords: "open folder workspace project" },
    { id: "settings", kind: "command" as const, title: "Settings", hint: "⌘,", keywords: "settings preferences providers models" },
    { id: "review", kind: "command" as const, title: "Open Review", keywords: "diff review git changes" },
    { id: "files", kind: "command" as const, title: "Open Files", keywords: "files tree workspace" },
    { id: "terminal", kind: "command" as const, title: "Open Terminal", keywords: "terminal shell" },
    { id: "goal", kind: "command" as const, title: "Open Goal", keywords: "goal ledger" },
    { id: "focus-composer", kind: "command" as const, title: "Focus Composer", keywords: "composer input message" },
    { id: "fork-thread", kind: "command" as const, title: "Fork Thread", keywords: "fork branch conversation" },
  ].filter((item) => {
    if (!hasProject && (item.id === "new-thread" || item.id === "new-worktree" || item.id === "review" || item.id === "files" || item.id === "terminal")) return false;
    if (!hasThread && (item.id === "fork-thread" || item.id === "focus-composer" || item.id === "goal")) return false;
    return true;
  });
}
