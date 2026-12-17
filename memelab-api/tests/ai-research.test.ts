import { MemorySaver } from '@langchain/langgraph';
import type { Logger } from 'pino';
import { describe, expect, it } from 'vitest';
import { buildAiMemeGraph } from '../src/modules/ai-meme-engine/graph/meme-graph';
import type { QueueCandidateInput } from '../src/modules/ai-meme-engine/graph/nodes';
import { verifyResearch } from '../src/modules/ai-meme-engine/graph/nodes/verification.node';
import { computeOpportunityScore } from '../src/modules/ai-meme-engine/graph/nodes/scoring.node';
import type { ResearchCandidateContext } from '../src/modules/ai-meme-engine/providers/llm/llm.interface';
import { MemeGenerationService } from '../src/modules/ai-meme-engine/services/generation.service';
import { MemeIdeationService } from '../src/modules/ai-meme-engine/services/ideation.service';
import { TrendResearchService } from '../src/modules/ai-meme-engine/services/research.service';
import { NewsSearch } from '../src/modules/ai-meme-engine/tools/news-search.tool';
import type { TrendResearchRecord } from '../src/types/domain';
import type { DiscoverySummary } from '../src/modules/trends/trends.types';
import {
  FakeGeneratedMemeRepository,
  FakeMemeIdeaRepository,
  FakeTrendResearchRepository,
  MockCloudinaryService,
  MockLlmProvider,
  MockWebExtractClient,
  MockWebSearchClient,
} from './helpers/fakes';

const silentLogger = {
  info() {},
  warn() {},
  error() {},
  debug() {},
  trace() {},
  fatal() {},
  child() {
    return this;
  },
} as unknown as Logger;

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function makeRow(overrides: Partial<TrendResearchRecord> = {}): TrendResearchRecord {
  const now = new Date();
  return {
    id: 'row-1',
    candidateId: 'c1',
    jobId: 'job-1',
    status: 'RESEARCHED',
    summary: 'A trending format.',
    verifiedFacts: ['Fans share it widely.', 'Pages document the format.'],
    sources: [
      { url: 'https://example-a.com/one', title: 'One', publishedAt: daysAgoIso(1) },
      { url: 'https://example-b.com/two', title: 'Two', publishedAt: daysAgoIso(2) },
    ],
    evidenceUrls: ['https://example-a.com/one', 'https://example-b.com/two'],
    fabricatedRefs: false,
    region: 'IN',
    language: 'en',
    category: 'Bollywood',
    confidence: 0.9,
    memePotential: 0.9,
    isMemeWorthy: true,
    opportunityScore: null,
    rejectionReasons: null,
    provider: 'mock',
    model: 'mock-1',
    searchCalls: 3,
    llmCalls: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const CANDIDATE: ResearchCandidateContext = {
  id: 'c1',
  name: 'Pushpa 2 Trailer!',
  description: 'Trailer buzz',
  category: 'Bollywood',
  region: 'IN',
  source: 'GOOGLE_TRENDS',
  sourceUrl: null,
};

function makeService(llm: MockLlmProvider | null) {
  const search = new MockWebSearchClient();
  return {
    search,
    extract: new MockWebExtractClient(),
    service: new TrendResearchService({
      search,
      extract: new MockWebExtractClient(),
      news: new NewsSearch(search),
      llm,
      logger: silentLogger,
    }),
  };
}

describe('verifyResearch', () => {
  it('passes a well-evidenced row', () => {
    expect(verifyResearch(makeRow())).toEqual({ ok: true, reasons: [] });
  });

  it('rejects fabricated citations', () => {
    const result = verifyResearch(makeRow({ fabricatedRefs: true }));
    expect(result.ok).toBe(false);
    expect(result.reasons).toContain('FABRICATED_REFERENCES');
  });

  it('rejects thin facts and single-source evidence', () => {
    const result = verifyResearch(
      makeRow({
        verifiedFacts: ['only one'],
        sources: [{ url: 'https://example-a.com/one', title: 'One', publishedAt: daysAgoIso(1) }],
      }),
    );
    expect(result.reasons).toContain('UNVERIFIED_FACTS');
    expect(result.reasons).toContain('INSUFFICIENT_SOURCES');
  });

  it('rejects stale-only and undated evidence', () => {
    const stale = verifyResearch(
      makeRow({
        sources: [
          { url: 'https://example-a.com/old', title: 'Old', publishedAt: daysAgoIso(30) },
          { url: 'https://example-b.com/old2', title: 'Old2', publishedAt: daysAgoIso(20) },
        ],
      }),
    );
    expect(stale.reasons).toContain('STALE_EVIDENCE');

    const undated = verifyResearch(
      makeRow({
        sources: [
          { url: 'https://example-a.com/one', title: 'One', publishedAt: null },
          { url: 'https://example-b.com/two', title: 'Two', publishedAt: null },
        ],
      }),
    );
    expect(undated.reasons).toContain('NO_DATED_EVIDENCE');
  });

  it('rejects low confidence', () => {
    const result = verifyResearch(makeRow({ confidence: 0.1 }));
    expect(result.reasons).toContain('LOW_CONFIDENCE');
  });
});

describe('computeOpportunityScore', () => {
  it('blends trendScore, confidence and memePotential', () => {
    expect(computeOpportunityScore({ trendScore: 90, confidence: 0.9, memePotential: 0.9 })).toBe(90);
    expect(computeOpportunityScore({ trendScore: null, confidence: 0, memePotential: 0 })).toBe(20);
  });

  it('clamps out-of-range inputs', () => {
    expect(computeOpportunityScore({ trendScore: 1000, confidence: 2, memePotential: -1 })).toBe(75);
  });
});

describe('TrendResearchService', () => {
  it('flags and drops citations outside the evidence set', async () => {
    const llm = new MockLlmProvider();
    llm.handler = (input) => ({
      summary: 's',
      verifiedFacts: ['f1', 'f2'],
      citedSources: [
        ...(input.evidence[0] ? [{ url: input.evidence[0].url, title: input.evidence[0].title, publishedAt: input.evidence[0].publishedDate }] : []),
        { url: 'https://invented.example/fake', title: 'Fake', publishedAt: null },
      ],
      region: 'IN',
      language: 'en',
      category: 'Bollywood',
      confidence: 0.9,
      memePotential: 0.9,
      isMemeWorthy: true,
      explanation: 'ok',
    });
    const { service } = makeService(llm);
    const budget = { remaining: 15 };

    const outcome = await service.researchCandidate(CANDIDATE, budget);

    expect(outcome.data.fabricatedRefs).toBe(true);
    expect(outcome.data.sources).toHaveLength(1);
    expect(outcome.data.sources[0]?.url).not.toContain('invented');
    expect(outcome.searchCallsUsed).toBe(3); // general + news + extract batch
    expect(outcome.llmCallsUsed).toBe(1);
    expect(budget.remaining).toBe(12);
  });

  it('respects the search budget (skips extract, still synthesizes from snippets)', async () => {
    const llm = new MockLlmProvider();
    const { service, extract } = makeService(llm);
    const budget = { remaining: 2 };

    const outcome = await service.researchCandidate(CANDIDATE, budget);

    expect(outcome.searchCallsUsed).toBe(2);
    expect(budget.remaining).toBe(0);
    expect(extract.calls).toHaveLength(0);
    expect(llm.calls[0]?.evidence[0]?.content).toBeNull();
    expect(outcome.llmCallsUsed).toBe(1);
  });

  it('falls back to the heuristic classifier without an LLM key', async () => {
    const search = new MockWebSearchClient();
    const service = new TrendResearchService({
      search: null,
      extract: null,
      news: null,
      llm: null,
      logger: silentLogger,
    });

    const outcome = await service.researchCandidate(
      { ...CANDIDATE, source: 'IMGFLIP', name: 'Drake Hotline Bling' },
      { remaining: 10 },
    );

    expect(outcome.data.provider).toBe('heuristic');
    expect(outcome.data.isMemeWorthy).toBe(true);
    expect(outcome.data.verifiedFacts).toHaveLength(1);
    expect(outcome.data.sources).toEqual([]);
    expect(search.calls).toHaveLength(0);
  });

  it('keeps search evidence when Tavily extract times out', async () => {
    const llm = new MockLlmProvider();
    const search = new MockWebSearchClient();
    const extract = new MockWebExtractClient();
    extract.fail = true;
    const service = new TrendResearchService({
      search,
      extract,
      news: new NewsSearch(search),
      llm,
      logger: silentLogger,
    });

    const outcome = await service.researchCandidate(CANDIDATE, { remaining: 15 });

    // Extract is enrichment: snippets still reach the LLM, spend counted.
    expect(extract.calls).toHaveLength(1);
    expect(outcome.searchCallsUsed).toBe(3); // general + news + failed extract attempt
    expect(outcome.data.provider).toBe('mock');
    expect(outcome.data.evidenceUrls.length).toBeGreaterThan(0);
    expect(llm.calls[0]?.evidence[0]?.content).toBeNull();
  });
});

describe('ai-meme graph phase 2', () => {
  it('researches, verifies and scores the queue (qualified / rejected paths)', async () => {
    const candidates: QueueCandidateInput[] = [
      { id: 'c1', name: 'Pushpa 2 Trailer!', category: 'Bollywood', region: 'IN', source: 'GOOGLE_TRENDS', trendScore: 90, status: 'AWAITING_REVIEW', description: 'Trailer buzz', confidence: 0.7, sourceUrl: null },
      { id: 'c2', name: 'pushpa 2 trailer', category: 'Bollywood', region: 'IN', source: 'X', trendScore: 80, status: 'AWAITING_REVIEW', description: null, confidence: 0.6, sourceUrl: null },
      { id: 'c3', name: 'Drake Hotline Bling', category: 'Reactions', region: 'GLOBAL', source: 'IMGFLIP', trendScore: 5, status: 'AWAITING_REVIEW', description: 'A template', confidence: 0.9, sourceUrl: 'https://i.imgflip.com/9ehk.jpg' },
    ];

    const llm = new MockLlmProvider();
    llm.handler = (input) => {
      const base = {
        summary: 's',
        verifiedFacts: ['f1', 'f2'],
        citedSources: input.evidence.slice(0, 2).map((e) => ({
          url: e.url,
          title: e.title,
          publishedAt: e.publishedDate,
        })),
        region: 'IN' as const,
        language: 'en',
        category: 'Bollywood',
        confidence: 0.9,
        memePotential: 0.9,
        isMemeWorthy: true,
        explanation: 'ok',
      };
      if (input.candidate.name === 'pushpa 2 trailer') {
        return {
          ...base,
          citedSources: [...base.citedSources, { url: 'https://invented.example/x', title: 'X', publishedAt: null }],
        };
      }
      if (input.candidate.name === 'Drake Hotline Bling') {
        return { ...base, confidence: 0.35, memePotential: 0.3 };
      }
      return base;
    };

    const search = new MockWebSearchClient();
    const research = new TrendResearchService({
      search,
      extract: new MockWebExtractClient(),
      news: new NewsSearch(search),
      llm,
      logger: silentLogger,
    });
    const repo = new FakeTrendResearchRepository();
    const summary: DiscoverySummary = {
      startedAt: '2026-12-18T00:00:00.000Z',
      finishedAt: '2026-12-18T00:00:01.000Z',
      expired: 0,
      sources: [{ source: 'IMGFLIP', configured: true, ok: true, fetched: 3, created: 3, updated: 0 }],
    };

    const graph = buildAiMemeGraph(
      {
        runDiscovery: async () => summary,
        listQueueCandidates: async () => candidates,
        maxTrendsPerCycle: 5,
        research,
        researchRepo: repo,
        searchBudgetPerRun: 25,
        opportunityThreshold: 50,
        ideation: new MemeIdeationService({ llm, logger: silentLogger }),
        ideaRepo: new FakeMemeIdeaRepository(),
        conceptsPerTrend: 3,
        ideaQualityThreshold: 0.55,
        generation: new MemeGenerationService({
          templates: { list: async () => ({ templates: [], total: 0 }) },
          logger: silentLogger,
        }),
        generatedRepo: new FakeGeneratedMemeRepository(),
        cloudinary: new MockCloudinaryService(),
        maxMemesPerCycle: 3,
        logger: silentLogger,
      },
      { checkpointer: new MemorySaver() },
    );

    const final = await graph.invoke(
      { jobId: 'job-phase2', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-phase2' } },
    );

    expect(final.researched).toBe(3);
    expect(final.verified).toBe(2);
    expect(final.qualified).toBe(1);
    expect(final.rejected).toBe(2);
    expect(final.searchCalls).toBe(9);
    expect(final.llmCalls).toBe(3);

    const c1 = await repo.findByCandidateId('c1');
    expect(c1?.status).toBe('QUALIFIED');
    expect(c1?.opportunityScore).toBeGreaterThanOrEqual(50);

    const c2 = await repo.findByCandidateId('c2');
    expect(c2?.status).toBe('REJECTED');
    expect(c2?.rejectionReasons).toContain('FABRICATED_REFERENCES');

    const c3 = await repo.findByCandidateId('c3');
    expect(c3?.status).toBe('REJECTED');
    expect(c3?.rejectionReasons).toEqual(['LOW_OPPORTUNITY']);
    expect(c3?.opportunityScore).toBeLessThan(50);
  });
});

describe('research failure paths (Phase 2 live-proof regressions)', () => {
  it('keeps Tavily spend and persists a heuristic outcome when Gemini times out', async () => {
    const llm = new MockLlmProvider();
    llm.handler = () => {
      throw new Error('Gemini research synthesis timed out');
    };
    const { service } = makeService(llm);
    const budget = { remaining: 15 };

    const outcome = await service.researchCandidate(CANDIDATE, budget);

    // Search budget was spent and must stay accounted; the attempted LLM
    // call is counted even though it failed, and the heuristic fallback
    // (no cited sources) is what verification will reject.
    expect(outcome.searchCallsUsed).toBe(3);
    expect(outcome.llmCallsUsed).toBe(1);
    expect(outcome.data.llmCalls).toBe(1);
    expect(budget.remaining).toBe(12);
    expect(outcome.data.provider).toBe('heuristic');
    expect(outcome.data.sources).toEqual([]);
    expect(outcome.data.evidenceUrls.length).toBeGreaterThan(0);
  });

  it('treats invalid LLM structured output the same way (no candidate loss)', async () => {
    const llm = new MockLlmProvider();
    llm.handler = () => {
      throw new Error('ZodError: validation failed (mock invalid structured output)');
    };
    const { service } = makeService(llm);

    const outcome = await service.researchCandidate(CANDIDATE, { remaining: 15 });

    expect(outcome.data.provider).toBe('heuristic');
    expect(outcome.llmCallsUsed).toBe(1);
    expect(outcome.searchCallsUsed).toBe(3);
  });

  function buildGraph(opts: {
    search?: MockWebSearchClient;
    repo: FakeTrendResearchRepository;
    candidates: QueueCandidateInput[];
  }) {
    const search = opts.search ?? new MockWebSearchClient();
    const llm = new MockLlmProvider();
    const research = new TrendResearchService({
      search,
      extract: new MockWebExtractClient(),
      news: new NewsSearch(search),
      llm,
      logger: silentLogger,
    });
    const summary: DiscoverySummary = {
      startedAt: '2026-12-18T00:00:00.000Z',
      finishedAt: '2026-12-18T00:00:01.000Z',
      expired: 0,
      sources: [{ source: 'IMGFLIP', configured: true, ok: true, fetched: 1, created: 1, updated: 0 }],
    };
    return buildAiMemeGraph(
      {
        runDiscovery: async () => summary,
        listQueueCandidates: async () => opts.candidates,
        maxTrendsPerCycle: 5,
        research,
        researchRepo: opts.repo,
        searchBudgetPerRun: 25,
        opportunityThreshold: 50,
        ideation: new MemeIdeationService({ llm, logger: silentLogger }),
        ideaRepo: new FakeMemeIdeaRepository(),
        conceptsPerTrend: 3,
        ideaQualityThreshold: 0.55,
        generation: new MemeGenerationService({
          templates: { list: async () => ({ templates: [], total: 0 }) },
          logger: silentLogger,
        }),
        generatedRepo: new FakeGeneratedMemeRepository(),
        cloudinary: new MockCloudinaryService(),
        maxMemesPerCycle: 3,
        logger: silentLogger,
      },
      { checkpointer: new MemorySaver() },
    );
  }

  const ONE_CANDIDATE: QueueCandidateInput[] = [
    { id: 'c1', name: 'Pushpa 2 Trailer!', category: 'Bollywood', region: 'IN', source: 'GOOGLE_TRENDS', trendScore: 90, status: 'AWAITING_REVIEW', description: 'Trailer buzz', confidence: 0.7, sourceUrl: null },
  ];

  it('graph completes with recorded errors when Tavily search fails', async () => {
    const search = new MockWebSearchClient();
    search.fail = true;
    const repo = new FakeTrendResearchRepository();
    const graph = buildGraph({ search, repo, candidates: ONE_CANDIDATE });

    const final = await graph.invoke(
      { jobId: 'job-tavily-fail', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-tavily-fail' } },
    );

    expect(final.researched).toBe(0);
    expect(final.errors.some((e: string) => e.startsWith('research:c1:'))).toBe(true);
    expect(repo.rows).toHaveLength(0);
  });

  it('graph preserves provider counters when DB persistence fails', async () => {
    class FailingRepo extends FakeTrendResearchRepository {
      override async upsertByCandidate(): Promise<never> {
        throw new Error('db unavailable (mock)');
      }
    }
    const repo = new FailingRepo();
    const graph = buildGraph({ repo, candidates: ONE_CANDIDATE });

    const final = await graph.invoke(
      { jobId: 'job-db-fail', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-db-fail' } },
    );

    expect(final.researched).toBe(0);
    expect(final.searchCalls).toBeGreaterThan(0);
    expect(final.llmCalls).toBe(1);
    expect(final.errors.some((e: string) => e.startsWith('research:c1:'))).toBe(true);
    expect(repo.rows).toHaveLength(0);
  });

  it('re-running the graph cannot duplicate TrendResearch rows', async () => {
    const repo = new FakeTrendResearchRepository();
    const graph = buildGraph({ repo, candidates: ONE_CANDIDATE });

    await graph.invoke(
      { jobId: 'job-dup-1', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-dup-1' } },
    );
    const second = await graph.invoke(
      { jobId: 'job-dup-2', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-dup-2' } },
    );

    expect(second.researched).toBe(1);
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]?.candidateId).toBe('c1');
    expect(repo.rows[0]?.status).toBe('QUALIFIED');
  });
});
