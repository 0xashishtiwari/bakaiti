import { tavily, type TavilyClient } from '@tavily/core';
import { withTimeout } from '../with-timeout';

export interface ExtractedPage {
  url: string;
  title: string;
  content: string;
  publishedDate: string | null;
}

export interface WebExtractClient {
  extract(urls: string[]): Promise<ExtractedPage[]>;
}

const TIMEOUT_MS = 30_000;
const MAX_URLS = 3;
const MAX_CONTENT_CHARS = 6000;

/** Tavily-backed page extraction for the top search hits per trend. */
export class TavilyWebExtractClient implements WebExtractClient {
  private readonly client: TavilyClient;

  constructor(apiKey: string) {
    this.client = tavily({ apiKey });
  }

  async extract(urls: string[]): Promise<ExtractedPage[]> {
    const wanted = urls.slice(0, MAX_URLS);
    if (wanted.length === 0) return [];
    const response = await withTimeout(
      this.client.extract(wanted, { extractDepth: 'basic' }),
      TIMEOUT_MS,
      'Tavily extract timed out',
    );
    // TavilyExtractResult carries no publishedDate — dates come from search.
    return (response.results ?? []).map((r) => ({
      url: r.url,
      title: r.title ?? '',
      content: (r.rawContent ?? '').slice(0, MAX_CONTENT_CHARS),
      publishedDate: null,
    }));
  }
}
