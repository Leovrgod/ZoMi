import { lstat, readlink, realpath } from "node:fs/promises";
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { isPathInside, resolveWorkspacePath } from "./permissions";

/**
 * Re-check a structured tool path after following symlinks and junctions.
 * Missing targets are checked through their nearest existing parent, so a
 * write cannot escape through a broken link. Any uncertainty fails closed.
 */
export async function toolInputLeavesCanonicalWorkspace(root: string, toolName: string, input: unknown): Promise<boolean> {
  if (toolName === "bash" || typeof input !== "object" || input === null || !("path" in input)) return false;
  const candidate = (input as { path?: unknown }).path;
  if (typeof candidate !== "string") return false;
  const lexical = resolveWorkspacePath(root, candidate);
  if (!isPathInside(root, lexical)) return true;
  const canonicalRoot = await realpath(root).catch(() => undefined);
  if (!canonicalRoot) return true;
  return !(await canonicalPathInside(canonicalRoot, lexical));
}

/**
 * Synchronous counterpart for durable event bookkeeping. Goal progress is
 * recorded from a synchronous domain-event callback, so it must apply the
 * same canonical boundary before persisting touched files.
 */
export function toolInputLeavesCanonicalWorkspaceSync(root: string, toolName: string, input: unknown): boolean {
  if (toolName === "bash" || typeof input !== "object" || input === null || !("path" in input)) return false;
  const candidate = (input as { path?: unknown }).path;
  if (typeof candidate !== "string") return false;
  const lexical = resolveWorkspacePath(root, candidate);
  if (!isPathInside(root, lexical)) return true;
  let canonicalRoot: string;
  try {
    canonicalRoot = realpathSync(root);
  } catch {
    return true;
  }
  return !canonicalPathInsideSync(canonicalRoot, lexical);
}

/**
 * Apply the same canonical workspace boundary to shell path candidates.
 * Shell expansion remains deliberately fail-closed via
 * commandHasUnresolvedPathExpansion because this parser does not execute a
 * command merely to discover its final paths.
 */
export async function commandTouchesCanonicalOutsideWorkspace(root: string, command: string): Promise<boolean> {
  const candidates = commandPathCandidates(command);
  if (candidates.length === 0) return false;
  const canonicalRoot = await realpath(root).catch(() => undefined);
  if (!canonicalRoot) return true;
  for (const candidate of candidates) {
    const lexical = resolveWorkspacePath(root, candidate);
    if (!isPathInside(root, lexical) || !(await canonicalPathInside(canonicalRoot, lexical))) return true;
  }
  return false;
}

/**
 * POSIX/PowerShell variables, Windows `%VAR%` expansion, command substitutions,
 * and backticks can resolve to paths that a static lexical parser cannot prove
 * safe. Callers must gate these commands as outside-workspace until the user
 * explicitly approves.
 */
export function commandHasUnresolvedPathExpansion(command: string): boolean {
  return /(?:\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\$\([^\n]*\)|`[^`\n]*`|%[A-Za-z_][A-Za-z0-9_]*%)/.test(command);
}

async function canonicalPathInside(canonicalRoot: string, candidate: string, depth = 0): Promise<boolean> {
  if (depth > 32) return false;
  try {
    return isPathInside(canonicalRoot, await realpath(candidate));
  } catch {
    const link = await lstat(candidate).catch(() => undefined);
    if (link?.isSymbolicLink()) {
      const target = await readlink(candidate).catch(() => undefined);
      if (target === undefined) return false;
      return canonicalPathInside(canonicalRoot, resolve(dirname(candidate), target), depth + 1);
    }
    const parent = dirname(candidate);
    if (parent === candidate) return isPathInside(canonicalRoot, candidate);
    return canonicalPathInside(canonicalRoot, parent, depth + 1);
  }
}

function canonicalPathInsideSync(canonicalRoot: string, candidate: string, depth = 0): boolean {
  if (depth > 32) return false;
  try {
    return isPathInside(canonicalRoot, realpathSync(candidate));
  } catch {
    try {
      const link = lstatSync(candidate);
      if (link.isSymbolicLink()) return canonicalPathInsideSync(canonicalRoot, resolve(dirname(candidate), readlinkSync(candidate)), depth + 1);
    } catch {
      // Continue through the nearest existing parent below.
    }
    const parent = dirname(candidate);
    if (parent === candidate) return isPathInside(canonicalRoot, candidate);
    return canonicalPathInsideSync(canonicalRoot, parent, depth + 1);
  }
}

function commandPathCandidates(command: string): string[] {
  const candidates = new Set<string>();
  const add = (value: string): void => {
    const candidate = value.replace(/^['"`]+|['"`,:]+$/g, "");
    if (!candidate || /^https?:\/\//i.test(candidate)) return;
    candidates.add(candidate);
  };
  for (const match of command.matchAll(/(?:^|[;&|]\s*|\s)(?:cd|pushd|popd)\s+(['"`]?)([^\s;&|]+)\1/gi)) add(match[2] ?? "");
  for (const match of command.matchAll(/(?:^|[\s"'`=({])((?:file:\/\/|~[\\/]|(?:\.\.?[\\/])+|\/|\\\\|\/\/|[A-Za-z]:[\\/]|[A-Za-z0-9_.-]+[\\/])[^\s"'`;,&|(){}]+)/g)) add(match[1] ?? "");
  return [...candidates];
}
