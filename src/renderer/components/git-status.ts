import type { GitStatus } from "../../shared/git";

export function gitStatusLabel(file: GitStatus["files"][number]): string {
  if (file.index === "?" && file.worktree === "?") return "untracked";
  const labels: string[] = [];
  if (file.index !== " ") labels.push("staged " + gitStatusCodeLabel(file.index));
  if (file.worktree !== " ") labels.push("unstaged " + gitStatusCodeLabel(file.worktree));
  return labels.join(" · ") || "unchanged";
}

function gitStatusCodeLabel(code: string): string {
  return ({ A: "added", C: "copied", D: "deleted", M: "modified", R: "renamed", T: "type changed", U: "conflict", "?": "untracked", "!": "ignored" } as Record<string, string>)[code] ?? "changed";
}
