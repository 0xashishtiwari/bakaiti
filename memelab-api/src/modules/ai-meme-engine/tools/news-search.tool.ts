import type { WebSearchClient, WebSearchResult } from './web-search.tool';

/** News-focused search (Tavily news topic, last week) via the general client. */
export class NewsSearch {
  constructor(private readonly client: WebSearchClient) {}

  searchNews(query: string, maxResults = 5): Promise<WebSearchResult[]> {
    return this.client.search(query, { maxResults, topic: 'news', timeRange: 'week' });
  }
}
