import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { PermissionProfile } from "./domain";

export type ToolRisk = "read" | "write" | "shell-safe" | "shell-dangerous" | "network" | "mcp";
export interface PolicyDecision { action: "allow" | "ask" | "deny"; reason: string; risk: ToolRisk }
export type PermissionKeyContext = "standard" | "outside-workspace";

const READ_TOOLS = new Set(["read", "grep", "find", "ls"]);
const WRITE_TOOLS = new Set(["edit", "write"]);

export function isPathInside(root: string, candidate: string): boolean {
  const windowsRoot = normalizeWindowsAbsolutePath(root);
  if (windowsRoot && process.platform !== "win32") {
    const windowsCandidate = normalizeWindowsAbsolutePath(resolveWorkspacePath(root, candidate));
    if (!windowsCandidate) return false;
    return isWindowsPathInside(windowsRoot, windowsCandidate);
  }
  if (isWindowsAbsolutePath(candidate) && !windowsRoot) return false;
  const resolvedRoot = resolve(root);
  const resolvedCandidate = resolveWorkspacePath(root, candidate);
  const rel = relative(resolvedRoot, resolvedCandidate);
  return rel === "" || (!rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel));
}

export function normalizeWorkspacePath(root: string, candidate: string): string {
  if (isWindowsAbsolutePath(candidate) && !isWindowsAbsolutePath(root)) throw new Error("Path is outside the active workspace");
  const resolved = resolveWorkspacePath(root, candidate);
  if (!isPathInside(root, resolved)) throw new Error("Path is outside the active workspace");
  return resolved;
}

/**
 * Match Pi's public path conventions at the ZoMi policy boundary without
 * importing Pi's private utility modules. `~`, `@`, and file URLs must not be
 * treated as harmless relative names before the workspace check runs.
 */
export function resolveWorkspacePath(root: string, candidate: string): string {
  let normalized = candidate.trim();
  if (normalized.startsWith("@")) normalized = normalized.slice(1);
  if (normalized === "~") normalized = homedir();
  else if (normalized.startsWith("~/") || normalized.startsWith("~\\")) normalized = join(homedir(), normalized.slice(2));

  const windowsRoot = normalizeWindowsAbsolutePath(root);
  if (windowsRoot && process.platform !== "win32") {
    const windowsCandidate = normalizeWindowsAbsolutePath(normalized);
    if (windowsCandidate) return windowsCandidate;
    if (!isRelativeWorkspacePath(normalized)) return normalized;
    return joinWindowsPath(windowsRoot, normalized);
  }

  if (normalized.startsWith("file://")) {
    try {
      normalized = fileURLToPath(normalized);
    } catch {
      if (isRemoteFileUrl(normalized)) return normalized;
      return resolve(root, normalized);
    }
  }
  return resolve(root, normalized);
}

/**
 * Identifies conventional credential/configuration paths before a tool or
 * file-context operation can expose their contents to a provider.
 */
export function isSensitivePath(candidate: string): boolean {
  const normalized = candidate.replaceAll("\\", "/").replace(/^\/+/, "").toLowerCase();
  const segments = normalized.split("/").filter(Boolean);
  const name = segments.at(-1) ?? "";
  if ([".ssh", ".aws", ".azure", ".gcloud", ".config/gcloud"].some((value) => normalized === value || normalized.startsWith(value + "/"))) return true;
  if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example")) return true;
  if (["id_rsa", "id_ed25519", "id_ecdsa", "known_hosts", ".npmrc"].includes(name)) return true;
  if (/^(?:credentials?|secrets?|tokens?)\.(?:json|ya?ml|toml|ini|conf|txt)$/.test(name)) return true;
  return /\.(?:pem|key|p12|pfx|jks|keystore)$/.test(name);
}

/**
 * Shell commands do not expose a structured `path` field. Keep the policy
 * conservative so common credential filenames cannot be read through `cat`,
 * redirection, scripting runtimes, or similar safe-classified commands.
 */
export function commandTouchesSensitivePath(command: string): boolean {
  const candidates = command
    .replace(/[;&|()<>]/g, " ")
    .split(/\s+/)
    .flatMap((token) => [token, token.split("=", 2)[1] ?? ""])
    .map((token) => token.replace(/^['"`]+|['"`,:]+$/g, ""))
    .filter(Boolean);
  if (candidates.some((candidate) => isSensitivePath(candidate))) return true;
  return /(?:^|[\\/"'\s=])(?:\.ssh|\.aws|\.azure|\.gcloud|\.config[\\/]gcloud)(?:[\\/]|$)|(?:^|[\\/"'\s=])(?:\.env(?:\.(?!example(?:$|[\\/"'\s]))[A-Za-z0-9_-]+)?|\.npmrc|id_(?:rsa|ed25519|ecdsa)|(?:credentials?|secrets?|tokens?)\.(?:json|ya?ml|toml|ini|conf|txt)|[A-Za-z0-9_.-]+\.(?:pem|key|p12|pfx|jks|keystore))(?:$|[\\/"'\s;&|,)])/i.test(command);
}

export function toolInputLeavesWorkspace(root: string, toolName: string, input: unknown): boolean {
  if (toolName === "bash") return false;
  if (typeof input !== "object" || input === null || !("path" in input)) return false;
  const candidate = (input as { path?: unknown }).path;
  return typeof candidate === "string" && !isPathInside(root, candidate);
}

export function commandTouchesOutsideWorkspace(root: string, command: string): boolean {
  const candidates = [
    ...(command.match(/(?:~[\\/]|(?:\.\.[\\/])+|(?:\.[\\/])|\/|[a-z]:[\\/])[^\s"';&|,)]*/gi) ?? []),
    ...(command.match(/(?:\\\\|\/\/)[^\s"';&|,)]*/g) ?? []),
  ];
  return candidates.some((candidate) => {
    if (candidate.startsWith("~")) return true;
    return !isPathInside(root, candidate.replaceAll("\\", "/"));
  });
}

function isWindowsAbsolutePath(value: string): boolean {
  // Keep host-independent absolute-path detection ahead of path.resolve:
  // POSIX hosts otherwise treat Windows UNC and Pi @-prefixed inputs as
  // ordinary relative strings.
  const trimmed = value.trim();
  const piPath = trimmed.replace(/^@(?=(?:[a-z]:[\\/]|\\\\|\/\/))/i, "");
  return /^[a-z]:[\\/]/i.test(piPath) || piPath.startsWith("\\\\") || piPath.startsWith("//") || isRemoteFileUrl(piPath);
}

function normalizeWindowsAbsolutePath(value: string): string | undefined {
  let normalized = value.trim();
  if (normalized.startsWith("@")) normalized = normalized.slice(1);

  if (/^file:\/\//i.test(normalized)) {
    try {
      const url = new URL(normalized);
      if (url.protocol !== "file:") return undefined;
      const pathname = decodeURIComponent(url.pathname);
      if (url.hostname && url.hostname.toLowerCase() !== "localhost") {
        normalized = `\\\\${url.hostname}${pathname.replaceAll("/", "\\")}`;
      } else if (/^\/[a-z]:[\\/]/i.test(pathname)) {
        normalized = pathname.slice(1);
      } else {
        return undefined;
      }
    } catch {
      return undefined;
    }
  }

  normalized = normalized.replaceAll("/", "\\");
  if (/^[a-z]:\\/i.test(normalized)) {
    const drive = normalized.slice(0, 2).toLowerCase();
    return `${drive}\\${normalizeWindowsSegments(normalized.slice(3))}`;
  }
  if (normalized.startsWith("\\\\")) {
    const parts = normalized.slice(2).split("\\").filter(Boolean);
    if (parts.length < 2) return undefined;
    const server = parts.shift()?.toLowerCase();
    const share = parts.shift()?.toLowerCase();
    if (!server || !share) return undefined;
    const suffix = normalizeWindowsSegments(parts.join("\\"));
    return `\\\\${server}\\${share}${suffix ? `\\${suffix}` : ""}`;
  }
  return undefined;
}

function normalizeWindowsSegments(value: string): string {
  const segments: string[] = [];
  for (const segment of value.split("\\")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
      continue;
    }
    segments.push(segment.toLowerCase());
  }
  return segments.join("\\");
}

function joinWindowsPath(root: string, candidate: string): string {
  const normalizedCandidate = candidate.trim().replace(/^@/, "").replaceAll("/", "\\");
  return normalizeWindowsAbsolutePath(`${root.replace(/\\$/, "")}\\${normalizedCandidate}`) ?? root;
}

function isWindowsPathInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root.endsWith("\\") ? root : `${root}\\`);
}

function isRelativeWorkspacePath(value: string): boolean {
  const normalized = value.trim().replace(/^@/, "");
  return !normalized.startsWith("\\") && !normalized.startsWith("/") && !/^file:\/\//i.test(normalized) && !/^[a-z]:/i.test(normalized);
}

function isRemoteFileUrl(value: string): boolean {
  const host = /^file:\/\/([^/\\]+)(?:[\\/]|$)/i.exec(value)?.[1];
  return Boolean(host && host.toLowerCase() !== "localhost");
}

export function isDangerousShell(command: string): boolean {
  const normalized = command.toLowerCase();
  return [
    /\b(?:rm|del|erase|rmdir|move|copy|cp|mv|ln|install|truncate|shred|unlink|rename)\s+/,
    /\bformat\s+/, /\bmkfs\b/, /\bdd\s+if=/,
    /\bgit\s+(?:add|rm|mv|apply|am|rebase|merge|cherry-pick|stash|reset|clean|restore|revert|checkout|switch|push|pull|fetch|clone|commit|config|init|submodule|worktree|branch|tag)\b/,
    /\b(?:npm|pnpm|yarn)\s+(?:publish|install|i|ci|add|remove|uninstall|update)\b/,
    /\b(?:pip|pip3|cargo)\s+(?:install|uninstall|add|remove)\b/,
    /\b(?:ssh|scp|sftp)\b/, /\b(?:curl|wget|Invoke-WebRequest|Start-BitsTransfer)\b/,
    /\b(?:chmod|chown)\s+/, /\b(?:mkdir|rmdir|touch|tee)\b/,
    /\b(?:sed|perl)\s+[^\n]*\s-[a-z]*i(?:\s|$)/,
    /\b(?:remove-item|set-content|out-file|clear-content)\b/,
    /\b(?:node|nodejs|python|python3|py|ruby|perl|php|deno|bun)(?:\.exe)?\s+(?!(?:-(?:h|help|v|version)|--(?:help|version))\b)\S+/,
    /\b(?:sh|bash|zsh|fish|dash)(?:\.exe)?\s+-c\b/,
    /\b(?:cmd)(?:\.exe)?\s+\/c\b/,
    /\b(?:powershell|pwsh)(?:\.exe)?\s+(?:-(?:command|c|encodedcommand|enc)|\/c)\b/,
    /\b(?:osascript)(?:\.exe)?\s+-e\b/,
    /\b(?:xargs)\b|\bfind\b[^\n]*(?:\s-exec(?:dir)?\b|\s-delete\b)/,
    /(?:^|[^=])>{1,2}(?![=])/,
    />\s*\/(?:etc|usr|bin|var|System)\//,
  ].some((pattern) => pattern.test(normalized));
}

export function classifyToolRisk(toolName: string, input: unknown): ToolRisk {
  if (READ_TOOLS.has(toolName)) return "read";
  if (WRITE_TOOLS.has(toolName)) return "write";
  if (toolName === "bash") {
    const command = typeof input === "object" && input !== null && "command" in input
      ? String((input as { command?: unknown }).command ?? "") : "";
    return isDangerousShell(command) ? "shell-dangerous" : "shell-safe";
  }
  if (toolName === "web_search") return "network";
  return "mcp";
}

/**
 * Persist approvals by risk and context, not only by the visible tool name.
 * This prevents an approval for ordinary `bash` from authorizing a later
 * dangerous, sensitive-file, or outside-workspace command.
 */
export function permissionKeyForTool(toolName: string, input: unknown, context: PermissionKeyContext = "standard"): string {
  const candidatePath = typeof input === "object" && input !== null && "path" in input
    ? (input as { path?: unknown }).path
    : undefined;
  const sensitive = (typeof candidatePath === "string" && isSensitivePath(candidatePath))
    || (toolName === "bash" && typeof input === "object" && input !== null && "command" in input && commandTouchesSensitivePath(String((input as { command?: unknown }).command ?? "")));
  return [toolName, classifyToolRisk(toolName, input), sensitive ? "sensitive" : "normal", context].join(":");
}

export function evaluateToolPolicy(profile: PermissionProfile, toolName: string, input: unknown): PolicyDecision {
  const risk = classifyToolRisk(toolName, input);
  const candidatePath = typeof input === "object" && input !== null && "path" in input
    ? (input as { path?: unknown }).path
    : undefined;
  if (typeof candidatePath === "string" && isSensitivePath(candidatePath)) {
    return profile === "read-only"
      ? { action: "deny", reason: "Read Only blocks sensitive file access", risk }
      : { action: "ask", reason: "Sensitive file access requires explicit approval", risk };
  }
  if (toolName === "bash" && typeof input === "object" && input !== null && "command" in input && commandTouchesSensitivePath(String((input as { command?: unknown }).command ?? ""))) {
    return profile === "read-only"
      ? { action: "deny", reason: "Read Only blocks shell commands that reference sensitive files", risk }
      : { action: "ask", reason: "Shell command references a sensitive file and requires explicit approval", risk };
  }
  if (profile === "read-only") {
    return risk === "read"
      ? { action: "allow", reason: "Read-only operation", risk }
      : { action: "deny", reason: "Read Only profile blocks mutations and network access", risk };
  }
  if (profile === "full-access") {
    if (risk === "shell-dangerous" || risk === "network" || risk === "mcp") {
      return { action: "ask", reason: "Full Access still requires confirmation for high-impact operations", risk };
    }
    return { action: "allow", reason: "Allowed by Full Access profile", risk };
  }
  if (risk === "read" || risk === "shell-safe") {
    return { action: "allow", reason: "Allowed by Agent profile", risk };
  }
  return { action: "ask", reason: "Agent profile requires approval for this operation", risk };
}
