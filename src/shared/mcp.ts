import { isMcpProcessControlEnvironmentKey, isPortableEnvironmentKey } from "./process-environment";

export type McpTransport = "stdio" | "http";

export interface McpServerInput {
  id?: string;
  name: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  env?: Record<string, string>;
  enabled: boolean;
}

export interface McpServerSummary {
  id: string;
  name: string;
  transport: McpTransport;
  enabled: boolean;
  status: "disconnected" | "connecting" | "connected" | "error";
  error?: string;
  toolCount: number;
}

export interface McpToolInfo {
  serverId: string;
  serverName: string;
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  /** Explicit MCP read-only annotation; absent annotations are not safe for Plan Mode. */
  readOnly: boolean;
  destructive: boolean;
}

/**
 * Parse the MCP form's one-environment-variable-per-line field. Keep the
 * first separator only so values such as URLs, JWTs, and encoded arguments
 * may contain `=`. Blank lines are ignored; malformed or process-control
 * variables fail before the renderer sends a configuration over IPC.
 */
export function parseMcpEnvironment(value: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [index, rawLine] of value.split(/\r?\n/).entries()) {
    if (!rawLine.trim()) continue;
    const separator = rawLine.indexOf("=");
    const lineNumber = index + 1;
    if (separator <= 0) throw new Error("MCP environment line " + lineNumber + " must use KEY=VALUE");
    const key = rawLine.slice(0, separator).trim();
    if (!isPortableEnvironmentKey(key)) {
      throw new Error("MCP environment line " + lineNumber + " has an invalid variable name");
    }
    if (isMcpProcessControlEnvironmentKey(key)) {
      throw new Error("MCP environment line " + lineNumber + " uses a process-control variable");
    }
    result[key] = rawLine.slice(separator + 1);
  }
  return result;
}

/**
 * Parse the compact argument field used by the MCP form without treating
 * Windows path separators as escape characters. Quoted values may contain
 * whitespace; outside quotes, a backslash only escapes whitespace, quotes,
 * or another backslash.
 */
export function parseMcpArguments(value: string): string[] {
  const result: string[] = [];
  let token = "";
  let tokenStarted = false;
  let quote: "'" | '"' | undefined;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index] ?? "";
    const next = value[index + 1] ?? "";
    if (quote) {
      if (character === quote) {
        quote = undefined;
        tokenStarted = true;
      } else if (character === "\\" && quote === '"' && (next === '"' || next === "\\" || /\s/.test(next))) {
        token += next;
        tokenStarted = true;
        index += 1;
      } else {
        token += character;
        tokenStarted = true;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      quote = character;
      tokenStarted = true;
    } else if (character === "\\" && (next === "\\" || next === "'" || next === '"' || /\s/.test(next))) {
      token += next;
      tokenStarted = true;
      index += 1;
    } else if (/\s/.test(character)) {
      if (tokenStarted) {
        result.push(token);
        token = "";
        tokenStarted = false;
      }
    } else {
      token += character;
      tokenStarted = true;
    }
  }

  if (quote) throw new Error("MCP arguments contain an unterminated quote");
  if (tokenStarted) result.push(token);
  return result;
}
