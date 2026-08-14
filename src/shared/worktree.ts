import { isPathInside } from "./permissions";

export function worktreeSegments(projectId: string, threadId: string): [string, string, string] {
  return ["worktrees", projectId, threadId];
}

export function plannedWorktreePath(userDataDir: string, projectId: string, threadId: string, joinPath: (...parts: string[]) => string = defaultJoin): string {
  return joinPath(userDataDir, ...worktreeSegments(projectId, threadId));
}

export function isManagedWorktreePath(userDataDir: string, projectId: string, threadId: string, candidate: string, joinPath: (...parts: string[]) => string = defaultJoin): boolean {
  const parent = joinPath(userDataDir, "worktrees", projectId);
  const expected = joinPath(parent, threadId);
  return normalizeComparable(expected) === normalizeComparable(candidate) || isPathInside(parent, candidate);
}

export function worktreeBranchName(threadId: string): string {
  return "zomi/" + threadId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12);
}

function defaultJoin(...parts: string[]): string {
  return parts.join("/").replaceAll("\\", "/").replace(/\/+/g, "/");
}

function normalizeComparable(value: string): string {
  return value.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();
}
