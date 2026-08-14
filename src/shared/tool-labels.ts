function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function firstString(record: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function shortPath(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 3) return normalized;
  return parts.slice(-3).join("/");
}

export function humanToolLabel(toolName: string | undefined, args: unknown): string {
  const name = (toolName ?? "Tool").trim() || "Tool";
  const record = asRecord(args);
  const path = firstString(record, ["path", "file", "file_path", "target", "filename"]);
  const command = firstString(record, ["command", "cmd"]);
  const query = firstString(record, ["query", "pattern", "search", "q"]);
  const url = firstString(record, ["url", "href"]);
  const lower = name.toLowerCase();

  if (lower === "read" || lower === "read_file") return path ? "Read " + shortPath(path) : "Read file";
  if (lower === "edit" || lower === "apply_patch" || lower === "str_replace") return path ? "Edit " + shortPath(path) : "Edit file";
  if (lower === "write" || lower === "write_file" || lower === "create_file") return path ? "Write " + shortPath(path) : "Write file";
  if (lower === "ls" || lower === "list" || lower === "list_dir") return path ? "List " + shortPath(path) : "List files";
  if (lower === "find" || lower === "glob") return query || path ? "Find " + shortPath(query ?? path ?? "") : "Find files";
  if (lower === "grep" || lower === "search") return query ? "Search " + query : path ? "Search " + shortPath(path) : "Search files";
  if (lower === "bash" || lower === "shell" || lower === "run") return command ? "Run " + command : "Run command";
  if (lower === "web_search" || lower.endsWith("_web_search")) return query ? "Search web for " + query : "Search web";
  if (lower.includes("browser") || lower === "open_url") return url ? "Open " + url : "Browse";
  if (lower.startsWith("mcp_") || lower.startsWith("mcp__")) {
    const parts = name.replace(/^mcp_+/, "").split(/__|_/).filter(Boolean);
    return parts.length ? "MCP · " + parts.join(" · ") : "MCP tool";
  }
  return path ? name + " · " + shortPath(path) : name;
}

export function isMutatingTool(toolName: string | undefined): boolean {
  const lower = (toolName ?? "").toLowerCase();
  return lower === "edit" || lower === "write" || lower === "write_file" || lower === "apply_patch" || lower === "str_replace" || lower === "create_file";
}

export function toolChangedPaths(messages: Array<{ role: string; toolName?: string; toolArgs?: unknown; isError?: boolean; permissionOutcome?: string }>): string[] {
  const paths = new Set<string>();
  for (const message of messages) {
    if (message.role !== "tool" || message.isError || message.permissionOutcome === "denied" || message.permissionOutcome === "cancelled") continue;
    if (!isMutatingTool(message.toolName)) continue;
    const path = firstString(asRecord(message.toolArgs), ["path", "file", "file_path", "target", "filename"]);
    if (path) paths.add(path.replaceAll("\\", "/"));
  }
  return [...paths];
}
