export type WebSearchProvider = "brave" | "tavily";

export interface WebSearchInput {
  enabled: boolean;
  provider: WebSearchProvider;
  apiKey: string;
}

export interface WebSearchSummary {
  enabled: boolean;
  provider?: WebSearchProvider;
  configured: boolean;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  attribution: string;
}
