/**
 * The only code that knows the search service's API. Read-only: it asks the
 * service to search, and asks what is running.
 */

import type { Config } from "./config.ts";

/** The service's reading of the question. Only `query` and `keywords` are required; the rest is shown and recorded when the service returns it. */
export type SearchIntent = {
  query: string;
  keywords: string[];
  /** The years the question asks for figures from. */
  years?: number[];
  breakdowns?: string[];
  frequency?: string | null;
};
export type SearchTable = { code: string; score: number; passage: string };
/** The search service's `POST /api/search` response. */
export type SearchResponse = { intent: SearchIntent; tables: SearchTable[] };

export type Client = ReturnType<typeof createClient>;

export function createClient(config: Config) {
  const headers: Record<string, string> = config.login
    ? { Authorization: `Basic ${Buffer.from(`${config.login.user}:${config.login.password}`).toString("base64")}` }
    : {};

  async function call(url: string, init?: RequestInit): Promise<Response> {
    const res = await fetch(url, { ...init, headers: { ...headers, ...init?.headers } });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const hint = res.status === 401 ? " (check SEARCH_API_USER and SEARCH_API_PASSWORD in .env)" : "";
      throw new Error(`${init?.method ?? "GET"} ${url} → ${res.status} ${res.statusText}${hint}\n${body.slice(0, 500)}`);
    }
    return res;
  }

  return {
    config,

    /** Question in; the service's intent and its tables, best first. */
    async search(question: string): Promise<SearchResponse> {
      const res = await call(config.searchUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: question }),
      });
      return res.json() as Promise<SearchResponse>;
    },

    /**
     * What the service says is running (version, prompt hash, model, search
     * settings), recorded on every run. Empty when it has no health URL or
     * doesn't say.
     */
    async about(): Promise<Record<string, unknown>> {
      if (!config.healthUrl) return {};
      const res = await call(config.healthUrl);
      const text = await res.text();
      try {
        const body = JSON.parse(text);
        return body && typeof body === "object" ? body : {};
      } catch {
        return {};
      }
    },
  };
}
