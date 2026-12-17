import { randomUUID } from 'node:crypto';
import { MemorySaver } from '@langchain/langgraph';
import type { Logger } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildAiMemeGraph, type AiMemeGraphDepsFull } from '../src/modules/ai-meme-engine/graph/meme-graph';
import type { QueueCandidateInput } from '../src/modules/ai-meme-engine/graph/nodes';
import { MemeGenerationService } from '../src/modules/ai-meme-engine/services/generation.service';
import { MemeIdeationService, dedupeKeyFor, evaluateIdea, buildContextTokens } from '../src/modules/ai-meme-engine/services/ideation.service';
import { TrendResearchService } from '../src/modules/ai-meme-engine/services/research.service';
import { NewsSearch } from '../src/modules/ai-meme-engine/tools/news-search.tool';
import type { DiscoverySummary } from '../src/modules/trends/trends.types';
import {
  FakeGeneratedMemeRepository,
  FakeMemeIdeaRepository,
  MockCloudinaryService,
  FakeTrendResearchRepository,
  MockLlmProvider,
  MockWebExtractClient,
  MockWebSearchClient,
  buildTestApp,
  registerUser,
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

const QUALIFIED_CANDIDATE: QueueCandidateInput = {
  id: 'c1', name: 'Pushpa 2 Trailer!', category: 'Bollywood', region: 'IN', source: 'GOOGLE_TRENDS',
  trendScore: 90, status: 'AWAITING_REVIEW', description: 'Trailer buzz', confidence: 0.7, sourceUrl: null,
};

const SUMMARY: DiscoverySummary = {
  startedAt: '2026-12-18T00:00:00.000Z',
  finishedAt: '2026-12-18T00:00:01.000Z',
  expired: 0,
  sources: [{ source: 'IMGFLIP', configured: true, ok: true, fetched: 1, created: 1, updated: 0 }],
};

interface Harness {
  graph: ReturnType<typeof buildAiMemeGraph>;
  llm: MockLlmProvider;
  researchRepo: FakeTrendResearchRepository;
  ideaRepo: FakeMemeIdeaRepository;
}

function buildGraph(opts: {
  candidates?: QueueCandidateInput[];
  llm?: MockLlmProvider;
  researchRepo?: FakeTrendResearchRepository;
  ideaRepo?: FakeMemeIdeaRepository;
  interruptBefore?: AiMemeGraphDepsFull extends never ? never : Array<'ideation'>;
  checkpointer?: MemorySaver;
} = {}): Harness {
  const llm = opts.llm ?? new MockLlmProvider();
  const search = new MockWebSearchClient();
  const research = new TrendResearchService({
    search,
    extract: new MockWebExtractClient(),
    news: new NewsSearch(search),
    llm,
    logger: silentLogger,
  });
  const researchRepo = opts.researchRepo ?? new FakeTrendResearchRepository();
  const ideaRepo = opts.ideaRepo ?? new FakeMemeIdeaRepository();
  const graph = buildAiMemeGraph(
    {
      runDiscovery: async () => SUMMARY,
      listQueueCandidates: async () => opts.candidates ?? [QUALIFIED_CANDIDATE],
      maxTrendsPerCycle: 5,
      research,
      researchRepo,
      searchBudgetPerRun: 25,
      opportunityThreshold: 50,
      ideation: new MemeIdeationService({ llm, logger: silentLogger }),
      ideaRepo,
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
    { checkpointer: opts.checkpointer ?? new MemorySaver(), interruptBefore: opts.interruptBefore },
  );
  return { graph, llm, researchRepo, ideaRepo };
}

async function invoke(graph: Harness['graph'], threadId: string) {
  return graph.invoke(
    { jobId: threadId, trigger: 'MANUAL' },
    { configurable: { thread_id: threadId } },
  );
}

describe('ideation node', () => {
  it('generates and persists ideas for QUALIFIED research', async () => {
    const { graph, llm, researchRepo, ideaRepo } = buildGraph();
    const final = await invoke(graph, 'job-ideas-1');

    expect(final.qualified).toBe(1);
    expect(final.ideasGenerated).toBe(3);
    expect(final.ideasAccepted).toBeGreaterThanOrEqual(2);
    expect(final.ideationCalls).toBe(1);
    expect(final.inputTokens).toBe(120);
    expect(final.outputTokens).toBe(80);
    expect(llm.ideationCalls).toHaveLength(1);

    const research = await researchRepo.findByCandidateId('c1');
    expect(research?.status).toBe('QUALIFIED');
    expect(ideaRepo.rows).toHaveLength(final.ideasGenerated);
    for (const row of ideaRepo.rows) {
      expect(row.sourceTrendId).toBe('c1');
      expect(row.researchId).toBe(research?.id);
      expect(row.provider).toBe('mock');
      expect(row.model).toBe('mock-1');
      expect(row.qualityScores.overall).toBeGreaterThan(0);
      if (row.status === 'REJECTED') {
        expect((row.rejectionReasons ?? []).length).toBeGreaterThan(0);
      }
    }
    const accepted = ideaRepo.rows.filter((r) => r.status === 'ACCEPTED');
    expect(accepted.length).toBe(final.ideasAccepted);
  });

  it('generates no ideas from rejected research', async () => {
    const llm = new MockLlmProvider();
    llm.handler = (input) => ({
      summary: 's',
      verifiedFacts: ['f1', 'f2'],
      citedSources: input.evidence.slice(0, 2).map((e) => ({
        url: e.url, title: e.title, publishedAt: e.publishedDate,
      })),
      region: 'IN' as const,
      language: 'en',
      category: 'Bollywood',
      confidence: 0.35,
      memePotential: 0.3,
      isMemeWorthy: true,
      explanation: 'ok',
    });
    const weak: QueueCandidateInput = {
      ...QUALIFIED_CANDIDATE, id: 'c-weak', trendScore: 5,
    };
    const { graph, ideaRepo } = buildGraph({ llm, candidates: [weak] });

    const final = await invoke(graph, 'job-ideas-rejected');

    expect(final.qualified).toBe(0);
    expect(final.ideasGenerated).toBe(0);
    expect(final.ideationCalls).toBe(0);
    expect(llm.ideationCalls).toHaveLength(0);
    expect(ideaRepo.rows).toHaveLength(0);
  });

  it('records invalid structured output without aborting the run', async () => {
    const llm = new MockLlmProvider();
    llm.ideationHandler = () => {
      throw new Error('ZodError: ideas payload invalid (mock)');
    };
    const { graph, ideaRepo } = buildGraph({ llm });

    const final = await invoke(graph, 'job-ideas-invalid');

    expect(final.qualified).toBe(1);
    expect(final.ideasGenerated).toBe(0);
    expect(final.ideationCalls).toBe(1); // attempted call still counted
    expect(final.errors.some((e: string) => e.startsWith('ideation:c1:'))).toBe(true);
    expect(ideaRepo.rows).toHaveLength(0);
  });

  it('records timeout/quota exhaustion with counters intact', async () => {
    const llm = new MockLlmProvider();
    llm.ideationFail = true; // throws the mock quota error
    const { graph, ideaRepo } = buildGraph({ llm });

    const final = await invoke(graph, 'job-ideas-quota');

    expect(final.ideasGenerated).toBe(0);
    expect(final.ideationCalls).toBe(1);
    expect(final.llmCalls).toBe(1); // research synthesis call
    expect(final.errors.some((e: string) => e.startsWith('ideation:c1:') && e.includes('quota'))).toBe(true);
    expect(ideaRepo.rows).toHaveLength(0);
  });

  it('rejects weak concepts at quality evaluation and persists reasons', async () => {
    const llm = new MockLlmProvider();
    llm.ideationHandler = () => ({
      inputTokens: 10,
      outputTokens: 10,
      ideas: [
        {
          title: 'Pushpa 2 Trailer! loop pe',
          caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
          setup: 'Friends watch the trailer together and replay the same scene',
          punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
          format: 'POV reaction', targetAudience: 'Students', language: 'hinglish',
          humorStyle: 'relatable exaggeration', confidence: 0.85,
        },
        {
          title: 'Pushpa 2 Trailer! no punchline',
          caption: 'trailer wala scene bahut badhiya hai',
          setup: 'Friends watch the trailer scene',
          punchline: '   ',
          format: 'POV reaction', targetAudience: 'Students', language: 'hinglish',
          humorStyle: 'relatable', confidence: 0.8,
        },
        {
          title: 'Pushpa 2 Trailer! blocked term',
          caption: 'yeh trailer wala scene ekdum chutiya hai bhai',
          setup: 'Friends watch the trailer scene together',
          punchline: 'Trailer dekh ke sab pagal ho gaye group chat mein',
          format: 'Reaction', targetAudience: 'Students', language: 'hinglish',
          humorStyle: 'roast', confidence: 0.8,
        },
      ],
    });
    const { graph, ideaRepo } = buildGraph({ llm });

    const final = await invoke(graph, 'job-ideas-quality');

    expect(final.ideasGenerated).toBe(3);
    expect(final.ideasAccepted).toBe(1);
    expect(final.ideasRejected).toBe(2);
    expect(ideaRepo.rows).toHaveLength(3);
    const rejected = ideaRepo.rows.filter((r) => r.status === 'REJECTED');
    expect(rejected.map((r) => r.rejectionReasons)).toEqual(
      expect.arrayContaining([
        expect.arrayContaining(['MISSING_PUNCHLINE']),
        expect.arrayContaining(['BLOCKED_TERM']),
      ]),
    );
  });

  it('partial persistence failure keeps the rest of the batch', async () => {
    const ideaRepo = new FakeMemeIdeaRepository();
    ideaRepo.failOnTitle = 'Pushpa 2 Trailer! interval twist';
    const { graph } = buildGraph({ ideaRepo });

    const final = await invoke(graph, 'job-ideas-partial');

    expect(final.ideasGenerated).toBe(3);
    expect(final.errors.some((e: string) => e.startsWith('ideation-persist:c1:'))).toBe(true);
    expect(ideaRepo.rows.length).toBe(final.ideasAccepted + final.ideasRejected);
    expect(final.ideasAccepted + final.ideasRejected).toBeLessThan(final.ideasGenerated);
  });

  it('repeated execution updates the same rows instead of duplicating', async () => {
    const ideaRepo = new FakeMemeIdeaRepository();
    const { graph } = buildGraph({ ideaRepo });

    const first = await invoke(graph, 'job-ideas-repeat-1');
    const rowCountAfterFirst = ideaRepo.rows.length;
    const second = await invoke(graph, 'job-ideas-repeat-2');

    expect(second.ideasGenerated).toBe(first.ideasGenerated);
    expect(ideaRepo.rows).toHaveLength(rowCountAfterFirst);
    // Unique (researchId, dedupeKey) invariant holds across both runs.
    const keys = new Set(ideaRepo.rows.map((r) => `${r.researchId}:${r.dedupeKey}`));
    expect(keys.size).toBe(ideaRepo.rows.length);
  });

  it('resumes from checkpoint before ideation and persists exactly once', async () => {
    const saver = new MemorySaver();
    const ideaRepo = new FakeMemeIdeaRepository();
    const researchRepo = new FakeTrendResearchRepository();
    const { graph } = buildGraph({ ideaRepo, researchRepo, checkpointer: saver, interruptBefore: ['ideation'] });
    const cfg = { configurable: { thread_id: 'job-ideas-resume' } };

    await graph.invoke({ jobId: 'job-ideas-resume', trigger: 'MANUAL' }, cfg);
    const snapshot = await graph.getState(cfg);
    expect(snapshot.next).toContain('ideation');
    expect(ideaRepo.rows).toHaveLength(0);

    const resumed = buildGraph({ ideaRepo, researchRepo, checkpointer: saver }).graph;
    const final = await resumed.invoke(null, cfg);
    expect(final.ideasGenerated).toBeGreaterThan(0);
    expect(ideaRepo.rows).toHaveLength(final.ideasGenerated);
  });

  it('counter reconciliation: state counters equal persisted row counts', async () => {
    const { graph, ideaRepo } = buildGraph();
    const final = await invoke(graph, 'job-ideas-reconcile');

    const persistedAccepted = ideaRepo.rows.filter((r) => r.status === 'ACCEPTED').length;
    const persistedRejected = ideaRepo.rows.filter((r) => r.status === 'REJECTED').length;
    expect(final.ideasAccepted).toBe(persistedAccepted);
    expect(final.ideasRejected).toBe(persistedRejected);
    expect(final.ideasGenerated).toBe(persistedAccepted + persistedRejected);
    expect(final.llmCalls).toBe(1); // research only; ideation counted separately
    expect(final.ideationCalls).toBe(1);
  });
});

describe('Phase 3.1 language mismatch regeneration (bounded)', () => {
  const ENGLISH_ONLY_HINGLISH = {
    title: 'Leaderboard Rollercoaster',
    caption: 'When your favorite team is on a seesaw',
    setup: 'Student opens the points table after the match',
    punchline: 'My mood swings faster than the net run rate',
    format: 'image macro', targetAudience: 'Students', language: 'hinglish',
    humorStyle: 'irony', confidence: 0.8,
  };
  const GOOD_HINGLISH = {
    title: 'Pushpa trailer loop pe',
    caption: 'POV: trailer wala scene loop pe chal raha hai group chat mein',
    setup: 'Friends watch the trailer together and replay the same scene',
    punchline: 'Scene khatam ho gaya, lekin group chat mein wahi trailer gol gol ghoom raha hai',
    format: 'POV reaction', targetAudience: 'Students', language: 'hinglish',
    humorStyle: 'relatable exaggeration', confidence: 0.85,
  };

  it('regenerates exactly once and accepts the fixed draft', async () => {
    const llm = new MockLlmProvider();
    let call = 0;
    llm.ideationHandler = () => {
      call += 1;
      return {
        inputTokens: 10, outputTokens: 10,
        ideas: [call === 1 ? ENGLISH_ONLY_HINGLISH : GOOD_HINGLISH],
      };
    };
    const { graph, ideaRepo } = buildGraph({ llm });

    const final = await invoke(graph, 'job-ideas-regen');

    expect(final.ideationCalls).toBe(2);
    expect(final.ideasGenerated).toBe(2);
    expect(final.ideasAccepted).toBe(1);
    expect(final.ideasRejected).toBe(1);
    expect(llm.ideationCalls).toHaveLength(2);
    const rejected = ideaRepo.rows.find((r) => r.status === 'REJECTED');
    expect(rejected?.rejectionReasons).toContain('LANGUAGE_MISMATCH');
    expect(rejected?.qualityScores.languageConsistency).toBeLessThan(0.5);
  });

  it('never regenerates more than once per trend', async () => {
    const llm = new MockLlmProvider();
    llm.ideationHandler = () => ({
      inputTokens: 10, outputTokens: 10,
      ideas: [ENGLISH_ONLY_HINGLISH],
    });
    const { graph, ideaRepo } = buildGraph({ llm });

    const final = await invoke(graph, 'job-ideas-regen-once');

    expect(final.ideationCalls).toBe(2); // initial + exactly one regen
    expect(llm.ideationCalls).toHaveLength(2);
    expect(final.ideasAccepted).toBe(0);
    expect(final.ideasGenerated).toBe(2);
    // Identical regen draft upserts the same (researchId, dedupeKey) row.
    expect(ideaRepo.rows).toHaveLength(1);
    expect(ideaRepo.rows.every((r) => r.rejectionReasons?.includes('LANGUAGE_MISMATCH'))).toBe(true);
  });

  it('evaluateIdea rejects English-only text labelled hinglish without trusting the label', () => {
    const evaluated = evaluateIdea(ENGLISH_ONLY_HINGLISH, {
      contextTokens: buildContextTokens(['Pushpa 2 Trailer', 'trailer scene group chat']),
      existingAccepted: [],
      batchAccepted: [],
      qualityThreshold: 0.55,
    });
    expect(evaluated.status).toBe('REJECTED');
    expect(evaluated.rejectionReasons).toContain('LANGUAGE_MISMATCH');
    expect(evaluated.qualityScores.languageConsistency).toBeLessThan(0.5);
  });
});

describe('evaluateIdea dedupe (deterministic)', () => {
  it('rejects a draft duplicating an already-accepted idea', () => {
    const draft = {
      title: 'Pushpa trailer loop',
      caption: 'POV trailer wala scene loop pe chal raha hai group chat mein',
      setup: 'Friends replay the trailer scene',
      punchline: 'Group chat mein wahi trailer gol gol ghoom raha hai',
      format: 'POV', targetAudience: 'Students', language: 'hinglish',
      humorStyle: 'relatable', confidence: 0.9,
    };
    const ctx = {
      contextTokens: buildContextTokens(['Pushpa 2 Trailer!', 'trailer scene fans group chat']),
      existingAccepted: [{
        id: 'idea-1', sourceTrendId: 'c1', researchId: 'r1', jobId: null,
        ...draft, contextSummary: 's', status: 'ACCEPTED',
        qualityScores: { relevance: 1, originality: 1, humor: 1, clarity: 1, culturalSuitability: 1, overall: 1 },
        rejectionReasons: null,
        dedupeKey: 'whatever', provider: 'mock', model: 'mock-1',
        inputTokens: null, outputTokens: null, createdAt: new Date(), updatedAt: new Date(),
      }],
      batchAccepted: [],
      qualityThreshold: 0.55,
    };
    // Same normalized title/caption as the accepted record -> exact dedupeKey hit
    // is computed from the draft; force the pool key to the draft's key.
    ctx.existingAccepted[0]!.dedupeKey = dedupeKeyFor(draft.title, draft.caption);

    const evaluated = evaluateIdea(draft, ctx);
    expect(evaluated.status).toBe('REJECTED');
    expect(evaluated.rejectionReasons).toContain('DUPLICATE_IDEA');
  });
});

describe('ai-memes ideas admin API', () => {
  it('requires admin and exposes idea detail with research provenance', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const candidateId = randomUUID();
    const research = await ctx.trendResearch.upsertByCandidate({
      candidateId,
      jobId: randomUUID(),
      status: 'QUALIFIED',
      summary: 'A trending trailer format with active fan discussion.',
      verifiedFacts: ['Fans are actively sharing the trailer clips.', 'Multiple pages document the trend.'],
      sources: [{ url: 'https://example-a.com/trailer', title: 'Trailer', publishedAt: new Date().toISOString() }],
      evidenceUrls: ['https://example-a.com/trailer'],
      fabricatedRefs: false,
      region: 'IN', language: 'hinglish', category: 'Bollywood',
      confidence: 0.9, memePotential: 0.9, isMemeWorthy: true, opportunityScore: 85,
      provider: 'gemini', model: 'gemini-flash-latest', searchCalls: 3, llmCalls: 1,
    });
    const title = 'Pushpa trailer loop pe';
    const caption = 'POV trailer wala scene loop pe chal raha hai group chat mein';
    const idea = await ctx.memeIdeas.upsertByDedupeKey({
      sourceTrendId: candidateId,
      researchId: research.id,
      title, caption,
      setup: 'Friends replay the trailer scene',
      punchline: 'Group chat mein wahi trailer gol gol ghoom raha hai',
      format: 'POV reaction', targetAudience: 'Students', language: 'hinglish',
      humorStyle: 'relatable exaggeration', contextSummary: research.summary,
      confidence: 0.85, status: 'ACCEPTED',
      qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.9, clarity: 1, culturalSuitability: 1, overall: 0.88 },
      rejectionReasons: [],
      dedupeKey: dedupeKeyFor(title, caption),
      provider: 'mock', model: 'mock-1', inputTokens: 120, outputTokens: 80,
    });

    const anonList = await request(ctx.app).get('/api/v1/admin/ai-memes/ideas');
    expect(anonList.status).toBe(401);

    const nonAdmin = await registerUser(ctx);
    const forbidden = await nonAdmin.agent.get('/api/v1/admin/ai-memes/ideas');
    expect(forbidden.status).toBe(403);

    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const list = await admin.agent.get('/api/v1/admin/ai-memes/ideas?status=ACCEPTED');
    expect(list.status).toBe(200);
    expect(list.body.data.ideas.map((i: { id: string }) => i.id)).toContain(idea.id);

    const detail = await admin.agent.get(`/api/v1/admin/ai-memes/ideas/${idea.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.idea.id).toBe(idea.id);
    expect(detail.body.data.research.id).toBe(research.id);
    expect(detail.body.data.research.status).toBe('QUALIFIED');
    expect(detail.body.data.research.sources[0].url).toBe('https://example-a.com/trailer');

    const missing = await admin.agent.get(`/api/v1/admin/ai-memes/ideas/${randomUUID()}`);
    expect(missing.status).toBe(404);
  });
});
