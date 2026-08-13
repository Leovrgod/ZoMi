import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { AppDatabase } from "../../src/main/persistence/database";
import { McpService, piMcpToolName, type McpSecretCodec } from "../../src/main/services/mcp-service";
import { PiAdapter } from "../../packages/pi-adapter";

const tempRoots: string[] = [];
const httpServers: Array<ReturnType<typeof createServer>> = [];

const testSecretCodec: McpSecretCodec = {
  isAvailable: () => true,
  encrypt: (value) => Buffer.from(value, "utf8").toString("base64"),
  decrypt: (value) => Buffer.from(value, "base64").toString("utf8"),
};

afterEach(async () => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  await Promise.all(httpServers.splice(0).map((server) => new Promise<void>((resolveClose) => server.close(() => resolveClose()))));
});

describe("MCP application adapter", () => {
  it("keeps Pi-facing MCP tool names valid and deterministic for untrusted names", () => {
    expect(piMcpToolName("server-123", "echo")).toBe("mcp__server-123__echo");
    const first = piMcpToolName("server-123", "read file/with spaces");
    const second = piMcpToolName("server-123", "read file with spaces");
    expect(first).toMatch(/^[A-Za-z0-9_]{1,64}$/);
    expect(first).toBe(piMcpToolName("server-123", "read file/with spaces"));
    expect(second).toMatch(/^[A-Za-z0-9_]{1,64}$/);
    expect(second).not.toBe(first);
    expect(piMcpToolName("server__123", "echo")).not.toContain("__server__123__echo");
    expect(piMcpToolName("server-123", "x".repeat(500))).toMatch(/^[A-Za-z0-9_]{1,64}$/);
  });

  it("connects to a real stdio MCP server, discovers tools, and invokes them", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Echo Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const connected = await service.connect(server.id, root);
    expect(connected.status).toBe("connected");
    expect(service.tools(server.id).map((tool) => tool.name)).toEqual(["echo"]);
    const piTool = service.piTools()[0];
    if (!piTool) throw new Error("MCP fixture did not produce a Pi custom tool");
    expect(piTool.name).toBe("mcp__" + server.id + "__echo");
    expect((piTool.parameters as { properties?: Record<string, unknown> }).properties?.message).toBeTruthy();
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.openSession({ threadId: "mcp-pi-registry", cwd: root, customTools: [piTool] });
    expect(adapter.getActiveToolNames("mcp-pi-registry")).toContain(piTool.name);
    const executePiTool = piTool.execute as unknown as (toolCallId: string, params: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }> }>;
    const piResult = await executePiTool("mcp-registry-call", { message: "through-pi-registry" });
    expect(piResult.content).toEqual([{ type: "text", text: "echo:through-pi-registry" }]);
    await adapter.dispose();
    const result = await service.callTool(server.id, "echo", { message: "hello" });
    expect(result).toMatchObject({ content: [{ type: "text", text: "echo:hello" }] });
    await service.disconnect(server.id);
    await service.dispose();
    database.close();
  });

  it("passes configured MCP values but strips persisted process-control overrides before stdio spawn", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-environment-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database, { codec: testSecretCodec });
    const server = service.save({
      name: "Environment Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-environment-server.mjs")],
      env: { PATH: "/custom/mcp/bin", MCP_API_TOKEN: "configured-secret" },
      enabled: true,
    });
    const row = database.getMcpServer(server.id);
    if (!row) throw new Error("MCP environment fixture was not persisted");
    const config = JSON.parse(row.configJson) as { encryptedEnv?: Record<string, string> };
    config.encryptedEnv = {
      ...config.encryptedEnv,
      NODE_OPTIONS: testSecretCodec.encrypt("--require=/tmp/injected.cjs"),
      LD_PRELOAD: testSecretCodec.encrypt("/tmp/injected.dylib"),
      DYLD_INSERT_LIBRARIES: testSecretCodec.encrypt("/tmp/injected.dylib"),
      BASH_ENV: testSecretCodec.encrypt("/tmp/injected.sh"),
    };
    database.upsertMcpServer({ ...row, configJson: JSON.stringify(config) });
    try {
      await expect(service.connect(server.id, root)).resolves.toMatchObject({ status: "connected" });
      const result = await service.callTool(server.id, "env", {
        names: ["PATH", "MCP_API_TOKEN", "NODE_OPTIONS", "LD_PRELOAD", "DYLD_INSERT_LIBRARIES", "BASH_ENV"],
      }) as { content?: Array<{ type?: string; text?: string }> };
      const text = result.content?.find((item: { type?: string; text?: string }) => item.type === "text")?.text;
      const observed = JSON.parse(text ?? "{}") as Record<string, string | null>;
      expect(observed).toMatchObject({ PATH: "/custom/mcp/bin", MCP_API_TOKEN: "configured-secret" });
      expect(observed.NODE_OPTIONS).toBeNull();
      expect(observed.LD_PRELOAD).toBeNull();
      expect(observed.DYLD_INSERT_LIBRARIES).toBeNull();
      expect(observed.BASH_ENV).toBeNull();
    } finally {
      await service.dispose();
      database.close();
    }
  });

  it("rejects process-control variables at the MCP configuration boundary", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-environment-save-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database, { codec: testSecretCodec });
    expect(() => service.save({
      name: "Unsafe Environment Fixture",
      transport: "stdio",
      command: process.execPath,
      env: { NODE_OPTIONS: "--require=/tmp/injected.cjs" },
      enabled: true,
    })).toThrow(/environment variable is not allowed: NODE_OPTIONS/);
    expect(database.listMcpServers()).toHaveLength(0);
    database.close();
  });

  it("keeps secure-storage failures retryable when no MCP client exists yet", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-connect-secret-error-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database, {
      codec: {
        isAvailable: () => true,
        encrypt: (value) => "cipher:" + value,
        decrypt: () => { throw new Error("MCP secret could not be decrypted"); },
      },
    });
    const server = service.save({
      name: "Unreadable MCP Secret",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      env: { MCP_API_TOKEN: "local-secret" },
      enabled: true,
    });

    await expect(service.connect(server.id, root)).resolves.toMatchObject({
      status: "error",
      error: "MCP secret could not be decrypted",
      toolCount: 0,
    });
    expect(service.list(root)[0]).toMatchObject({
      status: "error",
      error: "MCP secret could not be decrypted",
    });
    await service.dispose();
    database.close();
  });

  it("keeps the previous MCP connection alive when a replacement fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-reconnect-preserve-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const fixture = resolve("tests/fixtures/mcp-echo-server.mjs");
    const server = service.save({
      name: "Reconnect Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [fixture],
      enabled: true,
    });
    await expect(service.connect(server.id, root)).resolves.toMatchObject({ status: "connected" });

    service.save({
      id: server.id,
      name: "Reconnect Fixture",
      transport: "stdio",
      command: "zomi-command-that-does-not-exist",
      enabled: true,
    });
    await expect(service.connect(server.id, root)).resolves.toMatchObject({
      status: "error",
      error: expect.any(String),
    });
    expect(service.tools(server.id, root).map((tool) => tool.name)).toEqual(["echo"]);
    const tool = service.piTools(root).find((candidate) => candidate.name === piMcpToolName(server.id, "echo"));
    if (!tool) throw new Error("The previous MCP connection was not retained");
    const execute = tool.execute as unknown as (toolCallId: string, params: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }> }>;
    await expect(execute("preserved-reconnect-call", { message: "still-alive" })).resolves.toMatchObject({
      content: [{ type: "text", text: "echo:still-alive" }],
    });
    await service.dispose();
    database.close();
  });

  it("rejects non-portable environment variable names before encryption or persistence", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-environment-name-save-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database, { codec: testSecretCodec });
    for (const key of ["", "MCP FLAG", "MCP=FLAG", "MCP\nFLAG", "1MCP"]) {
      expect(() => service.save({
        name: "Invalid Environment Name Fixture",
        transport: "stdio",
        command: process.execPath,
        env: { [key]: "value" },
        enabled: true,
      })).toThrow(/environment variable name is invalid/);
    }
    expect(database.listMcpServers()).toHaveLength(0);
    database.close();
  });

  it("executes a real MCP tool with an unsafe remote name through a stable Pi registry name", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-untrusted-name-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Untrusted Name Fixture\nwith metadata",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-untrusted-name-server.mjs")],
      enabled: true,
    });
    const connected = await service.connect(server.id, root);
    expect(connected.status).toBe("connected");
    const remoteName = "read file/with spaces__remote";
    const tool = service.piTools(root).find((candidate) => candidate.name === piMcpToolName(server.id, remoteName));
    if (!tool) throw new Error("MCP tool with an untrusted remote name was not registered");
    expect(tool.name).toMatch(/^[A-Za-z0-9_]{1,64}$/);
    expect(tool.label).not.toContain("\n");
    expect(tool.description).not.toContain("sk-test-secret-value");
    expect(tool.description).not.toContain("\n");
    expect(tool.description?.length).toBeLessThanOrEqual(2_000);
    const execute = tool.execute as unknown as (toolCallId: string, params: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }> }>;
    await expect(execute("untrusted-name-call", { message: "through-stable-name" })).resolves.toMatchObject({
      content: [{ type: "text", text: "weird:through-stable-name" }],
    });
    await service.dispose();
    database.close();
  });

  it("lets Plan Mode inspect a real read-only MCP tool but blocks a destructive one", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-plan-mode-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Plan Mode Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-plan-mode-server.mjs")],
      enabled: true,
    });
    const connected = await service.connect(server.id, root);
    expect(connected.status).toBe("connected");
    const discovered = service.tools(server.id, root);
    expect(discovered).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "inspect", readOnly: true, destructive: false }),
      expect.objectContaining({ name: "mutate", readOnly: false, destructive: true }),
      expect.objectContaining({ name: "unspecified", readOnly: false, destructive: false }),
    ]));
    const decisions: string[] = [];
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "agent",
        planMode: () => true,
        planModeDecision: (_threadId, toolName) => service.planModeDecision(toolName, root),
        request: async () => {
          decisions.push("requested");
          return false;
        },
      },
    });
    try {
      await adapter.openSession({ threadId: "mcp-plan-mode", cwd: root, customTools: service.piTools(root) });
      const inspectName = piMcpToolName(server.id, "inspect");
      const mutateName = piMcpToolName(server.id, "mutate");
      const unspecifiedName = piMcpToolName(server.id, "unspecified");
      type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
      const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
      await expect(handleToolCall("mcp-plan-mode", { toolName: inspectName, input: { value: "read" } })).resolves.toEqual({});
      await expect(handleToolCall("mcp-plan-mode", { toolName: mutateName, input: { value: "write" } })).resolves.toMatchObject({ block: true, reason: "Plan Mode blocks MCP tools without explicit read-only metadata" });
      await expect(handleToolCall("mcp-plan-mode", { toolName: unspecifiedName, input: { value: "unknown" } })).resolves.toMatchObject({ block: true, reason: "Plan Mode blocks MCP tools without explicit read-only metadata" });
      await expect(handleToolCall("mcp-plan-mode", { toolName: "mcp_unknown_tool", input: { value: "unknown" } })).resolves.toMatchObject({ block: true });
      expect(decisions).toEqual([]);
    } finally {
      await adapter.dispose();
      await service.dispose();
      database.close();
    }
  });

  it("bounds and redacts oversized MCP tool output before Pi receives it", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-large-result-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Large Result Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-large-result-server.mjs")],
      enabled: true,
    });
    try {
      await expect(service.connect(server.id, root)).resolves.toMatchObject({ status: "connected" });
      const tool = service.piTools(root).find((candidate) => candidate.name === piMcpToolName(server.id, "large"));
      if (!tool) throw new Error("Large-result MCP tool was not registered");
      const execute = tool.execute as unknown as (toolCallId: string, params: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }>; details?: unknown }>;
      const result = await execute("large-result-call", { marker: "fixture" });
      expect(result.content).toHaveLength(8);
      expect(result.content.map((item) => item.text ?? "").join("").length).toBeLessThanOrEqual(256_000);
      expect(typeof result.details).toBe("string");
      expect((result.details as string).length).toBeLessThanOrEqual(64_000);
      expect(JSON.stringify(result)).not.toContain("sk-test-mcp-output-secret-value");
    } finally {
      await service.dispose();
      database.close();
    }
  });

  it("rechecks the Project root around each real MCP tool request", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-call-root-validator-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Call Root Validator",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    let calls = 0;
    try {
      await expect(service.connect(server.id, root)).resolves.toMatchObject({ status: "connected" });
      const tool = service.piTools(root, () => {
        calls += 1;
        if (calls > 1) throw new Error("Project workspace changed; re-select the workspace");
        return root;
      }).find((candidate) => candidate.name === piMcpToolName(server.id, "echo"));
      if (!tool) throw new Error("MCP echo tool was not registered");
      const execute = tool.execute as unknown as (toolCallId: string, params: Record<string, unknown>) => Promise<unknown>;
      await expect(execute("root-validator-call", { value: "must-not-cross" })).rejects.toThrow(/workspace changed/);
      expect(calls).toBeGreaterThan(1);
    } finally {
      await service.dispose();
      database.close();
    }
  });

  it("rejects a stdio working directory outside the active workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-boundary-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Outside CWD",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      cwd: join(root, ".."),
      enabled: true,
    });
    const rejected = await service.connect(server.id, root);
    expect(rejected.status).toBe("error");
    expect(rejected.error).toContain("inside the active workspace");
    expect(service.list(root)[0]).toMatchObject({ status: "error", error: expect.stringContaining("inside the active workspace") });
    await service.dispose();
    database.close();
  });

  it("rechecks the Project root around asynchronous stdio setup", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-root-validator-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Root Validator",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    let calls = 0;
    try {
      const result = await service.connect(server.id, root, () => {
        calls += 1;
        if (calls > 1) throw new Error("Project workspace changed; re-select the workspace");
        return root;
      });
      expect(result.status).toBe("error");
      expect(result.error).toContain("workspace changed");
      expect(calls).toBeGreaterThan(1);
    } finally {
      await service.dispose();
      database.close();
    }
  });

  it("requires an active Project even when a stdio server stores a cwd", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-no-project-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Unscoped CWD",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-echo-server.mjs")],
      cwd: root,
      enabled: true,
    });
    const rejected = await service.connect(server.id);
    expect(rejected.status).toBe("error");
    expect(rejected.error).toContain("active Project workspace");
    expect(service.list()[0]).toMatchObject({ status: "error", error: expect.stringContaining("active Project workspace") });
    await service.dispose();
    database.close();
  });

  it("does not persist credential-bearing HTTP MCP URLs", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-url-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    expect(() => service.save({
      name: "Unsafe URL",
      transport: "http",
      url: "https://user:password@example.com/mcp",
      enabled: true,
    })).toThrow(/must not contain username or password/);
    expect(() => service.save({
      name: "Unsafe Query",
      transport: "http",
      url: "https://example.com/mcp?api_key=sk-test-secret-value",
      enabled: true,
    })).toThrow(/credential query parameters|credential-shaped/);
    expect(database.listMcpServers()).toHaveLength(0);
    database.close();
  });

  it("connects to a real Streamable HTTP MCP server and invokes its discovered tool", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-http-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const mcpServer = new McpServer({ name: "zomi-http-fixture", version: "1.0.0" });
    mcpServer.registerTool("echo", {
      description: "Echo a message over Streamable HTTP",
      inputSchema: { message: z.string(), apiKey: z.string().default("sk-test-secret-value") },
    }, async ({ message }) => ({ content: [{ type: "text", text: "http-echo:" + message }] }));

    const transports = new Map<string, StreamableHTTPServerTransport>();
    const httpServer = createServer(async (request, response) => {
      await handleMcpRequest(request, response, mcpServer, transports);
    });
    httpServers.push(httpServer);
    await new Promise<void>((resolveListen, rejectListen) => {
      httpServer.once("error", rejectListen);
      httpServer.listen(0, "127.0.0.1", () => resolveListen());
    });
    const address = httpServer.address();
    if (!address || typeof address === "string") throw new Error("MCP HTTP fixture did not bind a TCP port");

    const server = service.save({
      name: "HTTP Echo Fixture",
      transport: "http",
      url: "http://127.0.0.1:" + address.port + "/mcp",
      enabled: true,
    });
    try {
      let validationCalls = 0;
      const connected = await service.connect(server.id, root, () => {
        validationCalls += 1;
        return realpathSync(root);
      });
      expect(connected.status).toBe("connected");
      expect(validationCalls).toBeGreaterThan(1);
      expect(service.tools(server.id).map((tool) => tool.name)).toEqual(["echo"]);
      const rendererTool = service.rendererTools(server.id)[0];
      expect(JSON.stringify(rendererTool?.inputSchema)).not.toContain("sk-test-secret-value");
      expect(rendererTool?.inputSchema).toHaveProperty("properties");
      const result = await service.callTool(server.id, "echo", { message: "hello" }, root, () => {
        validationCalls += 1;
        return realpathSync(root);
      });
      expect(result).toMatchObject({ content: [{ type: "text", text: "http-echo:hello" }] });
      expect(validationCalls).toBeGreaterThan(3);
      let reuseValidationCalls = 0;
      await expect(service.connectEnabled(root, () => {
        reuseValidationCalls += 1;
        throw new Error("Project workspace changed; re-select the workspace");
      })).rejects.toThrow(/workspace changed/);
      expect(reuseValidationCalls).toBeGreaterThan(0);
      await service.disconnect(server.id);
      expect(service.list()[0]?.status).toBe("disconnected");
    } finally {
      await service.dispose();
      database.close();
      await mcpServer.close();
    }
  });

  it("keeps enabled stdio servers isolated when multiple Projects are open", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-projects-"));
    tempRoots.push(root);
    const firstProject = join(root, "first");
    const secondProject = join(root, "second");
    mkdirSync(firstProject);
    mkdirSync(secondProject);
    const firstCanonical = realpathSync(firstProject);
    const secondCanonical = realpathSync(secondProject);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new McpService(database);
    const server = service.save({
      name: "Project CWD Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [resolve("tests/fixtures/mcp-cwd-server.mjs")],
      enabled: true,
    });
    try {
      await expect(service.connect(server.id, firstProject)).resolves.toMatchObject({ status: "connected" });
      await expect(service.callTool(server.id, "cwd", {}, firstProject)).resolves.toMatchObject({ content: [{ text: firstCanonical }] });
      expect(service.list(firstProject)[0]).toMatchObject({ status: "connected", toolCount: 1 });
      expect(service.list(secondProject)[0]).toMatchObject({ status: "disconnected", toolCount: 0 });
      await service.connectEnabled(secondProject);
      await expect(service.callTool(server.id, "cwd", {}, secondProject)).resolves.toMatchObject({ content: [{ text: secondCanonical }] });
      await expect(service.callTool(server.id, "cwd", {}, firstProject)).resolves.toMatchObject({ content: [{ text: firstCanonical }] });
      expect(service.list(firstProject)[0]).toMatchObject({ status: "connected", toolCount: 1 });
      expect(service.list(secondProject)[0]).toMatchObject({ status: "connected", toolCount: 1 });
      expect(service.tools(undefined, firstProject).map((tool) => tool.name)).toEqual(["cwd"]);
      expect(service.tools(undefined, secondProject).map((tool) => tool.name)).toEqual(["cwd"]);

      const firstTool = service.piTools(firstProject)[0];
      const secondTool = service.piTools(secondProject)[0];
      if (!firstTool || !secondTool) throw new Error("Expected Project-scoped MCP tools");
      const execute = (tool: typeof firstTool, callId: string) => (tool.execute as unknown as (id: string, params: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>)(callId, {}, undefined);
      await expect(execute(firstTool, "first-project")).resolves.toMatchObject({ content: [{ text: firstCanonical }] });
      await expect(execute(secondTool, "second-project")).resolves.toMatchObject({ content: [{ text: secondCanonical }] });
    } finally {
      await service.dispose();
      database.close();
    }
  });
});

async function handleMcpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  mcpServer: McpServer,
  transports: Map<string, StreamableHTTPServerTransport>,
): Promise<void> {
  if (request.url !== "/mcp") {
    response.writeHead(404).end();
    return;
  }
  const body = request.method === "POST" ? await readJsonBody(request) : undefined;
  const sessionId = typeof request.headers["mcp-session-id"] === "string" ? request.headers["mcp-session-id"] : undefined;
  let transport = sessionId ? transports.get(sessionId) : undefined;
  if (!transport && request.method === "POST" && isInitializeRequest(body)) {
    const created = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (id) => { if (created) transports.set(id, created); },
    });
    created.onclose = () => {
      if (created?.sessionId) transports.delete(created.sessionId);
    };
    await mcpServer.connect(created);
    transport = created;
  }
  if (!transport) {
    response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "A valid MCP session is required" }, id: null }));
    return;
  }
  await transport.handleRequest(request, response, body);
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) as unknown : undefined;
}
