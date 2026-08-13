import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { AppDatabase } from "../../src/main/persistence/database";
import { WebSearchService } from "../../src/main/services/web-search-service";
import { PiAdapter } from "../../packages/pi-adapter";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Web Search application adapter", () => {
  it("stores a local encrypted key and maps Brave results without exposing unsafe URLs", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const codec = {
      isAvailable: () => true,
      encrypt: (value: string) => "cipher:" + value,
      decrypt: (value: string) => value.replace(/^cipher:/, ""),
    };
    let requestUrl = "";
    const service = new WebSearchService(database, {
      codec,
      fetch: async (input) => {
        requestUrl = String(input);
        return new Response(JSON.stringify({ web: { results: [
          { title: "Safe result", url: "https://example.com/docs", description: "api_key=sk-test-secret-value" },
          { title: "Unsafe result", url: "javascript:alert(1)", description: "ignore" },
          { title: "Credential URL", url: "https://example.com/?api_key=sk-test-secret-value", description: "ignore" },
        ] } }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    expect(database.getJsonSetting("web_search")).toEqual({ enabled: true, provider: "brave", encryptedApiKey: "cipher:local-search-key" });
    await expect(service.search("hello world")).resolves.toEqual([{ title: "Safe result", url: "https://example.com/docs", snippet: "api_key=[redacted]", attribution: "Brave Search" }]);
    expect(requestUrl).toContain("q=hello%20world");
    database.close();
  });

  it("surfaces a real provider HTTP failure", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-error-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => value, decrypt: (value) => value },
      fetch: async () => new Response("upstream failure", { status: 503 }),
    });
    service.save({ enabled: true, provider: "tavily", apiKey: "local-search-key" });
    await expect(service.search("failure")).rejects.toThrow("Tavily returned HTTP 503");
    database.close();
  });

  it("normalizes AbortError timeouts across fetch runtimes", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-timeout-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => value, decrypt: (value) => value },
      fetch: async () => {
        const error = new Error("request aborted by undici");
        error.name = "AbortError";
        throw error;
      },
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    await expect(service.search("timeout")).rejects.toThrow("Web Search request timed out after 20 seconds");
    database.close();
  });

  it("validates queries and bounds untrusted provider result payloads", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-bounds-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => value, decrypt: (value) => value },
      fetch: async () => new Response(JSON.stringify({ web: { results: Array.from({ length: 20 }, (_, index) => ({
        title: index === 0 ? "  " + "T".repeat(800) + "  " : "Result " + index,
        url: "https://example.com/result-" + index,
        description: "D".repeat(6_000),
      })) } }), { status: 200 }),
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    await expect(service.search("   ")).rejects.toThrow("Search query is required");
    await expect(service.search("q".repeat(1_001))).rejects.toThrow("1,000 characters or fewer");
    const results = await service.search("bounded");
    expect(results).toHaveLength(8);
    expect(results[0]?.title).toHaveLength(500);
    expect(results[0]?.snippet).toHaveLength(4_000);
    database.close();
  });

  it("fails safely on malformed provider result shapes", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-malformed-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => value, decrypt: (value) => value },
      fetch: async (input) => new Response(String(input).includes("brave")
        ? JSON.stringify({ web: { results: [null, "bad item", { title: "Valid", url: "https://example.com/valid", description: "ok" }] } })
        : JSON.stringify({ results: [null, 42, { title: "Valid", url: "https://example.com/valid", content: "ok" }] }), { status: 200 }),
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    await expect(service.search("malformed")).resolves.toEqual([{ title: "Valid", url: "https://example.com/valid", snippet: "ok", attribution: "Brave Search" }]);
    service.remove();
    service.save({ enabled: true, provider: "tavily", apiKey: "local-search-key" });
    await expect(service.search("malformed")).resolves.toEqual([{ title: "Valid", url: "https://example.com/valid", snippet: "ok", attribution: "Tavily" }]);
    database.close();
  });

  it("removes the encrypted key and disables the provider", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-remove-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => "cipher:" + value, decrypt: (value) => value.replace(/^cipher:/, "") },
    });
    service.save({ enabled: true, provider: "brave", apiKey: "remove-me" });
    expect(service.getConfig()).toEqual({ enabled: true, provider: "brave", configured: true });
    expect(service.remove()).toEqual({ enabled: false, provider: undefined, configured: false });
    expect(database.getJsonSetting("web_search")).toBeUndefined();
    database.close();
  });

  it("registers the configured search tool in a real Pi session", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-pi-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => "cipher:" + value, decrypt: (value) => value.replace(/^cipher:/, "") },
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    const adapter = new PiAdapter({
      onEvent: () => undefined,
      permissionGate: { profile: () => "read-only", planMode: () => false, request: async () => false },
    });
    await adapter.openSession({ threadId: "search-tool-thread", cwd: root, customTools: service.piTools() });
    expect(adapter.getActiveToolNames("search-tool-thread")).toContain("web_search");
    await adapter.dispose();
    database.close();
  });

  it("executes the registered search tool through the user-owned adapter", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-execute-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => "cipher:" + value, decrypt: (value) => value.replace(/^cipher:/, "") },
      fetch: async () => new Response(JSON.stringify({ web: { results: [{ title: "Local result", url: "https://example.com/local", description: "Local adapter result" }] } }), { status: 200 }),
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    const tool = service.piTools()[0];
    if (!tool) throw new Error("Configured Web Search did not register a Pi tool");
    const result = await (tool.execute as unknown as (id: string, params: Record<string, unknown>) => Promise<{ content: Array<{ text?: string }> }>)("search-call", { query: "local adapter" });
    expect(result.content[0]?.text).toContain("Local result");
    database.close();
  });

  it("executes a provider-requested Web Search through Pi's real tool loop", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-search-provider-loop-"));
    roots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const searchRequests: string[] = [];
    const service = new WebSearchService(database, {
      codec: { isAvailable: () => true, encrypt: (value) => "cipher:" + value, decrypt: (value) => value.replace(/^cipher:/, "") },
      fetch: async (input) => {
        searchRequests.push(String(input));
        return new Response(JSON.stringify({ web: { results: [{
          title: "Provider-loop result",
          url: "https://example.com/provider-loop",
          description: "Returned by the user-owned search adapter",
        }] } }), { status: 200 });
      },
    });
    service.save({ enabled: true, provider: "brave", apiKey: "local-search-key" });
    const requests: Array<Record<string, unknown>> = [];
    const permissionRequests: Array<{ toolName: string; permissionKey: string }> = [];
    const originalFetch = globalThis.fetch;
    let adapter: PiAdapter | undefined;
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-pi-web-search-loop-test";
      const model = typeof body.model === "string" ? body.model : "zomi-web-search-loop-model";
      const isInitialRequest = requests.length === 1;
      const chunks = isInitialRequest
        ? [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call-zomi-web-search", type: "function", function: { name: "web_search", arguments: JSON.stringify({ query: "local Pi integration" }) } }] }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
          ]
        : [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "Web Search result received" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 32, completion_tokens: 5, total_tokens: 37 } },
          ];
      const sse = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      adapter = new PiAdapter({
        onEvent: () => undefined,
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
      const providerId = "zomi-provider-web-search-loop";
      const modelId = "zomi-web-search-loop-model";
      runtime.registerProvider(providerId, {
        name: "ZoMi provider Web Search loop test",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        authHeader: true,
        models: [{
          id: modelId,
          name: "ZoMi provider Web Search loop test model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await runtime.setRuntimeApiKey(providerId, "zomi-web-search-loop-test-key");

      await adapter.openSession({ threadId: "thread-web-search-loop", cwd: root, provider: providerId, modelId, customTools: service.piTools() });
      await adapter.prompt("thread-web-search-loop", "Search for the local Pi integration and report the result.");

      expect(searchRequests).toEqual([expect.stringContaining("q=local%20Pi%20integration")]);
      expect(requests).toHaveLength(2);
      const followUpMessages = requests[1]?.messages;
      expect(Array.isArray(followUpMessages)).toBe(true);
      const toolResult = (followUpMessages as Array<{ role?: string; tool_call_id?: string; content?: unknown }>)
        .find((message) => message.role === "tool" && message.tool_call_id === "call-zomi-web-search");
      expect(toolResult).toBeDefined();
      expect(JSON.stringify(toolResult)).toContain("Provider-loop result");
      expect(permissionRequests).toEqual([expect.objectContaining({ toolName: "web_search", permissionKey: "web_search:network:normal:standard" })]);
    } finally {
      await adapter?.dispose();
      globalThis.fetch = originalFetch;
      database.close();
    }
  });
});
