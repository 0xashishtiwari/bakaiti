import type { Logger } from 'pino';
import type { UpsertTrendResearchData } from '../../../types/domain';
import { classifyTrend } from '../../trends/classifier';
import type { TrendSourceName } from '../../trends/trends.types';
import type {
  LlmProvider,
  ResearchCandidateContext,
  ResearchEvidence,
} from '../providers/llm/llm.interface';
import type { NewsSearch } from '../tools/news-search.tool';
import type { WebExtractClient } from '../tools/web-extract.tool';
import type { WebSearchClient, WebSearchResult } from '../tools/web-search.tool';

export interface ResearchServiceDeps {
  search: WebSearchClient | null;
  extract: WebExtractClient | null;
  news: NewsSearch | null;
  llm: LlmProvider | null;
  logger: Logger;
}

/** Mutable per-run budget (in provider-request units), decremented in place. */
export interface ResearchBudget {
  remaining: number;
}

export interface ResearchOutcome {
  data: UpsertTrendResearchData;
  searchCallsUsed: number;
  llmCallsUsed: number;
  /** Provider-reported research tokens (0 when heuristic/unavailable). */
  inputTokens: number;
  outputTokens: number;
}

const MAX_EVIDENCE = 6;
const MAX_EXTRACT_URLS = 3;

/** Deterministic query templates derived from the candidate itself. */
export function buildResearchQueries(candidate: ResearchCandidateContext): string[] {
  const name = candidate.name.replace(/\s+/g, ' ').trim();
  return [`${name} meme trend India`, `${name} viral format explained`];
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function dedupeByUrl(results: WebSearchResult[]): WebSearchResult[] {
  const byUrl = new Map<string, WebSearchResult>();
  for (const r of results) {
    const existing = byUrl.get(r.url);
    if (!existing || r.score > existing.score) byUrl.set(r.url, r);
  }
  return [...byUrl.values()].sort((a, b) => b.score - a.score);
}

/**
 * Per-trend research: budgeted Tavily search/news/extract, then one
 * structured LLM synthesis over the evidence (or the existing heuristic
 * classifier as fallback when no LLM key is configured). Citations are
 * validated against the evidence set here; invented URLs are flagged
 * (`fabricatedRefs`) and dropped from `sources`, and the deterministic
 * verification node rejects flagged rows outright.
 */
export class TrendResearchService {
  constructor(private readonly deps: ResearchServiceDeps) {}

  async researchCandidate(
    candidate: ResearchCandidateContext,
    budget: ResearchBudget,
  ): Promise<ResearchOutcome> {
    let searchCallsUsed = 0;
    let llmCallsUsed = 0;
    const evidenceUrls: string[] = [];
    let evidence: ResearchEvidence[] = [];

    if (this.deps.search) {
      const [generalQuery = candidate.name, newsQuery = candidate.name] =
        buildResearchQueries(candidate);
      const all: WebSearchResult[] = [];

      if (budget.remaining > 0) {
        budget.remaining -= 1;
        searchCallsUsed += 1;
        all.push(...(await this.deps.search.search(generalQuery, { maxResults: 5 })));
      }
      if (this.deps.news && budget.remaining > 0) {
        budget.remaining -= 1;
        searchCallsUsed += 1;
        all.push(...(await this.deps.news.searchNews(newsQuery, 5)));
      }

      const unique = dedupeByUrl(all);
      for (const r of unique) evidenceUrls.push(r.url);

      const extracted = new Map<string, { title: string; content: string; publishedDate: string | null }>();
      if (this.deps.extract && budget.remaining > 0 && unique.length > 0) {
        budget.remaining -= 1;
        searchCallsUsed += 1;
        try {
          const pages = await this.deps.extract.extract(
            unique.slice(0, MAX_EXTRACT_URLS).map((r) => r.url),
          );
          for (const page of pages) extracted.set(page.url, page);
        } catch (err) {
          // Extract is enrichment only: a timeout/quota failure here must
          // not discard the search evidence already gathered (observed
          // live 2026-12-17: one extract timeout lost the whole candidate
          // and its search spend). Snippets remain usable evidence.
          this.deps.logger.warn(
            { err, candidateId: candidate.id },
            'Web extract failed; continuing with search snippets only',
          );
        }
      }

      evidence = unique.slice(0, MAX_EVIDENCE).map((r) => {
        const ex = extracted.get(r.url);
        return {
          url: r.url,
          title: ex?.title || r.title,
          snippet: r.snippet,
          content: ex?.content ?? null,
          publishedDate: ex?.publishedDate ?? r.publishedDate,
        };
      });
    }

    if (this.deps.llm && evidence.length > 0) {
      let synthesis: Awaited<ReturnType<typeof this.deps.llm.synthesizeResearch>> | null = null;
      try {
        synthesis = await this.deps.llm.synthesizeResearch({ candidate, evidence });
      } catch (err) {
        // LLM timeout/invalid structured output must not discard the search
        // work already spent: fall through to the heuristic outcome below
        // (it cites no sources, so deterministic verification rejects it
        // with reasons instead of the candidate vanishing unrecorded).
        this.deps.logger.warn(
          { err, candidateId: candidate.id },
          'LLM research synthesis failed; falling back to heuristic outcome',
        );
      }
      llmCallsUsed += 1;
      if (synthesis) {
      const allowed = new Set(evidenceUrls);
      const fabricatedRefs = synthesis.citedSources.some((s) => !allowed.has(s.url));
      const cited = synthesis.citedSources.filter((s) => allowed.has(s.url));
      if (fabricatedRefs) {
        this.deps.logger.warn(
          { candidateId: candidate.id },
          'LLM synthesis cited URLs outside the evidence set',
        );
      }
      return {
        searchCallsUsed,
        llmCallsUsed,
        inputTokens: synthesis.inputTokens ?? 0,
        outputTokens: synthesis.outputTokens ?? 0,
        data: {
          candidateId: candidate.id,
          status: 'RESEARCHED',
          summary: synthesis.summary.slice(0, 1000),
          verifiedFacts: synthesis.verifiedFacts,
          sources: cited,
          evidenceUrls,
          fabricatedRefs,
          region: synthesis.region,
          language: synthesis.language,
          category: synthesis.category,
          confidence: clamp01(synthesis.confidence),
          memePotential: clamp01(synthesis.memePotential),
          isMemeWorthy: synthesis.isMemeWorthy,
          provider: this.deps.llm.id,
          model: this.deps.llm.model,
          searchCalls: searchCallsUsed,
          llmCalls: llmCallsUsed,
        },
      };
      }
    }

    // Heuristic fallback: no LLM key (or no evidence). Facts stay limited
    // to the candidate's own description, so verification will normally
    // reject these — no web evidence means no verified research.
    const classification = classifyTrend({
      source: candidate.source as TrendSourceName,
      externalId: candidate.id,
      name: candidate.name,
      description: candidate.description,
      sourceUrl: candidate.sourceUrl ?? null,
      regionHint:
        candidate.region === 'IN' || candidate.region === 'GLOBAL' ? candidate.region : null,
    });
    return {
      searchCallsUsed,
      llmCallsUsed,
      inputTokens: 0,
      outputTokens: 0,
      data: {
        candidateId: candidate.id,
        status: 'RESEARCHED',
        summary: classification.explanation.slice(0, 1000),
        verifiedFacts: candidate.description ? [candidate.description.slice(0, 500)] : [],
        sources: [],
        evidenceUrls,
        fabricatedRefs: false,
        region: classification.region,
        language: 'en',
        category: classification.category,
        confidence: Math.round(clamp01(classification.confidence) * 50) / 100,
        memePotential: classification.isMeme ? 0.4 : 0.1,
        isMemeWorthy: classification.isMeme,
        provider: 'heuristic',
        model: 'classifier-v1',
        searchCalls: searchCallsUsed,
        llmCalls: llmCallsUsed,
      },
    };
  }
}
