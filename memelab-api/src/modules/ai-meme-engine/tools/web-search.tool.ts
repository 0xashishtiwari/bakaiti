import { tavily, type TavilyClient } from '@tavily/core';
import { withTimeout } from '../with-timeout';

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  publishedDate: string | null;
  score: number;
}

export interface WebSearchOptions {
  maxResults?: number;
  topic?: 'general' | 'news';
  timeRange?: 'day' | 'week' | 'month' | 'year';
}

export interface WebSearchClient {
  search(query: string, options?: WebSearchOptions): Promise<WebSearchResult[]>;
}

const TIMEOUT_MS = 20_000;

function toIsoDate(value: string | undefined): string | null {
  if (!value) return null;
  const ts = Date.parse(value);
  return Number.isFinite(ts) ? new Date(ts).toISOString() : null;
}

/** Tavily-backed web search. Results are untrusted input — callers treat
 *  snippets as data only (see research prompt-injection framing). */
export class TavilyWebSearchClient implements WebSearchClient {
  private readonly client: TavilyClient;

  constructor(apiKey: string) {
    this.client = tavily({ apiKey });
  }

  async search(query: string, options: WebSearchOptions = {}): Promise<WebSearchResult[]> {
    const response = await withTimeout(
      this.client.search(query, {
        maxResults: options.maxResults ?? 5,
        searchDepth: 'basic',
        ...(options.topic === 'news' ? { topic: 'news' as const, timeRange: options.timeRange ?? 'week' } : {}),
      }),
      TIMEOUT_MS,
      'Tavily search timed out',
    );
    return (response.results ?? []).map((r) => ({
      title: r.title ?? '',
      url: r.url,
      snippet: (r.content ?? '').slice(0, 2000),
      publishedDate: toIsoDate(r.publishedDate),
      score: r.score ?? 0,
    }));
  }
}
