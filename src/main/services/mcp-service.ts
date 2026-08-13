import { safeStorage } from "electron";
import { createHash, randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Type } from "typebox";
import type { McpServerInput, McpServerSummary, McpToolInfo } from "../../shared/mcp";
import { redactSensitiveText } from "../../shared/pi-events";
import { isPathInside, type PolicyDecision } from "../../shared/permissions";
import { isMcpProcessControlEnvironmentKey, isPortableEnvironmentKey, safeMcpEnvironment } from "../../shared/process-environment";
import type { PiCustomTool } from "../../../packages/pi-adapter";
import type { AppDatabase, StoredMcpServer } from "../persistence/database";

interface StoredConfig {
  transport: "stdio" | "http";
  command?: string;
  args?: string[];
  url?: string;
  cwd?: string;
  encryptedEnv?: Record<string, string>;
}

export interface McpSecretCodec {
  isAvailable(): boolean;
  encrypt(value: string): string;
  decrypt(value: string): string;
}

export interface McpServiceDependencies {
  codec?: McpSecretCodec;
}

const electronSecretCodec: McpSecretCodec = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (value) => safeStorage.encryptString(value).toString("base64"),
  decrypt: (value) => safeStorage.decryptString(Buffer.from(value, "base64")),
};

interface Connection {
  serverId: string;
  key: string;
  client: Client;
  transport: StdioClientTransport | StreamableHTTPClientTransport;
  /** Canonical Project cwd for stdio; undefined for HTTP transports. */
  cwd?: string;
  tools: McpToolInfo[];
}

const MAX_MCP_CONTENT_ITEMS = 32;
const MAX_MCP_CONTENT_CHARS = 256_000;
const MAX_MCP_DETAILS_CHARS = 64_000;
const MAX_MCP_TEXT_CHARS = 32_000;
const MAX_MCP_VALUE_ITEMS = 100;
const MAX_MCP_VALUE_DEPTH = 8;

interface McpOutputBudget {
  remaining: number;
}

export class McpService {
  private readonly connections = new Map<string, Connection>();
  private readonly activeConnectionKeys = new Map<string, string>();
  private readonly projectStatuses = new Map<string, { status: McpServerSummary["status"]; error?: string; toolCount: number }>();
  private readonly statuses = new Map<string, { status: McpServerSummary["status"]; error?: string; toolCount: number }>();

  private readonly codec: McpSecretCodec;

  constructor(private readonly db: AppDatabase, dependencies: McpServiceDependencies = {}) {
    this.codec = dependencies.codec ?? electronSecretCodec;
  }

  list(projectCwd?: string): McpServerSummary[] {
    return this.db.listMcpServers().map((server) => this.summary(server, projectCwd));
  }

  save(input: McpServerInput): McpServerSummary {
    if (!input.name.trim()) throw new Error("MCP server name is required");
    if (input.transport === "stdio" && !input.command?.trim()) throw new Error("stdio MCP servers require a command");
    if (input.transport === "http" && !input.url?.trim()) throw new Error("HTTP MCP servers require a URL");
    if (input.transport === "http") parseMcpHttpUrl(input.url ?? "");
    const invalidEnvironmentKey = Object.keys(input.env ?? {}).find((key) => !isPortableEnvironmentKey(key));
    if (invalidEnvironmentKey !== undefined) throw new Error("MCP environment variable name is invalid");
    const blockedEnvironmentKey = Object.keys(input.env ?? {}).find(isMcpProcessControlEnvironmentKey);
    if (blockedEnvironmentKey) throw new Error("MCP environment variable is not allowed: " + blockedEnvironmentKey);
    const id = input.id ?? randomUUID();
    const now = new Date().toISOString();
    const stored: StoredConfig = {
      transport: input.transport,
      command: input.command,
      args: input.args,
      url: input.url,
      cwd: input.cwd,
      encryptedEnv: this.encryptEnv(input.env),
    };
    const row: StoredMcpServer = { id, name: input.name.trim(), configJson: JSON.stringify(stored), enabled: input.enabled, createdAt: now, updatedAt: now };
    const existing = this.db.getMcpServer(id);
    this.db.upsertMcpServer({ ...row, createdAt: existing?.createdAt ?? now });
    return this.summary({ ...row, createdAt: existing?.createdAt ?? now });
  }

  async remove(id: string): Promise<void> {
    await this.disconnect(id);
    this.db.deleteMcpServer(id);
    this.activeConnectionKeys.delete(id);
    this.clearProjectStatuses(id);
    this.statuses.delete(id);
  }

  async connect(id: string, projectCwd?: string, validateProjectCwd?: () => string): Promise<McpServerSummary> {
    const row = this.db.getMcpServer(id);
    if (!row) throw new Error("MCP server not found");
    const enabledRow = row.enabled ? row : this.db.upsertMcpServer({ ...row, enabled: true, updatedAt: new Date().toISOString() });
    this.statuses.set(id, { status: "connecting", toolCount: 0 });
    const projectStatusKey = projectCwd === undefined ? undefined : this.projectStatusKey(id, projectCwd);
    if (projectStatusKey) this.projectStatuses.set(projectStatusKey, { status: "connecting", toolCount: 0 });
    let targetKey: string | undefined;
    let client: Client | undefined;
    let transport: StdioClientTransport | StreamableHTTPClientTransport | undefined;
    try {
      const config = JSON.parse(enabledRow.configJson) as StoredConfig;
      const cwd = await resolveMcpCwd(config, projectCwd, validateProjectCwd);
      targetKey = connectionKey(id, config.transport === "stdio" ? cwd : undefined);
      const env = this.decryptEnv(config.encryptedEnv);
      transport = config.transport === "stdio"
        ? new StdioClientTransport({
            command: config.command ?? "",
            args: config.args ?? [],
            cwd,
            env: safeMcpEnvironment(process.env, env),
            stderr: "pipe",
          })
        : new StreamableHTTPClientTransport(parseMcpHttpUrl(config.url ?? ""));
      client = new Client({ name: "zomi", version: "0.1.0" });
      await client.connect(transport);
      const result = await client.listTools();
      validateProjectCwd?.();
      const tools: McpToolInfo[] = result.tools.map((tool) => ({
        serverId: id,
        serverName: enabledRow.name,
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema as Record<string, unknown>,
        readOnly: tool.annotations?.readOnlyHint === true,
        destructive: tool.annotations?.destructiveHint === true,
      }));
      // Build and validate the replacement before touching the existing
      // connection. A typo in a reconnect, an expired secret, or a temporary
      // transport failure must not disconnect the MCP tools that are already
      // serving an open Pi session.
      await this.closeConnection(targetKey);
      this.connections.set(targetKey, { serverId: id, key: targetKey, client, transport, cwd: config.transport === "stdio" ? cwd : undefined, tools });
      this.activeConnectionKeys.set(id, targetKey);
      this.statuses.set(id, { status: "connected", toolCount: tools.length });
      if (projectStatusKey) this.projectStatuses.set(projectStatusKey, { status: "connected", toolCount: tools.length });
    } catch (error) {
      // Configuration, secure-storage, and transport construction can fail
      // before a Client exists. Optional chaining only guards the call itself;
      // chaining `.catch` on its undefined result would replace the real
      // failure with a secondary TypeError and prevent the retryable error
      // status from reaching Settings. Close whichever resource was actually
      // created, while preserving the original redacted failure below.
      if (client) await client.close().catch(() => transport?.close()).catch(() => undefined);
      else await transport?.close().catch(() => undefined);
      const errorStatus = { status: "error" as const, error: redactSensitiveText(error instanceof Error ? error.message : String(error)), toolCount: 0 };
      this.statuses.set(id, errorStatus);
      if (projectStatusKey) this.projectStatuses.set(projectStatusKey, errorStatus);
    }
    return this.summary(enabledRow, projectCwd);
  }

  async disconnect(id: string): Promise<void> {
    const keys = [...this.connections.values()].filter((connection) => connection.serverId === id).map((connection) => connection.key);
    await Promise.all(keys.map((key) => this.closeConnection(key)));
    this.activeConnectionKeys.delete(id);
    this.clearProjectStatuses(id);
    this.statuses.set(id, { status: "disconnected", toolCount: 0 });
  }

  setEnabled(id: string, enabled: boolean): McpServerSummary {
    const row = this.db.getMcpServer(id);
    if (!row) throw new Error("MCP server not found");
    const next = this.db.upsertMcpServer({ ...row, enabled, updatedAt: new Date().toISOString() });
    return this.summary(next);
  }

  async connectEnabled(projectCwd: string, validateProjectCwd?: () => string): Promise<void> {
    const enabled = this.db.listMcpServers().filter((server) => server.enabled);
    for (const server of enabled) {
      // Reusing an existing HTTP connection is still an asynchronous
      // Project-scoped lifecycle operation from AppRuntime's perspective.
      // Validate before selecting/reusing it so the fast path cannot bypass
      // the same root identity boundary as a fresh connection.
      validateProjectCwd?.();
      const existing = this.selectConnection(server.id, projectCwd);
      if (existing) {
        validateProjectCwd?.();
        this.activeConnectionKeys.set(server.id, existing.key);
        this.projectStatuses.set(this.projectStatusKey(server.id, projectCwd), { status: "connected", toolCount: existing.tools.length });
        this.statuses.set(server.id, { status: "connected", toolCount: existing.tools.length });
        continue;
      }
      await this.connect(server.id, projectCwd, validateProjectCwd);
    }
  }

  tools(serverId?: string, projectCwd?: string): McpToolInfo[] {
    if (serverId) return this.selectConnection(serverId, projectCwd)?.tools ?? [];
    const serverIds = [...new Set([...this.connections.values()].map((connection) => connection.serverId))];
    return serverIds.flatMap((id) => this.selectConnection(id, projectCwd)?.tools ?? []);
  }

  /**
   * Resolve an application-owned MCP tool name back to its discovered
   * read-only/destructive hints. Only an explicit read-only annotation is
   * safe for Plan Mode; unknown names intentionally return undefined so Pi's
   * default policy can deny them fail-closed.
   */
  planModeDecision(toolName: string, projectCwd?: string): PolicyDecision | undefined {
    const tool = this.tools(undefined, projectCwd).find((candidate) => piMcpToolName(candidate.serverId, candidate.name) === toolName);
    if (!tool) return undefined;
    return planModePolicy(tool.readOnly, tool.destructive);
  }

  /**
   * MCP schemas are model-facing input contracts, but they are also displayed
   * in the renderer. Remove defaults/examples and redact descriptive text at
   * that boundary without changing the raw schema used by Pi's tool registry.
   */
  rendererTools(serverId?: string, projectCwd?: string): McpToolInfo[] {
    return this.tools(serverId, projectCwd).map((tool) => ({
      ...tool,
      serverName: boundedMcpText(tool.serverName, "MCP server", 200),
      name: boundedMcpText(tool.name, "MCP tool", 200),
      description: tool.description ? boundedMcpText(tool.description, "", 2_000) : undefined,
      inputSchema: sanitizeRendererSchema(tool.inputSchema) as Record<string, unknown>,
    }));
  }

  piTools(projectCwd?: string, validateProjectCwd?: () => string): PiCustomTool[] {
    return this.tools(undefined, projectCwd).map((tool) => {
      const schema = Type.Unsafe(tool.inputSchema);
      const serverName = boundedMcpText(tool.serverName, "MCP server", 200);
      const toolName = boundedMcpText(tool.name, "MCP tool", 200);
      const description = boundedMcpText(tool.description ?? "Call the " + tool.name + " MCP tool", "Call MCP tool", 2_000);
      return {
        name: piMcpToolName(tool.serverId, tool.name),
        label: "MCP · " + serverName + " · " + toolName,
        description,
        promptSnippet: "MCP " + serverName + ": " + toolName,
        parameters: schema,
        executionMode: "sequential",
        execute: async (_toolCallId, params, _signal) => {
          const result = await this.callTool(tool.serverId, tool.name, params as Record<string, unknown>, projectCwd, validateProjectCwd);
          const contentBudget = createMcpOutputBudget(MAX_MCP_CONTENT_CHARS);
          return {
            content: normalizeMcpContent(result, contentBudget),
            details: boundedMcpJson(result, MAX_MCP_DETAILS_CHARS),
          };
        },
      };
    });
  }

  async callTool(serverId: string, name: string, args: Record<string, unknown>, projectCwd?: string, validateProjectCwd?: () => string): Promise<unknown> {
    validateProjectCwd?.();
    const connection = this.selectConnection(serverId, projectCwd);
    if (!connection) throw new Error("MCP server is not connected");
    const result = await connection.client.callTool({ name, arguments: args });
    validateProjectCwd?.();
    return result;
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.connections.keys()].map((key) => this.closeConnection(key)));
    this.activeConnectionKeys.clear();
    this.projectStatuses.clear();
    this.statuses.clear();
  }

  private selectConnection(serverId: string, projectCwd?: string): Connection | undefined {
    const candidates = [...this.connections.values()].filter((connection) => connection.serverId === serverId);
    if (projectCwd !== undefined) {
      const requestedCwd = canonicalRequestedCwd(projectCwd);
      // Stdio is Project-scoped. HTTP has no cwd and can be reused by every
      // Project, but an exact stdio match always wins when both exist.
      return candidates.find((connection) => connection.cwd === requestedCwd)
        ?? candidates.find((connection) => connection.cwd === undefined);
    }
    const activeKey = this.activeConnectionKeys.get(serverId);
    return (activeKey ? this.connections.get(activeKey) : undefined) ?? candidates[0];
  }

  private async closeConnection(key: string): Promise<void> {
    const connection = this.connections.get(key);
    if (!connection) return;
    await connection.client.close().catch(() => connection.transport.close()).catch(() => undefined);
    this.connections.delete(key);
  }

  private projectStatusKey(serverId: string, projectCwd: string): string {
    return serverId + "\u0000" + canonicalRequestedCwd(projectCwd);
  }

  private clearProjectStatuses(serverId: string): void {
    const prefix = serverId + "\u0000";
    for (const key of this.projectStatuses.keys()) if (key.startsWith(prefix)) this.projectStatuses.delete(key);
  }

  private summary(row: StoredMcpServer, projectCwd?: string): McpServerSummary {
    if (projectCwd !== undefined) {
      const projectStatus = this.projectStatuses.get(this.projectStatusKey(row.id, projectCwd));
      // A failed replacement can intentionally leave a previous connection
      // alive. Surface the failed attempt so the user can retry, while the
      // existing connection remains available to already-open Pi sessions.
      if (projectStatus?.status === "error" || projectStatus?.status === "connecting") {
        return { id: row.id, name: row.name, transport: JSON.parse(row.configJson).transport, enabled: row.enabled, status: projectStatus.status, error: projectStatus.error, toolCount: projectStatus.toolCount };
      }
      const connection = this.selectConnection(row.id, projectCwd);
      if (connection) {
        return { id: row.id, name: row.name, transport: JSON.parse(row.configJson).transport, enabled: row.enabled, status: "connected", toolCount: connection.tools.length };
      }
      if (projectStatus) {
        return { id: row.id, name: row.name, transport: JSON.parse(row.configJson).transport, enabled: row.enabled, status: projectStatus.status, error: projectStatus.error, toolCount: projectStatus.toolCount };
      }
      // A stdio connection belonging to another Project must not make this
      // Project appear connected. The global status remains available through
      // list() without a cwd for diagnostics and app-level settings.
      return { id: row.id, name: row.name, transport: JSON.parse(row.configJson).transport, enabled: row.enabled, status: "disconnected", toolCount: 0 };
    }
    const runtime = this.statuses.get(row.id) ?? { status: "disconnected" as const, toolCount: 0 };
    return { id: row.id, name: row.name, transport: JSON.parse(row.configJson).transport, enabled: row.enabled, status: runtime.status, error: runtime.error, toolCount: runtime.toolCount };
  }

  private encryptEnv(env?: Record<string, string>): Record<string, string> | undefined {
    if (!env || Object.keys(env).length === 0) return undefined;
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable; configure MCP secrets through inherited environment variables");
    return Object.fromEntries(Object.entries(env).map(([key, value]) => [key, this.codec.encrypt(value)]));
  }

  private decryptEnv(values?: Record<string, string>): Record<string, string> {
    if (!values) return {};
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable for this MCP server");
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, this.codec.decrypt(value)]));
  }
}

/**
 * Preserve the readable MCP name for ordinary tools, but keep untrusted
 * server-provided names within a conservative provider-facing identifier
 * contract. The exact remote name remains in the execution closure below.
 */
export function piMcpToolName(serverId: string, remoteName: string): string {
  const legacy = "mcp__" + serverId + "__" + remoteName;
  if (!serverId.includes("__") && !remoteName.includes("__") && /^[A-Za-z0-9_-]{1,64}$/.test(legacy)) return legacy;
  const hash = createHash("sha256").update(serverId).update("\0").update(remoteName).digest("hex").slice(0, 12);
  const serverPart = serverId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "server";
  const namePart = remoteName.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "tool";
  return ("mcp_" + serverPart + "_" + namePart + "_" + hash).slice(0, 64);
}

async function resolveMcpCwd(config: StoredConfig, projectCwd?: string, validateProjectCwd?: () => string): Promise<string | undefined> {
  if (config.transport !== "stdio") {
    // Streamable HTTP has no process cwd, but a Project-scoped connection can
    // still outlive the initial IPC lookup while it establishes its session.
    // Keep the same Project identity check for both MCP transports.
    validateProjectCwd?.();
    return undefined;
  }
  // A stdio server is a local process and must always be scoped to an active
  // Project. A persisted `cwd` is only an in-workspace override; it is never
  // sufficient authorization to connect without the owning Project context.
  if (!projectCwd) throw new Error("stdio MCP connections require an active Project workspace");
  validateProjectCwd?.();
  const projectRoot = await realpath(resolve(projectCwd));
  const candidate = config.cwd
    ? (isAbsolute(config.cwd) ? config.cwd : resolve(projectRoot, config.cwd))
    : projectRoot;
  const canonical = await realpath(candidate);
  if (!isPathInside(projectRoot, canonical)) throw new Error("MCP working directory must stay inside the active workspace");
  validateProjectCwd?.();
  return canonical;
}

function connectionKey(serverId: string, cwd: string | undefined): string {
  return JSON.stringify([serverId, cwd ?? null]);
}

function planModePolicy(readOnly: boolean, destructive: boolean): PolicyDecision {
  return readOnly && !destructive
    ? { action: "allow", reason: "Allowed for Plan Mode read-only MCP tool", risk: "mcp" }
    : { action: "deny", reason: "Plan Mode blocks MCP tools without explicit read-only metadata", risk: "mcp" };
}

function canonicalRequestedCwd(value: string): string {
  try {
    return realpathSync(resolve(value));
  } catch {
    return resolve(value);
  }
}

function parseMcpHttpUrl(value: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("HTTP MCP URL is invalid");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("HTTP MCP URL must use HTTP or HTTPS");
  if (parsed.username || parsed.password) throw new Error("HTTP MCP URL must not contain username or password");
  for (const key of parsed.searchParams.keys()) {
    if (/key|token|secret|password|authorization/i.test(key)) throw new Error("HTTP MCP URL must not contain credential query parameters");
  }
  if (/\b(?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]{8,}/i.test(parsed.href)) throw new Error("HTTP MCP URL must not contain credential-shaped values");
  return parsed;
}

function normalizeMcpContent(result: unknown, budget = createMcpOutputBudget(MAX_MCP_CONTENT_CHARS)): Array<{ type: "text"; text: string }> {
  if (!result || typeof result !== "object" || !("content" in result)) return boundedMcpFallback(result, budget);
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return boundedMcpFallback(result, budget);
  return content.slice(0, MAX_MCP_CONTENT_ITEMS).flatMap((item) => {
    if (typeof item === "object" && item !== null && "text" in item && typeof (item as { text?: unknown }).text === "string") {
      const text = takeMcpText((item as { text: string }).text, budget, MAX_MCP_TEXT_CHARS);
      return text ? [{ type: "text" as const, text }] : [];
    }
    const itemBudget = createMcpOutputBudget(Math.min(MAX_MCP_TEXT_CHARS, budget.remaining));
    const serialized = JSON.stringify(boundedMcpValue(item, itemBudget)) ?? "";
    const text = takeMcpText(serialized, budget, MAX_MCP_TEXT_CHARS);
    return text ? [{ type: "text" as const, text }] : [];
  });
}

function boundedMcpFallback(value: unknown, budget: McpOutputBudget): Array<{ type: "text"; text: string }> {
  const valueBudget = createMcpOutputBudget(Math.min(MAX_MCP_TEXT_CHARS, budget.remaining));
  const serialized = JSON.stringify(boundedMcpValue(value, valueBudget)) ?? "";
  const text = takeMcpText(serialized, budget, MAX_MCP_TEXT_CHARS);
  return text ? [{ type: "text", text }] : [];
}

function boundedMcpJson(value: unknown, maximum: number): string {
  const budget = createMcpOutputBudget(maximum);
  const bounded = boundedMcpValue(value, budget);
  return (JSON.stringify(bounded) ?? "").slice(0, maximum);
}

function createMcpOutputBudget(maximum: number): McpOutputBudget {
  return { remaining: Math.max(0, maximum) };
}

function takeMcpText(value: string, budget: McpOutputBudget, maximum: number): string {
  if (budget.remaining <= 0) return "";
  const redacted = redactSensitiveText(value);
  const length = Math.min(redacted.length, maximum, budget.remaining);
  const result = redacted.slice(0, length);
  budget.remaining -= result.length;
  return result;
}

function boundedMcpValue(value: unknown, budget: McpOutputBudget, depth = 0): unknown {
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return takeMcpText(value, budget, MAX_MCP_TEXT_CHARS);
  if (budget.remaining <= 0) return "[truncated]";
  if (depth >= MAX_MCP_VALUE_DEPTH) return "[truncated]";
  if (Array.isArray(value)) return value.slice(0, MAX_MCP_VALUE_ITEMS).map((item) => boundedMcpValue(item, budget, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).slice(0, MAX_MCP_VALUE_ITEMS).map(([key, item]) => [
      key,
      /key|token|secret|password|authorization/i.test(key) ? "[redacted]" : boundedMcpValue(item, budget, depth + 1),
    ]));
  }
  return takeMcpText(String(value), budget, MAX_MCP_TEXT_CHARS);
}

function boundedMcpText(value: string, fallback: string, maxLength: number): string {
  const normalized = redactSensitiveText(value.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim());
  return (normalized || fallback).slice(0, maxLength);
}

function sanitizeRendererSchema(value: unknown): unknown {
  if (typeof value === "string") return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map(sanitizeRendererSchema);
  if (!value || typeof value !== "object") return value;
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (/^(?:default|example|examples|const)$/i.test(key)) {
      output[key] = "[redacted]";
    } else {
      output[key] = sanitizeRendererSchema(item);
    }
  }
  return output;
}
