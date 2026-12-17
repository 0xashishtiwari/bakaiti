import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/env';
import { createResearchNode } from '../src/modules/ai-meme-engine/graph/nodes/research.node';
import { AiMemeCoordinator } from '../src/modules/ai-meme-engine/ai-meme.service';
import { NewsSearch } from '../src/modules/ai-meme-engine/tools/news-search.tool';
import { TrendResearchService } from '../src/modules/ai-meme-engine/services/research.service';
import {
  FakeGeneratedMemeRepository,
  FakeMemeGenerationJobRepository,
  FakeMemeIdeaRepository,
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

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('waitFor timed out');
}

describe('env numeric validation (Phase 7)', () => {
  it('fails fast on non-numeric or out-of-range numeric env vars', () => {
    expect(() => loadConfig({ AI_MEME_INTERVAL_MS: '2h' })).toThrow(/AI_MEME_INTERVAL_MS must be an integer/);
    expect(() => loadConfig({ AI_MEME_MAX_TRENDS_PER_CYCLE: '0' })).toThrow(/AI_MEME_MAX_TRENDS_PER_CYCLE/);
    expect(() => loadConfig({ RATE_LIMIT_WINDOW_MS: '-5' })).toThrow(/RATE_LIMIT_WINDOW_MS/);
    expect(() => loadConfig({ AI_MEME_MAX_RUNS_PER_DAY: 'many' })).toThrow(/AI_MEME_MAX_RUNS_PER_DAY/);
  });

  it('accepts valid values incl. zero initial delay and daily-cap parsing', () => {
    const config = loadConfig({
      AI_MEME_INITIAL_DELAY_MS: '0',
      AI_MEME_MAX_RUNS_PER_DAY: '12',
      AI_MEME_INTERVAL_MS: '3600000',
    });
    expect(config.aiMeme.initialDelayMs).toBe(0);
    expect(config.aiMeme.maxRunsPerDay).toBe(12);
    expect(config.aiMeme.intervalMs).toBe(3_600_000);
    expect(loadConfig({}).aiMeme.maxRunsPerDay).toBe(0);
  });
});

describe('coordinator daily cap + error persistence (Phase 7)', () => {
  it('rejects kicks beyond AI_MEME_MAX_RUNS_PER_DAY with 429', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async () => ({ discovered: 1 }),
      'test-instance',
      25,
      1,
    );
    const first = await coordinator.kick('MANUAL');
    await waitFor(async () => (await repo.findById(first.id))?.status === 'COMPLETED');
    await expect(coordinator.kick('MANUAL')).rejects.toMatchObject({ statusCode: 429 });
    expect(repo.jobs).toHaveLength(1);
  });

  it('persists per-node failure reasons on COMPLETED jobs', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async () => ({ discovered: 3, errors: ['research:c1:synthesis timed out', 'generation:c2:boom'] }),
      'test-instance',
      25,
    );
    const job = await coordinator.kick('MANUAL');
    await waitFor(async () => (await repo.findById(job.id))?.status === 'COMPLETED');
    const done = await repo.findById(job.id);
    expect(done?.discovered).toBe(3);
    expect(done?.error).toContain('research:c1:synthesis timed out');
    expect(done?.error).toContain('generation:c2:boom');
  });

  it('writes null error when a run has no node errors', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async () => ({ discovered: 1 }),
      'test-instance',
      25,
    );
    const job = await coordinator.kick('MANUAL');
    await waitFor(async () => (await repo.findById(job.id))?.status === 'COMPLETED');
    expect((await repo.findById(job.id))?.error).toBeNull();
  });
});

describe('research token capture (Phase 7)', () => {
  it('flows provider-reported research tokens into node counters', async () => {
    const llm = new MockLlmProvider();
    llm.handler = (input) => ({
      summary: 's',
      verifiedFacts: ['f1', 'f2'],
      citedSources: input.evidence.slice(0, 1).map((e) => ({ url: e.url, title: e.title, publishedAt: e.publishedDate })),
      region: 'IN',
      language: 'en',
      category: 'Bollywood',
      confidence: 0.9,
      memePotential: 0.9,
      isMemeWorthy: true,
      explanation: 'e',
      inputTokens: 4321,
      outputTokens: 123,
    });
    const search = new MockWebSearchClient();
    const research = new TrendResearchService({
      search,
      extract: new MockWebExtractClient(),
      news: new NewsSearch(search),
      llm,
      logger: silentLogger,
    });
    const node = createResearchNode({
      research,
      repo: new FakeTrendResearchRepository(),
      searchBudgetPerRun: 25,
      logger: silentLogger,
    });
    const state = {
      jobId: 'job-tokens',
      queue: [{
        id: 'c1', name: 'Pushpa 2 Trailer', category: 'Bollywood', region: 'IN',
        source: 'GOOGLE_TRENDS', trendScore: 90, status: 'AWAITING_REVIEW',
        description: 'd', confidence: 0.7, sourceUrl: null,
      }],
    } as unknown as Parameters<ReturnType<typeof createResearchNode>>[0];
    const result = await node(state);
    expect(result.researched).toBe(1);
    expect(result.inputTokens).toBe(4321);
    expect(result.outputTokens).toBe(123);
  });
});

describe('stale PUBLISHING claim reclaim (Phase 7)', () => {
  afterEach(() => vi.unstubAllGlobals());

  async function stubImageFetch() {
    const buffer = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 80, b: 160 } },
    })
      .jpeg()
      .toBuffer();
    vi.stubGlobal(
      'fetch',
      (async () =>
        ({
          ok: true,
          status: 200,
          arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
        }) as Response) as typeof fetch,
    );
  }

  async function seedMeme(ctx: ReturnType<typeof buildTestApp>, status: string, updatedAt: Date) {
    const sourceTrendId = randomUUID();
    const researchId = randomUUID();
    const idea = await ctx.memeIdeas.upsertByDedupeKey({
      sourceTrendId,
      researchId,
      title: 't',
      caption: 'publish caption',
      setup: 's',
      punchline: 'p',
      format: 'POV',
      targetAudience: 'Students',
      language: 'hinglish',
      humorStyle: 'relatable',
      contextSummary: 'ctx',
      confidence: 0.8,
      status: 'ACCEPTED',
      qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.8 },
      dedupeKey: `stale-${randomUUID()}`,
      provider: 'mock',
      model: 'mock-1',
    });
    const meme = await ctx.generatedMemes.upsertByIdeaId({
      ideaId: idea.id,
      researchId,
      sourceTrendId,
      method: 'C_TYPOGRAPHY',
      rightsStatus: 'ORIGINAL',
      rightsBasis: 'original-programmatic-render',
      imageUrl: 'https://res.cloudinary.com/test/image/upload/meme.jpg',
      imagePublicId: 'memelab/ai-memes/meme',
      width: 1200,
      height: 1200,
      format: 'png',
      status,
      qualityScores: {},
      rejectionReasons: [],
    });
    const row = ctx.generatedMemes.rows.find((r) => r.id === meme.id)!;
    row.updatedAt = updatedAt;
    return meme;
  }

  it('fresh PUBLISHING claim blocks (409) but a stale one is reclaimed and publishes', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    await stubImageFetch();

    const fresh = await seedMeme(ctx, 'PUBLISHING', new Date());
    const blocked = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${fresh.id}/publish`).send({});
    expect(blocked.status).toBe(409);
    expect(ctx.db.posts.size).toBe(0);

    const stale = await seedMeme(ctx, 'PUBLISHING', new Date(Date.now() - 11 * 60 * 1000));
    const reclaimed = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${stale.id}/publish`).send({});
    expect(reclaimed.status).toBe(201);
    expect(reclaimed.body.data.meme.status).toBe('PUBLISHED');
    expect(ctx.db.posts.size).toBe(1);

    // The fresh claim attempt must not have created a post or lost its claim.
    expect((await ctx.generatedMemes.findById(fresh.id))?.status).toBe('PUBLISHING');
  });
});

describe('fake repo parity for new hardening surfaces', () => {
  it('FakeGeneratedMemeRepository claim honors staleBefore only when stale', async () => {
    const repo = new FakeGeneratedMemeRepository();
    const ideaRepo = new FakeMemeIdeaRepository();
    void ideaRepo;
    const meme = await repo.upsertByIdeaId({
      ideaId: randomUUID(),
      researchId: randomUUID(),
      sourceTrendId: randomUUID(),
      method: 'C_TYPOGRAPHY',
      rightsStatus: 'ORIGINAL',
      status: 'APPROVED',
      qualityScores: {},
      rejectionReasons: [],
    });
    expect(await repo.claimForPublish(meme.id)).toBe(true);
    const cutoff = new Date(Date.now() - 10 * 60 * 1000);
    expect(await repo.claimForPublish(meme.id, cutoff)).toBe(false); // fresh PUBLISHING, cutoff in past relative to updatedAt=now? updatedAt now > cutoff → not stale
    const row = repo.rows.find((r) => r.id === meme.id)!;
    row.updatedAt = new Date(Date.now() - 11 * 60 * 1000);
    expect(await repo.claimForPublish(meme.id, cutoff)).toBe(true);
  });
});
