import { safeStorage } from "electron";
import { Type } from "typebox";
import type { WebSearchInput, WebSearchProvider, WebSearchResult, WebSearchSummary } from "../../shared/web-search";
import { redactSensitiveText } from "../../shared/pi-events";
import type { PiCustomTool } from "../../../packages/pi-adapter";
import type { AppDatabase } from "../persistence/database";

interface StoredSearchConfig {
  enabled: boolean;
  provider: WebSearchProvider;
  encryptedApiKey?: string;
}

export interface WebSearchSecretCodec {
  isAvailable(): boolean;
  encrypt(value: string): string;
  decrypt(value: string): string;
}

export interface WebSearchDependencies {
  codec?: WebSearchSecretCodec;
  fetch?: typeof fetch;
}

const electronSecretCodec: WebSearchSecretCodec = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (value) => safeStorage.encryptString(value).toString("base64"),
  decrypt: (value) => safeStorage.decryptString(Buffer.from(value, "base64")),
};

export class WebSearchService {
  private readonly codec: WebSearchSecretCodec;
  private readonly fetcher: typeof fetch;

  constructor(private readonly db: AppDatabase, dependencies: WebSearchDependencies = {}) {
    this.codec = dependencies.codec ?? electronSecretCodec;
    this.fetcher = dependencies.fetch ?? globalThis.fetch.bind(globalThis);
  }

  getConfig(): WebSearchSummary {
    const config = this.readConfig();
    return { enabled: config?.enabled ?? false, provider: config?.provider, configured: Boolean(config?.encryptedApiKey) };
  }

  save(input: WebSearchInput): WebSearchSummary {
    if (!input.apiKey.trim()) throw new Error("Search API key is required");
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable for Web Search credentials");
    const config: StoredSearchConfig = {
      enabled: input.enabled,
      provider: input.provider,
      encryptedApiKey: this.codec.encrypt(input.apiKey.trim()),
    };
    this.db.setJsonSetting("web_search", config);
    return this.getConfig();
  }

  remove(): WebSearchSummary {
    this.db.deleteJsonSetting("web_search");
    return this.getConfig();
  }

  async search(query: string): Promise<WebSearchResult[]> {
    const config = this.readConfig();
    if (!config?.enabled || !config.encryptedApiKey) throw new Error("Configure a user-owned Web Search provider in Settings first");
    const normalizedQuery = normalizeSearchQuery(query);
    const key = this.decryptKey(config.encryptedApiKey);
    if (config.provider === "brave") {
      const response = await this.fetchWithTimeout("https://api.search.brave.com/res/v1/web/search?q=" + encodeURIComponent(normalizedQuery), { headers: { Accept: "application/json", "X-Subscription-Token": key } });
      if (!response.ok) throw new Error("Brave Search returned HTTP " + response.status);
      return braveResults(await response.json());
    }
    const response = await this.fetchWithTimeout("https://api.tavily.com/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ api_key: key, query: normalizedQuery, max_results: 8, include_answer: false }) });
    if (!response.ok) throw new Error("Tavily returned HTTP " + response.status);
    return tavilyResults(await response.json());
  }

  piTools(): PiCustomTool[] {
    if (!this.getConfig().configured || !this.getConfig().enabled) return [];
    return [{
      name: "web_search",
      label: "Web Search",
      description: "Search the web using the user's configured search provider. Return source URLs and snippets.",
      promptSnippet: "Search the web with user-configured Web Search",
      parameters: Type.Object({ query: Type.String({ minLength: 1, maxLength: 1_000 }) }),
      executionMode: "sequential",
      execute: async (_toolCallId, params) => {
        const query = typeof params === "object" && params !== null && "query" in params ? String((params as { query?: unknown }).query ?? "") : "";
        const results = await this.search(query);
        return { content: [{ type: "text", text: JSON.stringify(results) }], details: results };
      },
    }];
  }

  private readConfig(): StoredSearchConfig | undefined {
    const value = this.db.getJsonSetting("web_search");
    if (!value || typeof value !== "object") return undefined;
    const record = value as Record<string, unknown>;
    if ((record.provider !== "brave" && record.provider !== "tavily") || typeof record.enabled !== "boolean") return undefined;
    return { enabled: record.enabled, provider: record.provider, encryptedApiKey: typeof record.encryptedApiKey === "string" ? record.encryptedApiKey : undefined };
  }

  private decryptKey(value: string): string {
    if (!this.codec.isAvailable()) throw new Error("OS secure storage is unavailable for Web Search credentials");
    return this.codec.decrypt(value);
  }

  private async fetchWithTimeout(input: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      return await this.fetcher(input, { ...init, signal: controller.signal });
    } catch (error) {
      if (isAbortError(error)) throw new Error("Web Search request timed out after 20 seconds");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

function isAbortError(value: unknown): boolean {
  return typeof value === "object" && value !== null && "name" in value && (value as { name?: unknown }).name === "AbortError";
}

function braveResults(value: unknown): WebSearchResult[] {
  const web = isRecord(value) && isRecord(value.web) ? value.web : undefined;
  const results = web?.results;
  return Array.isArray(results) ? results.slice(0, 8).flatMap((item) => {
    if (!isRecord(item)) return [];
    const record = item;
    const url = safeHttpUrl(String(record.url ?? ""));
    const title = boundedSearchText(record.title, 500);
    return url && title ? [{ title, url, snippet: boundedSearchText(record.description, 4_000), attribution: "Brave Search" }] : [];
  }) : [];
}

function tavilyResults(value: unknown): WebSearchResult[] {
  const results = isRecord(value) ? value.results : undefined;
  return Array.isArray(results) ? results.slice(0, 8).flatMap((item) => {
    if (!isRecord(item)) return [];
    const record = item;
    const url = safeHttpUrl(String(record.url ?? ""));
    const title = boundedSearchText(record.title, 500);
    return url && title ? [{ title, url, snippet: boundedSearchText(record.content, 4_000), attribution: "Tavily" }] : [];
  }) : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function normalizeSearchQuery(value: string): string {
  const query = value.trim();
  if (!query) throw new Error("Search query is required");
  if (query.length > 1_000) throw new Error("Search query must be 1,000 characters or fewer");
  return query;
}

function boundedSearchText(value: unknown, max: number): string {
  return redactSensitiveText(typeof value === "string" ? value : String(value ?? "")).trim().slice(0, max);
}

function safeHttpUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.username || parsed.password) return undefined;
    for (const key of parsed.searchParams.keys()) {
      if (/key|token|secret|password|authorization/i.test(key)) return undefined;
    }
    if (/\b(?:sk|key|token|secret|password)[-_][A-Za-z0-9._~-]{8,}/i.test(parsed.href)) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}
