import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelRuntime, SettingsManager } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { normalizePersistedMessages, PiAdapter } from "../../packages/pi-adapter";
import type { PiSessionUsage } from "../../src/shared/domain";

describe("Pi adapter integration", () => {
  it("normalizes persisted Pi tool calls/results for renderer history without leaking secrets", () => {
    const messages = normalizePersistedMessages([
      { role: "user", content: [{ type: "text", text: "Review the file" }], timestamp: 1_000 },
      {
        role: "assistant",
        content: [
          { type: "text", text: "I will inspect it. token=sk-test-secret-value" },
          { type: "toolCall", id: "call-1", name: "read", arguments: { path: "src/app.ts", apiKey: "sk-test-secret-value" } },
        ],
        timestamp: 2_000,
      },
      {
        role: "toolResult",
        toolCallId: "call-1",
        toolName: "read",
        content: [{ type: "text", text: "const ready = true; password=sk-test-secret-value" }],
        details: { apiKey: "sk-test-secret-value" },
        isError: false,
        timestamp: 3_000,
      },
    ]);
    expect(messages).toHaveLength(3);
    expect(messages[0]).toMatchObject({ role: "user", text: "Review the file" });
    expect(messages[1]).toMatchObject({ role: "assistant", text: "I will inspect it. token=[redacted]" });
    expect(messages[2]).toMatchObject({
      role: "tool",
      toolName: "read",
      toolCallId: "call-1",
      toolArgs: { path: "src/app.ts", apiKey: "[redacted]" },
      toolResult: {
        content: [{ type: "text", text: "const ready = true; password=[redacted]" }],
        details: { apiKey: "[redacted]" },
      },
      isError: false,
    });
    expect(JSON.stringify(messages)).not.toContain("sk-test-secret-value");
  });

  it("rejects persisted session references outside Pi's local sessions directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "zomi-pi-session-boundary-"));
    const cwd = join(root, "workspace");
    const piAgentDir = join(root, "pi-agent");
    const outsideFile = join(root, "outside.jsonl");
    const outsideDir = join(root, "outside-sessions");
    const escapedDir = join(piAgentDir, "sessions", "escaped");
    await Promise.all([mkdir(cwd), mkdir(join(piAgentDir, "sessions"), { recursive: true }), mkdir(outsideDir)]);
    await Promise.all([writeFile(outsideFile, "{}\n"), writeFile(join(outsideDir, "escaped.jsonl"), "{}\n")]);
    await symlink(outsideDir, escapedDir, process.platform === "win32" ? "junction" : "dir");
    const previousPiAgentDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = piAgentDir;
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    try {
      await expect(adapter.openSession({ threadId: "thread-session-boundary", cwd, sessionFile: outsideFile })).rejects.toThrow(/outside ZoMi's local session directory/);
      await expect(adapter.openSession({ threadId: "thread-session-symlink-escape", cwd, sessionFile: join(escapedDir, "escaped.jsonl") })).rejects.toThrow(/outside ZoMi's local session directory/);
    } finally {
      await adapter.dispose();
      if (previousPiAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousPiAgentDir;
      await rm(root, { recursive: true, force: true });
    }
  });

  it("restores permission outcomes from Pi tool-result metadata without exposing adapter markers", () => {
    const messages = normalizePersistedMessages([
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "call-cancelled", name: "bash", arguments: { command: "rm generated.txt" } }],
        timestamp: 2_000,
      },
      {
        role: "toolResult",
        toolCallId: "call-cancelled",
        toolName: "bash",
        content: [{ type: "text", text: "Permission request was cancelled" }],
        details: { _zomiPermissionOutcome: "cancelled" },
        isError: true,
        timestamp: 3_000,
      },
    ]);
    expect(messages).toMatchObject([{
      role: "tool",
      toolCallId: "call-cancelled",
      permissionOutcome: "cancelled",
      toolResult: {
        content: [{ type: "text", text: "Permission request was cancelled" }],
        details: {},
      },
      isError: true,
    }]);
    expect(JSON.stringify(messages)).not.toContain("_zomiPermissionOutcome");
  });

  it("does not infer a permission outcome from ordinary tool output", () => {
    const messages = normalizePersistedMessages([
      { role: "assistant", content: [{ type: "toolCall", id: "call-text", name: "bash", arguments: { command: "echo status" } }], timestamp: 2_000 },
      { role: "toolResult", toolCallId: "call-text", toolName: "bash", content: [{ type: "text", text: "[zomi-permission:denied] this is ordinary output" }], isError: true, timestamp: 3_000 },
    ]);
    expect(messages[0]).toMatchObject({ role: "tool", toolCallId: "call-text", permissionOutcome: undefined });
    expect((messages[0] as { toolResult?: unknown }).toolResult).toMatchObject({ content: [{ type: "text", text: "[zomi-permission:denied] this is ordinary output" }] });
  });

  it("uses the installed Pi SDK to create a persistent session without provider credentials", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-"));
    await writeFile(join(cwd, "AGENTS.md"), "# Test project rules\nPrefer small verified changes.\n");
    await mkdir(join(cwd, ".pi", "skills", "demo"), { recursive: true });
    await writeFile(join(cwd, ".pi", "skills", "demo", "SKILL.md"), "---\nname: demo\ndescription: A test skill\n---\nUse the test skill.\n");
    const events: unknown[] = [];
    const adapter = new PiAdapter({
      onEvent: (event) => events.push(event),
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    const opened = await adapter.openSession({ threadId: "thread-integration", cwd });
    expect(opened.sessionId).toBeTruthy();
    expect(opened.sessionFile).toBeTruthy();
    expect(opened.context.agentsFiles.some((file) => file.endsWith("AGENTS.md"))).toBe(true);
    expect(opened.context.skills.some((skill) => skill.name === "demo")).toBe(true);
    expect(opened.context.autoCompactionEnabled).toBe(true);
    expect(opened.thinking.available).toContain(opened.thinking.current);
    await expect(adapter.setThinkingLevel("thread-integration", opened.thinking.available[0] ?? "off")).resolves.toEqual(opened.thinking);
    expect(await adapter.listModels()).toBeInstanceOf(Array);
    await adapter.closeSession("thread-integration");
    expect(events).toHaveLength(0);
  });

  it("surfaces a warning when a persisted model id is no longer in Pi's catalog", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-model-fallback-"));
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    try {
    const opened = await adapter.openSession({
      threadId: "thread-model-fallback",
      cwd,
      provider: "provider-removed-from-pi",
      modelId: "model-removed-from-pi",
    });
    expect(opened.context.modelFallbackMessage).toContain("provider-removed-from-pi/model-removed-from-pi");
    expect(opened.context.activeModel).toBeUndefined();
    } finally {
      await adapter.dispose();
    }
  });

  it("clears a persisted-model warning after an explicit model recovery", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-model-recovery-"));
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    try {
      await adapter.openSession({
        threadId: "thread-model-recovery",
        cwd,
        provider: "provider-removed-from-pi",
        modelId: "model-removed-from-pi",
      });
      expect(adapter.getContext("thread-model-recovery").modelFallbackMessage).toContain("provider-removed-from-pi/model-removed-from-pi");

      await adapter.listModels();
      const runtime = await ((adapter as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      runtime.registerProvider("zomi-explicit-recovery-provider", {
        name: "ZoMi explicit recovery provider",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        apiKey: "zomi-explicit-recovery-test-key",
        authHeader: true,
        models: [{
          id: "zomi-explicit-recovery-model",
          name: "ZoMi explicit recovery model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await runtime.setRuntimeApiKey("zomi-explicit-recovery-provider", "zomi-explicit-recovery-test-key");

      await adapter.setModel("thread-model-recovery", "zomi-explicit-recovery-provider", "zomi-explicit-recovery-model");
      expect(adapter.getContext("thread-model-recovery")).toMatchObject({
        modelFallbackMessage: undefined,
        activeModel: { provider: "zomi-explicit-recovery-provider", id: "zomi-explicit-recovery-model" },
      });
    } finally {
      await adapter.dispose();
    }
  });

  it("lets Pi auth-aware restoration fall back when a saved model loses credentials", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-auth-model-fallback-"));
    const requests: Array<Record<string, unknown>> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-auth-model-fallback-test";
      const model = typeof body.model === "string" ? body.model : "zomi-auth-fallback-model";
      const sse = [
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "persisted model response" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: () => undefined,
        permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
      });
      await adapter.listModels();
      const runtime = await ((adapter as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      const register = (provider: string, modelId: string, name: string): void => {
        runtime.registerProvider(provider, {
          name,
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          authHeader: true,
          models: [{
            id: modelId,
            name,
            api: "openai-completions",
            baseUrl: "https://zomi.test.invalid/v1",
            reasoning: false,
            input: ["text"],
            contextWindow: 20_000,
            maxTokens: 1_000,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          }],
        });
      };
      register("zomi-saved-auth-provider", "zomi-saved-auth-model", "ZoMi saved-auth model");
      register("zomi-available-fallback-provider", "zomi-available-fallback-model", "ZoMi available fallback model");
      await runtime.setRuntimeApiKey("zomi-saved-auth-provider", "zomi-saved-auth-test-key");
      await runtime.setRuntimeApiKey("zomi-available-fallback-provider", "zomi-available-fallback-test-key");

      const first = await adapter.openSession({
        threadId: "thread-auth-model-fallback",
        cwd,
        provider: "zomi-saved-auth-provider",
        modelId: "zomi-saved-auth-model",
      });
      expect(first.context.activeModel).toEqual({ provider: "zomi-saved-auth-provider", id: "zomi-saved-auth-model" });
      await adapter.prompt("thread-auth-model-fallback", "Persist this model selection in the Pi session.");
      const sessionFile = first.sessionFile;
      if (!sessionFile) throw new Error("Expected Pi to persist the session file");
      await adapter.closeSession("thread-auth-model-fallback");

      await runtime.removeRuntimeApiKey("zomi-saved-auth-provider");
      const reopened = await adapter.openSession({
        threadId: "thread-auth-model-fallback",
        cwd,
        sessionFile,
        provider: "zomi-saved-auth-provider",
        modelId: "zomi-saved-auth-model",
      });
      expect(reopened.context.modelFallbackMessage).toContain("zomi-saved-auth-provider/zomi-saved-auth-model");
      expect(reopened.context.activeModel).toEqual({ provider: "zomi-available-fallback-provider", id: "zomi-available-fallback-model" });
      expect(requests).toHaveLength(1);
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("passes the live Goal context through Pi before_agent_start into the provider request", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-goal-hook-"));
    const requests: Array<Record<string, unknown>> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-context-test";
      const model = typeof body.model === "string" ? body.model : "deepseek-v4-flash";
      const sse = [
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "context received" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        apiKeyStore: {
          list: () => [{ provider: "deepseek", apiKey: "zomi-test-key-not-secret" }],
          save: () => undefined,
          remove: () => undefined,
        },
        onEvent: () => undefined,
        permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
      });
      await adapter.openSession({
        threadId: "thread-goal-hook",
        cwd,
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
        goalLedgerContext: "Goal Ledger objective: initial context should be replaced",
      });
      adapter.setGoalContext("thread-goal-hook", "Goal Ledger objective: updated live context");
      await adapter.prompt("thread-goal-hook", "Acknowledge the current Goal context.");

      expect(requests).toHaveLength(1);
      const messages = requests[0]?.messages;
      expect(Array.isArray(messages)).toBe(true);
      const systemMessage = (messages as Array<{ role?: string; content?: unknown }>).find((message) => message.role === "system" || message.role === "developer");
      expect(systemMessage?.content).toContain("Goal Ledger objective: updated live context");
      expect(systemMessage?.content).not.toContain("initial context should be replaced");
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("passes project AGENTS instructions and an expanded Pi Skill into the provider request", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-resources-request-"));
    await writeFile(join(cwd, "AGENTS.md"), "# Project rules\nAlways preserve ZOMI_AGENTS_PROVIDER_SENTINEL.\n");
    await mkdir(join(cwd, ".pi", "skills", "demo"), { recursive: true });
    await writeFile(
      join(cwd, ".pi", "skills", "demo", "SKILL.md"),
      "---\nname: demo\ndescription: Provider request integration test\n---\nFollow ZOMI_SKILL_PROVIDER_SENTINEL when this skill is invoked.\n",
    );
    const requests: Array<Record<string, unknown>> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-resource-request-test";
      const model = typeof body.model === "string" ? body.model : "deepseek-v4-flash";
      const sse = [
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "project resources received" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 3, total_tokens: 4 } },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        apiKeyStore: {
          list: () => [{ provider: "deepseek", apiKey: "zomi-test-key-not-secret" }],
          save: () => undefined,
          remove: () => undefined,
        },
        onEvent: () => undefined,
        permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
      });
      const opened = await adapter.openSession({
        threadId: "thread-resource-request",
        cwd,
        provider: "deepseek",
        modelId: "deepseek-v4-flash",
      });
      expect(opened.context.agentsFiles.some((file) => file.endsWith("AGENTS.md"))).toBe(true);
      expect(opened.context.skills.some((skill) => skill.name === "demo")).toBe(true);

      await adapter.prompt("thread-resource-request", "/skill:demo Apply the loaded project skill.");

      expect(requests).toHaveLength(1);
      const messages = requests[0]?.messages;
      expect(Array.isArray(messages)).toBe(true);
      const typedMessages = messages as Array<{ role?: string; content?: unknown }>;
      const systemMessage = typedMessages.find((message) => message.role === "system" || message.role === "developer");
      expect(systemMessage?.content).toContain("ZOMI_AGENTS_PROVIDER_SENTINEL");
      const userContent = typedMessages
        .filter((message) => message.role === "user")
        .map((message) => {
          if (typeof message.content === "string") return message.content;
          if (Array.isArray(message.content)) {
            return message.content.map((part) => {
              if (part && typeof part === "object" && "text" in part && typeof part.text === "string") return part.text;
              return JSON.stringify(part);
            }).join("\n");
          }
          return JSON.stringify(message.content);
        })
        .join("\n");
      expect(userContent).toContain('<skill name="demo"');
      expect(userContent).toContain("ZOMI_SKILL_PROVIDER_SENTINEL");
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("executes a provider-requested Pi write tool through the real workspace and permission boundary", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-tool-execution-"));
    const requests: Array<Record<string, unknown>> = [];
    const permissionRequests: Array<{ toolName: string; permissionKey: string }> = [];
    const events: Array<{ type?: string; toolName?: string; isError?: boolean; permissionOutcome?: string }> = [];
    const usageEvents: PiSessionUsage[] = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-tool-execution-test";
      const model = typeof body.model === "string" ? body.model : "zomi-tool-execution-model";
      const isInitialRequest = requests.length === 1;
      const chunks = isInitialRequest
        ? [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call-zomi-write", type: "function", function: { name: "write", arguments: JSON.stringify({ path: "provider-created.txt", content: "written by Pi\n" }) } }] }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
          ]
        : [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "write completed" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 24, completion_tokens: 3, total_tokens: 27 } },
          ];
      const sse = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: (event) => {
          if (event.type === "agent.usage.updated") usageEvents.push(event.usage);
          if (event.type === "agent.tool.completed") {
            events.push({ type: event.type, toolName: event.toolName, isError: event.isError, permissionOutcome: event.permissionOutcome });
          }
        },
        permissionGate: {
          profile: () => "agent",
          planMode: () => false,
          request: async (input) => {
            permissionRequests.push({ toolName: input.toolName, permissionKey: input.permissionKey });
            return true;
          },
        },
      });
      await adapter.listModels();
      const runtime = await ((adapter as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      const providerId = "zomi-provider-tool-execution";
      const modelId = "zomi-tool-execution-model";
      runtime.registerProvider(providerId, {
        name: "ZoMi provider tool execution test",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        authHeader: true,
        models: [{
          id: modelId,
          name: "ZoMi provider tool execution test model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await runtime.setRuntimeApiKey(providerId, "zomi-tool-execution-test-key");

      await adapter.openSession({ threadId: "thread-tool-execution", cwd, provider: providerId, modelId });
      await adapter.prompt("thread-tool-execution", "Create provider-created.txt with the requested content.");

      expect(await readFile(join(cwd, "provider-created.txt"), "utf8")).toBe("written by Pi\n");
      expect(requests).toHaveLength(2);
      const followUpMessages = requests[1]?.messages;
      expect(Array.isArray(followUpMessages)).toBe(true);
      const toolResult = (followUpMessages as Array<{ role?: string; tool_call_id?: string; content?: unknown }>)
        .find((message) => message.role === "tool" && message.tool_call_id === "call-zomi-write");
      expect(toolResult).toBeDefined();
      expect(JSON.stringify(toolResult)).toContain("provider-created.txt");
      expect(permissionRequests).toEqual([expect.objectContaining({ toolName: "write" })]);
      expect(events).toEqual([{ type: "agent.tool.completed", toolName: "write", isError: false, permissionOutcome: undefined }]);
      expect(usageEvents.at(-1)).toMatchObject({
        userMessages: 1,
        assistantMessages: 2,
        toolCalls: 1,
        toolResults: 1,
        tokens: { input: 36, output: 7, total: 43 },
        contextUsage: { contextWindow: 20_000 },
      });
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("executes provider-requested read, grep, and edit tools through Pi's real loop", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-read-search-edit-"));
    await writeFile(join(cwd, "notes.txt"), "needle\nbefore\n");
    const requests: Array<Record<string, unknown>> = [];
    const permissionRequests: Array<{ toolName: string; permissionKey: string }> = [];
    const completedTools: Array<{ toolName: string; isError: boolean }> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-read-search-edit-test";
      const model = typeof body.model === "string" ? body.model : "zomi-read-search-edit-model";
      const toolCalls = [
        { id: "call-zomi-read", name: "read", arguments: JSON.stringify({ path: "notes.txt" }) },
        { id: "call-zomi-grep", name: "grep", arguments: JSON.stringify({ pattern: "needle", path: "notes.txt", literal: true }) },
        { id: "call-zomi-edit", name: "edit", arguments: JSON.stringify({ path: "notes.txt", edits: [{ oldText: "before", newText: "after" }] }) },
      ];
      const requestedTool = toolCalls[requests.length - 1];
      const chunks = requestedTool
        ? [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: requestedTool.id, type: "function", function: { name: requestedTool.name, arguments: requestedTool.arguments } }] }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
          ]
        : [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "read, search, and edit completed" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 48, completion_tokens: 6, total_tokens: 54 } },
          ];
      const sse = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: (event) => {
          if (event.type === "agent.tool.completed") completedTools.push({ toolName: event.toolName, isError: event.isError });
        },
        permissionGate: {
          profile: () => "agent",
          planMode: () => false,
          request: async (input) => {
            permissionRequests.push({ toolName: input.toolName, permissionKey: input.permissionKey });
            return true;
          },
        },
      });
      await adapter.listModels();
      const runtime = await ((adapter as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      const providerId = "zomi-provider-read-search-edit";
      const modelId = "zomi-read-search-edit-model";
      runtime.registerProvider(providerId, {
        name: "ZoMi provider read search edit test",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        authHeader: true,
        models: [{
          id: modelId,
          name: "ZoMi provider read search edit test model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await runtime.setRuntimeApiKey(providerId, "zomi-read-search-edit-test-key");

      await adapter.openSession({ threadId: "thread-read-search-edit", cwd, provider: providerId, modelId });
      await adapter.prompt("thread-read-search-edit", "Read notes.txt, search for needle, and replace before with after.");

      expect(await readFile(join(cwd, "notes.txt"), "utf8")).toBe("needle\nafter\n");
      expect(requests).toHaveLength(4);
      for (const [index, toolCallId] of ["call-zomi-read", "call-zomi-grep", "call-zomi-edit"].entries()) {
        const messages = requests[index + 1]?.messages;
        expect(Array.isArray(messages)).toBe(true);
        expect((messages as Array<{ role?: string; tool_call_id?: string }>).some((message) => message.role === "tool" && message.tool_call_id === toolCallId)).toBe(true);
      }
      expect(permissionRequests).toEqual([expect.objectContaining({ toolName: "edit" })]);
      expect(completedTools).toEqual([
        { toolName: "read", isError: false },
        { toolName: "grep", isError: false },
        { toolName: "edit", isError: false },
      ]);
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("keeps Agent running through agent_end until Pi reports agent_settled", () => {
    const events: Array<{ type: string; threadId?: string; status?: string; message?: string }> = [];
    const adapter = new PiAdapter({
      onEvent: (event) => {
        if (event.type === "agent.status") events.push(event);
      },
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    type AdapterEventHandler = (threadId: string, event: { type: "agent_start" } | { type: "agent_end"; messages: unknown[]; willRetry: boolean } | { type: "agent_settled" }) => void;
    const handleEvent = (adapter as unknown as { handleEvent: AdapterEventHandler }).handleEvent.bind(adapter);
    handleEvent("thread-lifecycle", { type: "agent_start" });
    handleEvent("thread-lifecycle", { type: "agent_end", messages: [], willRetry: true });
    expect(events).toEqual([{ type: "agent.status", threadId: "thread-lifecycle", status: "running" }]);
    handleEvent("thread-lifecycle", { type: "agent_settled" });
    expect(events).toEqual([
      { type: "agent.status", threadId: "thread-lifecycle", status: "running" },
      { type: "agent.status", threadId: "thread-lifecycle", status: "idle" },
    ]);
  });

  it("uses Pi's public follow-up prompt option while a session is streaming", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-follow-up-"));
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.openSession({ threadId: "thread-follow-up", cwd });
    type PromptSpySession = { isStreaming: boolean; prompt: (...args: unknown[]) => Promise<void>; steer: (...args: unknown[]) => Promise<void> };
    const session = (adapter as unknown as { sessions: Map<string, { session: PromptSpySession }> }).sessions.get("thread-follow-up")?.session;
    if (!session) throw new Error("Expected the real Pi session to be open");
    const calls: unknown[][] = [];
    session.prompt = async (...args: unknown[]) => { calls.push(args); };
    Object.defineProperty(session, "isStreaming", { configurable: true, value: true });
    await adapter.prompt("thread-follow-up", "queue this request");
    expect(calls[0]).toEqual(["queue this request", { images: undefined, streamingBehavior: "followUp" }]);
    Object.defineProperty(session, "isStreaming", { configurable: true, value: false });
    await adapter.prompt("thread-follow-up", "send this request now");
    expect(calls[1]).toEqual(["send this request now", undefined]);
    const steerCalls: unknown[][] = [];
    session.steer = async (...args: unknown[]) => { steerCalls.push(args); };
    Object.defineProperty(session, "isStreaming", { configurable: true, value: true });
    await adapter.steer("thread-follow-up", "interrupt with this instruction");
    expect(steerCalls).toEqual([["interrupt with this instruction", undefined]]);
    await adapter.dispose();
  });

  it("rejects an Agent operation that carries a stale Pi session owner", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-session-owner-"));
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    try {
      const first = await adapter.openSession({ threadId: "thread-session-owner", cwd });
      const replacement = await adapter.openSession({ threadId: "thread-session-owner", cwd });
      expect(replacement.sessionId).not.toBe(first.sessionId);
      await expect(adapter.prompt("thread-session-owner", "must not reach the replacement", undefined, first.sessionId)).rejects.toThrow(/session changed/);
    } finally {
      await adapter.dispose();
    }
  });

  it("reports a final Pi provider error only after the Agent session settles", () => {
    const events: Array<{ type: string; threadId?: string; status?: string; message?: string }> = [];
    const adapter = new PiAdapter({
      onEvent: (event) => {
        if (event.type === "agent.status") events.push(event);
      },
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    type AdapterEventHandler = (threadId: string, event: { type: "agent_start" } | { type: "agent_end"; messages: unknown[]; willRetry: boolean } | { type: "agent_settled" }) => void;
    const handleEvent = (adapter as unknown as { handleEvent: AdapterEventHandler }).handleEvent.bind(adapter);
    handleEvent("thread-provider-error", { type: "agent_start" });
    handleEvent("thread-provider-error", {
      type: "agent_end",
      willRetry: false,
      messages: [{ role: "assistant", stopReason: "error", errorMessage: "Provider failed: token=sk-test-secret-value" }],
    });
    expect(events).toEqual([{ type: "agent.status", threadId: "thread-provider-error", status: "running" }]);
    handleEvent("thread-provider-error", { type: "agent_settled" });
    expect(events).toEqual([
      { type: "agent.status", threadId: "thread-provider-error", status: "running" },
      { type: "agent.status", threadId: "thread-provider-error", status: "error", message: "Provider failed: token=[redacted]" },
    ]);
  });

  it("rejects image attachments at the adapter boundary when the active model is not image-capable", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-image-gate-"));
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    await adapter.openSession({ threadId: "thread-image-gate", cwd });
    await expect(adapter.prompt("thread-image-gate", "describe", [{ type: "image", data: "aGVsbG8=", mimeType: "image/png" }])).rejects.toThrow(/does not advertise image input/);
    await adapter.dispose();
  });

  it("routes custom MCP tool calls through the Pi permission extension gate", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-mcp-permission-"));
    const requests: Array<{ toolName: string; permissionKey: string }> = [];
    const events: unknown[] = [];
    let approved = false;
    const adapter = new PiAdapter({
      onEvent: (event) => events.push(event),
      permissionGate: {
        profile: () => "agent",
        planMode: () => false,
        request: async (input) => {
          requests.push({ toolName: input.toolName, permissionKey: input.permissionKey });
          return approved;
        },
      },
    });
    await adapter.openSession({ threadId: "thread-mcp-permission", cwd });
    type ToolCallProbe = (threadId: string, event: { toolCallId?: string; toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
    const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
    await expect(handleToolCall("thread-mcp-permission", { toolCallId: "call-denied", toolName: "mcp__server__mutate", input: { value: "test" } })).resolves.toMatchObject({ block: true, reason: "Permission denied by user" });
    expect(requests[0]).toMatchObject({ toolName: "mcp__server__mutate" });
    expect(requests[0]?.permissionKey).toContain("mcp__server__mutate:mcp");
    type AdapterEventHandler = (threadId: string, event: { type: "tool_execution_end"; toolCallId: string; toolName: string; result: unknown; isError: boolean }) => void;
    const handleEvent = (adapter as unknown as { handleEvent: AdapterEventHandler }).handleEvent.bind(adapter);
    handleEvent("thread-mcp-permission", { type: "tool_execution_end", toolCallId: "call-denied", toolName: "mcp__server__mutate", result: { content: [{ type: "text", text: "Permission denied by user" }] }, isError: true });
    expect(events).toContainEqual(expect.objectContaining({ type: "agent.tool.completed", toolCallId: "call-denied", permissionOutcome: "denied" }));
    approved = true;
    await expect(handleToolCall("thread-mcp-permission", { toolName: "mcp__server__mutate", input: { value: "test" } })).resolves.toEqual({});
    await adapter.dispose();
  });

  it("blocks structured Pi tool paths that resolve through a symlink outside the workspace", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-symlink-boundary-"));
    const outside = await mkdtemp(join(tmpdir(), "zomi-pi-outside-"));
    await writeFile(join(outside, "secret.txt"), "outside");
    const link = join(cwd, "linked");
    await symlink(outside, link, process.platform === "win32" ? "junction" : "dir");
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "full-access",
        planMode: () => false,
        request: async () => true,
      },
    });
    await adapter.openSession({ threadId: "thread-symlink-boundary", cwd });
    type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
    const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
    for (const toolName of ["read", "write", "edit", "grep", "find", "ls"]) {
      await expect(handleToolCall("thread-symlink-boundary", { toolName, input: { path: "linked/secret.txt" } })).resolves.toMatchObject({
        block: true,
        reason: "Tool path resolves outside the active workspace boundary",
      });
    }
    await expect(handleToolCall("thread-symlink-boundary", {
      toolName: "write",
      input: { path: "linked/new-file.txt", content: "must not cross the boundary" },
    })).resolves.toMatchObject({
      block: true,
      reason: "Tool path resolves outside the active workspace boundary",
    });
    await adapter.dispose();
  });

  it("blocks an already-open session after its Project root is replaced", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-root-replacement-"));
    const outside = await mkdtemp(join(tmpdir(), "zomi-pi-root-replacement-outside-"));
    const canonicalCwd = await realpath(cwd);
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "full-access",
        planMode: () => false,
        workspacePath: () => realpathSync(cwd),
        request: async () => true,
      },
    });
    await adapter.openSession({ threadId: "thread-root-replacement", cwd: canonicalCwd });
    await rm(cwd, { recursive: true, force: true });
    await symlink(outside, cwd, process.platform === "win32" ? "junction" : "dir");

    type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
    const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
    await expect(handleToolCall("thread-root-replacement", { toolName: "read", input: { path: "notes.txt" } })).resolves.toMatchObject({
      block: true,
      reason: "Project workspace changed; re-select the workspace",
    });
    await adapter.dispose();
  });

  it("approval-gates a bash command that reaches an external file through a workspace symlink", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-bash-symlink-"));
    const outside = await mkdtemp(join(tmpdir(), "zomi-pi-bash-outside-"));
    await writeFile(join(outside, "secret.txt"), "outside");
    await symlink(outside, join(cwd, "linked"), process.platform === "win32" ? "junction" : "dir");
    const requests: string[] = [];
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "agent",
        planMode: () => false,
        request: async (input) => {
          requests.push(input.reason);
          return true;
        },
      },
    });
    await adapter.openSession({ threadId: "thread-bash-symlink", cwd });
    type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
    const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
    await expect(handleToolCall("thread-bash-symlink", { toolName: "bash", input: { command: "cat linked/secret.txt" } })).resolves.toEqual({});
    expect(requests).toContain("This command references a path outside the active workspace");
    await expect(handleToolCall("thread-bash-symlink", {
      toolName: "bash",
      input: { command: 'cat "$ZOMI_EXTERNAL/secret.txt"' },
    })).resolves.toEqual({});
    await expect(handleToolCall("thread-bash-symlink", {
      toolName: "bash",
      input: { command: 'type "%ZOMI_EXTERNAL%\\secret.txt"' },
    })).resolves.toEqual({});
    expect(requests.filter((reason) => reason === "This command references a path outside the active workspace")).toHaveLength(3);
    await adapter.dispose();
  });

  it("approval-gates script interpreter shell modes before Pi executes them", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-interpreter-policy-"));
    const requests: string[] = [];
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: {
        profile: () => "agent",
        planMode: () => false,
        request: async (input) => {
          requests.push(input.reason);
          return false;
        },
      },
    });
    await adapter.openSession({ threadId: "thread-interpreter-policy", cwd });
    type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
    const handleToolCall = (adapter as unknown as { handleToolCall: ToolCallProbe }).handleToolCall.bind(adapter);
    await expect(handleToolCall("thread-interpreter-policy", {
      toolName: "bash",
      input: { command: "node -e \"require('fs').writeFileSync('generated.txt', 'blocked')\"" },
    })).resolves.toMatchObject({ block: true, reason: "Permission denied by user" });
    expect(requests).toContain("Agent profile requires approval for this operation");
    await expect(handleToolCall("thread-interpreter-policy", { toolName: "bash", input: { command: "node --version" } })).resolves.toEqual({});
    await adapter.dispose();
  });

  it("surfaces Pi compaction lifecycle and real failure details", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-compaction-"));
    const events: Array<{ type: string; errorMessage?: string }> = [];
    const adapter = new PiAdapter({
      onEvent: (event) => {
        if (event.type === "agent.compaction.started" || event.type === "agent.compaction.completed") events.push(event);
      },
      permissionGate: {
        profile: () => "read-only",
        planMode: () => false,
        request: async () => false,
      },
    });
    await adapter.openSession({ threadId: "thread-compaction", cwd });
    await expect(adapter.compact("thread-compaction", "Preserve the durable Goal context")).rejects.toThrow();
    expect(events[0]).toMatchObject({ type: "agent.compaction.started" });
    expect(events[1]).toMatchObject({ type: "agent.compaction.completed" });
    expect(events[1]?.errorMessage).toContain("Compaction failed");
    await adapter.dispose();
  });

  it("runs Pi threshold auto-compaction and preserves live Goal context", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-auto-compaction-"));
    const requests: Array<Record<string, unknown>> = [];
    const events: Array<{ type: string; reason?: string; aborted?: boolean; errorMessage?: string }> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-auto-compaction-test";
      const model = typeof body.model === "string" ? body.model : "zomi-small-context";
      const isFirstRequest = requests.length === 1;
      const text = isFirstRequest ? "agent response" : "durable compaction summary";
      const usage = isFirstRequest
        ? { prompt_tokens: 19_000, completion_tokens: 500, total_tokens: 19_500 }
        : { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 };
      const sse = [
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: (event) => {
          if (event.type === "agent.compaction.started" || event.type === "agent.compaction.completed") events.push(event);
        },
        permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
      });
      await adapter.openSession({
        threadId: "thread-auto-compaction",
        cwd,
        goalLedgerContext: "Goal Ledger objective: initial context must be replaced",
      });
      type SessionProbe = {
        modelRuntime: ModelRuntime;
        settingsManager: SettingsManager;
        setModel(model: unknown): Promise<void>;
      };
      const session = (adapter as unknown as { sessions: Map<string, { session: SessionProbe }> }).sessions.get("thread-auto-compaction")?.session;
      if (!session) throw new Error("Expected the real Pi AgentSession to be open");

      const providerId = "zomi-test-compaction";
      const registration: Parameters<ModelRuntime["registerProvider"]>[1] = {
        name: "ZoMi test compaction provider",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        apiKey: "zomi-compaction-test-key",
        authHeader: true,
        models: [{
          id: "zomi-small-context",
          name: "ZoMi small-context compaction test",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 20_000,
          maxTokens: 1_000,
        }],
      };
      session.modelRuntime.registerProvider(providerId, registration);
      const model = session.modelRuntime.getModel(providerId, "zomi-small-context");
      if (!model) throw new Error("Expected the test model to be registered in Pi");
      await session.setModel(model);
      session.settingsManager.applyOverrides({ compaction: { enabled: true, reserveTokens: 1_000, keepRecentTokens: 1 } });

      adapter.setGoalContext("thread-auto-compaction", "Goal Ledger objective: live context before compaction");
      await adapter.prompt("thread-auto-compaction", "Preserve this durable context while processing the request. ".repeat(120));
      adapter.setGoalContext("thread-auto-compaction", "Goal Ledger objective: live context after compaction");
      await adapter.prompt("thread-auto-compaction", "Continue using the durable Goal Ledger after compaction.");

      expect(requests).toHaveLength(3);
      expect(events).toEqual([
        { type: "agent.compaction.started", threadId: "thread-auto-compaction", reason: "threshold" },
        { type: "agent.compaction.completed", threadId: "thread-auto-compaction", reason: "threshold", aborted: false, errorMessage: undefined },
      ]);
      const followUpMessages = requests[2]?.messages;
      expect(Array.isArray(followUpMessages)).toBe(true);
      const followUpSystemMessage = (followUpMessages as Array<{ role?: string; content?: unknown }>).find((message) => message.role === "system" || message.role === "developer");
      expect(followUpSystemMessage?.content).toContain("Goal Ledger objective: live context after compaction");
      expect(followUpSystemMessage?.content).not.toContain("live context before compaction");
      expect(followUpSystemMessage?.content).not.toContain("initial context must be replaced");
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("runs successful manual Pi compaction through the public session API", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "zomi-pi-manual-compaction-"));
    const requests: Array<Record<string, unknown>> = [];
    const events: Array<{ type: string; reason?: string; aborted?: boolean; errorMessage?: string }> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-manual-compaction-test";
      const model = typeof body.model === "string" ? body.model : "zomi-manual-context";
      const text = requests.length === 1 ? "agent response before manual compaction" : "durable manual compaction summary";
      const usage = requests.length === 1
        ? { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 }
        : { prompt_tokens: 32, completion_tokens: 16, total_tokens: 48 };
      const sse = [
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] },
        { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: (event) => {
          if (event.type === "agent.compaction.started" || event.type === "agent.compaction.completed") events.push(event);
        },
        permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
      });
      await adapter.openSession({ threadId: "thread-manual-compaction", cwd });
      type SessionProbe = {
        modelRuntime: ModelRuntime;
        settingsManager: SettingsManager;
        setModel(model: unknown): Promise<void>;
      };
      const session = (adapter as unknown as { sessions: Map<string, { session: SessionProbe }> }).sessions.get("thread-manual-compaction")?.session;
      if (!session) throw new Error("Expected the real Pi AgentSession to be open");

      const providerId = "zomi-test-manual-compaction";
      session.modelRuntime.registerProvider(providerId, {
        name: "ZoMi test manual compaction provider",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        apiKey: "zomi-manual-compaction-test-key",
        authHeader: true,
        models: [{
          id: "zomi-manual-context",
          name: "ZoMi manual compaction test model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 20_000,
          maxTokens: 1_000,
        }],
      });
      const model = session.modelRuntime.getModel(providerId, "zomi-manual-context");
      if (!model) throw new Error("Expected the test model to be registered in Pi");
      await session.setModel(model);
      session.settingsManager.applyOverrides({ compaction: { enabled: true, reserveTokens: 1_000, keepRecentTokens: 1 } });

      await adapter.prompt("thread-manual-compaction", "Preserve this durable context before manual compaction. ".repeat(120));
      await adapter.compact("thread-manual-compaction", "Keep the current Goal Ledger context and recent decisions.");

      expect(requests).toHaveLength(2);
      expect(events).toEqual([
        { type: "agent.compaction.started", threadId: "thread-manual-compaction", reason: "manual" },
        { type: "agent.compaction.completed", threadId: "thread-manual-compaction", reason: "manual", aborted: false, errorMessage: undefined },
      ]);
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("restores a locally saved API key through Pi's runtime overlay after adapter restart", async () => {
    const stored = new Map<string, string>();
    const apiKeyStore = {
      list: () => [...stored].map(([provider, apiKey]) => ({ provider, apiKey })),
      save: (provider: string, apiKey: string) => { stored.set(provider, apiKey); },
      remove: (provider: string) => { stored.delete(provider); },
    };
    const adapterOptions = {
      apiKeyStore,
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only" as const, planMode: () => false, request: async () => false },
    };
    const first = new PiAdapter(adapterOptions);
    await first.setApiKey("deepseek", "local-test-value");
    expect(await first.listAuth()).toContainEqual({ providerId: "deepseek", type: "api_key" });
    await first.dispose();

    const restarted = new PiAdapter(adapterOptions);
    expect(await restarted.listAuth()).toContainEqual({ providerId: "deepseek", type: "api_key" });
    await restarted.removeAuth("deepseek");
    expect(stored.has("deepseek")).toBe(false);
    expect(await restarted.listAuth()).not.toContainEqual({ providerId: "deepseek", type: "api_key" });
    await restarted.dispose();
  });

  it("preserves a previous local overlay when Pi API-key login fails", async () => {
    const stored = new Map<string, string>([["deepseek", "previous-local-value"]]);
    const apiKeyStore = {
      list: () => [...stored].map(([provider, apiKey]) => ({ provider, apiKey })),
      save: (provider: string, apiKey: string) => { stored.set(provider, apiKey); },
      remove: (provider: string) => { stored.delete(provider); },
    };
    const adapter = new PiAdapter({
      apiKeyStore,
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.listModels();
    const runtime = await ((adapter as unknown as { runtimePromise?: Promise<{ login: (...args: unknown[]) => Promise<unknown> }> }).runtimePromise ?? Promise.reject(new Error("Expected Pi runtime")));
    const originalLogin = runtime.login;
    runtime.login = async () => { throw new Error("Pi API-key login failed"); };
    try {
      await expect(adapter.setApiKey("deepseek", "replacement-local-value")).rejects.toThrow("Pi API-key login failed");
      expect(stored.get("deepseek")).toBe("previous-local-value");
      expect(await adapter.listAuth()).toContainEqual({ providerId: "deepseek", type: "api_key" });
    } finally {
      runtime.login = originalLogin;
      await adapter.dispose();
    }
  });

  it("refuses API-key replacement when Pi owns an OAuth credential", async () => {
    const stored = new Map<string, string>([["deepseek", "legacy-local-overlay"]]);
    const apiKeyStore = {
      list: () => [...stored].map(([provider, apiKey]) => ({ provider, apiKey })),
      save: (provider: string, apiKey: string) => { stored.set(provider, apiKey); },
      remove: (provider: string) => { stored.delete(provider); },
    };
    const adapter = new PiAdapter({
      apiKeyStore,
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.listModels();
    const runtime = await ((adapter as unknown as {
      runtimePromise?: Promise<{
        login: (...args: unknown[]) => Promise<unknown>;
        listCredentials: () => Promise<readonly { providerId: string; type: "api_key" | "oauth" }[]>;
      }>;
    }).runtimePromise ?? Promise.reject(new Error("Expected Pi runtime")));
    const originalListCredentials = runtime.listCredentials;
    const originalLogin = runtime.login;
    let loginCalled = false;
    runtime.listCredentials = async () => [{ providerId: "deepseek", type: "oauth" }];
    runtime.login = async (...args: unknown[]) => {
      loginCalled = true;
      return originalLogin.apply(runtime, args);
    };
    try {
      await expect(adapter.setApiKey("deepseek", "replacement-value")).rejects.toThrow("Remove the existing Pi OAuth credential before replacing it with an API key");
      expect(loginCalled).toBe(false);
      expect(stored.get("deepseek")).toBe("legacy-local-overlay");
    } finally {
      runtime.listCredentials = originalListCredentials;
      runtime.login = originalLogin;
      await adapter.dispose();
    }
  });

  it("rolls Pi credentials back when API-key login persists before reporting failure", async () => {
    const stored = new Map<string, string>([["deepseek", "previous-persisted-value"]]);
    const apiKeyStore = {
      list: () => [...stored].map(([provider, apiKey]) => ({ provider, apiKey })),
      save: (provider: string, apiKey: string) => { stored.set(provider, apiKey); },
      remove: (provider: string) => { stored.delete(provider); },
    };
    const adapter = new PiAdapter({
      apiKeyStore,
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.listModels();
    const runtime = await ((adapter as unknown as {
      runtimePromise?: Promise<{
        login: (...args: unknown[]) => Promise<unknown>;
        getModels: (provider: string) => Array<{ id: string }>;
        getModel: (provider: string, modelId: string) => unknown;
        getAuth: (model: unknown) => Promise<{ auth?: { apiKey?: string } } | undefined>;
      }>;
    }).runtimePromise ?? Promise.reject(new Error("Expected Pi runtime")));
    const originalLogin = runtime.login;
    let loginCalls = 0;
    runtime.login = async (...args: unknown[]) => {
      const result = await originalLogin.apply(runtime, args);
      loginCalls += 1;
      if (loginCalls === 1) throw new Error("Pi credential synchronization failed after persistence");
      return result;
    };
    try {
      await expect(adapter.setApiKey("deepseek", "replacement-persisted-value")).rejects.toThrow("Pi credential synchronization failed after persistence");
      expect(loginCalls).toBe(2);
      expect(stored.get("deepseek")).toBe("previous-persisted-value");
      const modelId = runtime.getModels("deepseek")[0]?.id;
      if (!modelId) throw new Error("Expected an installed DeepSeek model");
      const model = runtime.getModel("deepseek", modelId);
      expect((await runtime.getAuth(model))?.auth?.apiKey).toBe("previous-persisted-value");
    } finally {
      runtime.login = originalLogin;
      await adapter.removeAuth("deepseek").catch(() => undefined);
      await adapter.dispose();
    }
  });

  it("preserves a Pi-owned API key when replacement login fails after persistence", async () => {
    const piAgentDir = await mkdtemp(join(tmpdir(), "zomi-pi-auth-rollback-"));
    const previousPiAgentDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = piAgentDir;
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    try {
      await adapter.listModels();
      const runtime = await ((adapter as unknown as {
        runtimePromise?: Promise<{
          login: (...args: unknown[]) => Promise<unknown>;
          getAuth: (provider: string) => Promise<{ auth?: { apiKey?: string } } | undefined>;
          listCredentials: () => Promise<readonly { providerId: string; type: "api_key" | "oauth" }[]>;
        }>;
      }).runtimePromise ?? Promise.reject(new Error("Expected Pi runtime")));
      await runtime.login("deepseek", "api_key", {
        prompt: async () => "previous-pi-owned-value",
        notify: () => undefined,
      });
      expect((await runtime.getAuth("deepseek"))?.auth?.apiKey).toBe("previous-pi-owned-value");
      const originalLogin = runtime.login;
      let loginCalls = 0;
      runtime.login = async (...args: unknown[]) => {
        const result = await originalLogin.apply(runtime, args);
        loginCalls += 1;
        if (loginCalls === 1) throw new Error("Pi-owned credential synchronization failed after persistence");
        return result;
      };
      try {
        await expect(adapter.setApiKey("deepseek", "replacement-pi-owned-value")).rejects.toThrow("Pi-owned credential synchronization failed after persistence");
        expect(loginCalls).toBe(2);
        expect((await runtime.getAuth("deepseek"))?.auth?.apiKey).toBe("previous-pi-owned-value");
        expect(await runtime.listCredentials()).toContainEqual({ providerId: "deepseek", type: "api_key" });
      } finally {
        runtime.login = originalLogin;
      }
    } finally {
      await adapter.removeAuth("deepseek").catch(() => undefined);
      await adapter.dispose();
      if (previousPiAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousPiAgentDir;
    }
  });

  it("restores a previous local overlay when cleanup after Pi login partially fails", async () => {
    const stored = new Map<string, string>([["deepseek", "previous-local-value"]]);
    let failNextRemove = true;
    const apiKeyStore = {
      list: () => [...stored].map(([provider, apiKey]) => ({ provider, apiKey })),
      save: (provider: string, apiKey: string) => { stored.set(provider, apiKey); },
      remove: (provider: string) => {
        stored.delete(provider);
        if (failNextRemove) {
          failNextRemove = false;
          throw new Error("local credential cleanup failed");
        }
      },
    };
    const adapter = new PiAdapter({
      apiKeyStore,
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    try {
      await expect(adapter.setApiKey("deepseek", "replacement-local-value")).rejects.toThrow("local credential cleanup failed");
      expect(stored.get("deepseek")).toBe("previous-local-value");
      expect(await adapter.listAuth()).toContainEqual({ providerId: "deepseek", type: "api_key" });
      const runtime = await ((adapter as unknown as { runtimePromise?: Promise<{ getModels: (provider: string) => Array<{ id: string }>; getModel: (provider: string, modelId: string) => unknown; getAuth: (model: unknown) => Promise<{ auth?: { apiKey?: string } } | undefined> }> }).runtimePromise ?? Promise.reject(new Error("Expected Pi runtime")));
      const modelId = runtime.getModels("deepseek")[0]?.id;
      if (!modelId) throw new Error("Expected an installed DeepSeek model");
      const model = runtime.getModel("deepseek", modelId);
      expect(model).toBeTruthy();
      expect((await runtime.getAuth(model))?.auth?.apiKey).toBe("previous-local-value");
    } finally {
      await adapter.removeAuth("deepseek").catch(() => undefined);
      await adapter.dispose();
    }
  });
});
