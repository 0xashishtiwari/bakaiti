import { randomUUID } from 'node:crypto';
import { MemorySaver } from '@langchain/langgraph';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import type { Logger } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  buildAiMemeGraph,
  type AiMemeGraphDepsFull,
} from '../src/modules/ai-meme-engine/graph/meme-graph';
import {
  findDuplicateNames,
  normalizeCandidate,
  type QueueCandidateInput,
} from '../src/modules/ai-meme-engine/graph/nodes';
import { AiMemeCoordinator } from '../src/modules/ai-meme-engine/ai-meme.service';
import { MemeGenerationService } from '../src/modules/ai-meme-engine/services/generation.service';
import { MemeIdeationService } from '../src/modules/ai-meme-engine/services/ideation.service';
import { TrendResearchService } from '../src/modules/ai-meme-engine/services/research.service';
import { NewsSearch } from '../src/modules/ai-meme-engine/tools/news-search.tool';
import type { DiscoverySummary } from '../src/modules/trends/trends.types';
import {
  FakeGeneratedMemeRepository,
  FakeMemeGenerationJobRepository,
  FakeMemeIdeaRepository,
  FakeTrendResearchRepository,
  MockCloudinaryService,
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

const CANDIDATES: QueueCandidateInput[] = [
  { id: 'c1', name: 'Pushpa 2 Trailer!', category: 'Bollywood', region: 'IN', source: 'GOOGLE_TRENDS', trendScore: 90, status: 'AWAITING_REVIEW', description: 'Trailer buzz', confidence: 0.7, sourceUrl: null },
  { id: 'c2', name: 'pushpa 2 trailer', category: 'Bollywood', region: 'IN', source: 'X', trendScore: 80, status: 'AWAITING_REVIEW', description: null, confidence: 0.6, sourceUrl: null },
  { id: 'c3', name: 'Drake Hotline Bling', category: 'Reactions', region: 'GLOBAL', source: 'IMGFLIP', trendScore: 70, status: 'AWAITING_REVIEW', description: 'A template', confidence: 0.9, sourceUrl: 'https://i.imgflip.com/9ehk.jpg' },
];

const SUMMARY: DiscoverySummary = {
  startedAt: '2026-12-18T00:00:00.000Z',
  finishedAt: '2026-12-18T00:00:01.000Z',
  expired: 1,
  sources: [
    { source: 'IMGFLIP', configured: true, ok: true, fetched: 3, created: 2, updated: 1 },
    { source: 'GOOGLE_TRENDS', configured: true, ok: true, fetched: 1, created: 0, updated: 1 },
  ],
};

function stubDeps(): AiMemeGraphDepsFull {
  const search = new MockWebSearchClient();
  const llm = new MockLlmProvider();
  const research = new TrendResearchService({
    search,
    extract: new MockWebExtractClient(),
    news: new NewsSearch(search),
    llm,
    logger: silentLogger,
  });
  return {
    runDiscovery: async () => SUMMARY,
    listQueueCandidates: async (limit) => CANDIDATES.slice(0, limit),
    maxTrendsPerCycle: 5,
    research,
    researchRepo: new FakeTrendResearchRepository(),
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
  };
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('waitFor timed out');
}

describe('ai-meme graph', () => {
  it('runs discovery -> normalization -> dedupe with stubbed sources', async () => {
    const graph = buildAiMemeGraph(stubDeps(), { checkpointer: new MemorySaver() });
    const final = await graph.invoke(
      { jobId: 'job-1', trigger: 'MANUAL' },
      { configurable: { thread_id: 'job-1' } },
    );

    expect(final.discovered).toBe(4);
    expect(final.created).toBe(2);
    expect(final.updated).toBe(2);
    expect(final.expired).toBe(1);
    expect(final.queue).toHaveLength(3);
    expect(final.queue[0]?.normalizedName).toBe('pushpa 2 trailer');
    expect(final.duplicates).toBe(1);
    expect(final.researched).toBe(3);
    expect(final.verified).toBe(3);
    expect(final.qualified).toBe(3);
    expect(final.rejected).toBe(0);
    expect(final.searchCalls).toBe(9);
    expect(final.llmCalls).toBe(3);
  });

  it('resumes from a checkpoint after an interrupt (new graph instance)', async () => {
    const saver = new MemorySaver();
    const config = { configurable: { thread_id: 'job-resume' } };
    const first = buildAiMemeGraph(stubDeps(), { checkpointer: saver, interruptBefore: ['dedupe'] });
    await first.invoke({ jobId: 'job-resume', trigger: 'MANUAL' }, config);

    const snapshot = await first.getState(config);
    expect(snapshot.next).toContain('dedupe');

    // A fresh compiled graph over the same saver resumes the paused thread.
    const second = buildAiMemeGraph(stubDeps(), { checkpointer: saver });
    const final = await second.invoke(null, config);
    expect(final.duplicates).toBe(1);
    expect(final.queue).toHaveLength(3);
  });

  it('normalizes candidates and finds within-batch duplicates', () => {
    const normalized = CANDIDATES.map(normalizeCandidate);
    expect(normalized[1]?.normalizedName).toBe('pushpa 2 trailer');
    expect(findDuplicateNames(normalized)).toEqual(['pushpa 2 trailer']);
    expect(findDuplicateNames(normalized.slice(0, 1))).toEqual([]);
  });

  it.skipIf(!process.env.AI_MEME_PG_URL)(
    'persists checkpoints in PostgreSQL (AI_MEME_PG_URL set)',
    async () => {
      const saver = PostgresSaver.fromConnString(process.env.AI_MEME_PG_URL as string);
      await saver.setup();
      const threadId = `test-${randomUUID()}`;
      const graph = buildAiMemeGraph(stubDeps(), { checkpointer: saver });
      const final = await graph.invoke(
        { jobId: threadId, trigger: 'MANUAL' },
        { configurable: { thread_id: threadId } },
      );
      expect(final.discovered).toBe(4);

      const resumed = buildAiMemeGraph(stubDeps(), { checkpointer: saver });
      const state = await resumed.getState({ configurable: { thread_id: threadId } });
      expect(state.values.discovered).toBe(4);
    },
  );
});

describe('ai-meme coordinator', () => {
  it('runs queued jobs one at a time (DB claim + in-process guard)', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const releases: Array<() => void> = [];
    let active = 0;
    let maxActive = 0;
    const runner = async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => {
        releases.push(resolve);
      });
      active -= 1;
      return { discovered: 1 };
    };
    const coordinator = new AiMemeCoordinator(repo, silentLogger, runner, 'test-instance');

    const first = await coordinator.kick('MANUAL');
    const second = await coordinator.kick('MANUAL');

    await waitFor(async () => (await repo.findById(first.id))?.status === 'RUNNING');
    expect((await repo.findById(second.id))?.status).toBe('QUEUED');
    expect(maxActive).toBe(1);

    // Releasing repeatedly is harmless: each run unblocks the next.
    for (let i = 0; i < 4; i += 1) {
      releases.shift()?.();
      await new Promise((res) => setTimeout(res, 30));
    }

    await waitFor(async () => (await repo.findById(first.id))?.status === 'COMPLETED');
    await waitFor(async () => (await repo.findById(second.id))?.status === 'COMPLETED');
    expect(maxActive).toBe(1);
    expect((await repo.findById(first.id))?.discovered).toBe(1);
  });

  it('marks the job FAILED with the error message when the runner throws', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async () => {
        throw new Error('boom');
      },
      'test-instance',
    );

    const job = await coordinator.kick('MANUAL');
    await waitFor(async () => (await repo.findById(job.id))?.status === 'FAILED');
    const failed = await repo.findById(job.id);
    expect(failed?.error).toContain('boom');
    expect(failed?.lockedBy).toBeNull();
  });

  it('recovers an abandoned RUNNING job whose lock expired (process restart)', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    // Seed the exact stuck shape from the Dec-2026 live DB: RUNNING,
    // locked by a dead instance, lock expiry in the past.
    const abandoned = await repo.create({ trigger: 'SCHEDULED' });
    const seeded = repo.jobs.find((j) => j.id === abandoned.id);
    if (!seeded) throw new Error('seed job missing');
    seeded.status = 'RUNNING';
    seeded.lockedBy = 'api-dead-instance';
    seeded.lockExpiresAt = new Date(Date.now() - 60_000);
    seeded.startedAt = new Date(Date.now() - 3_600_000);

    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async () => ({ discovered: 7 }),
      'test-instance',
    );

    const ticked = await coordinator.tickScheduled();
    expect(ticked?.id).toBe(abandoned.id);
    await waitFor(async () => (await repo.findById(abandoned.id))?.status === 'COMPLETED');

    const recovered = await repo.findById(abandoned.id);
    expect(recovered?.discovered).toBe(7);
    expect(recovered?.lockedBy).toBeNull();
    // No duplicate job was created for the recovery.
    expect(repo.jobs).toHaveLength(1);
  });

  it('extends the job lock via heartbeat while a long run is in flight', async () => {
    const repo = new FakeMemeGenerationJobRepository();
    const expiries: number[] = [];
    const coordinator = new AiMemeCoordinator(
      repo,
      silentLogger,
      async (job) => {
        await new Promise((r) => setTimeout(r, 60));
        expiries.push((await repo.findById(job.id))?.lockExpiresAt?.getTime() ?? 0);
        await new Promise((r) => setTimeout(r, 90));
        expiries.push((await repo.findById(job.id))?.lockExpiresAt?.getTime() ?? 0);
        return {};
      },
      'test-instance',
      25,
    );

    const job = await coordinator.kick('MANUAL');
    await waitFor(async () => (await repo.findById(job.id))?.status === 'COMPLETED');
    expect(expiries).toHaveLength(2);
    expect(expiries[1]).toBeGreaterThan(expiries[0] ?? 0);
  });
});

describe('ai-meme admin API', () => {
  it('rejects unauthenticated and non-admin requests', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const nonAdmin = await registerUser(ctx);

    const anon = await request(ctx.app).post('/api/v1/admin/ai-memes/run-discovery');
    expect(anon.status).toBe(401);

    const forbidden = await nonAdmin.agent.post('/api/v1/admin/ai-memes/run-discovery');
    expect(forbidden.status).toBe(403);

    const statusForbidden = await nonAdmin.agent.get('/api/v1/admin/ai-memes/status');
    expect(statusForbidden.status).toBe(403);
  });

  it('queues a manual run for admins and exposes job status', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });

    const res = await admin.agent.post('/api/v1/admin/ai-memes/run-discovery');
    expect(res.status).toBe(202);
    const jobId = res.body.data.job.id as string;
    expect(res.body.data.job.trigger).toBe('MANUAL');

    await waitFor(async () => (await ctx.aiJobs.findById(jobId))?.status === 'COMPLETED');
    const completed = await ctx.aiJobs.findById(jobId);
    expect(completed?.discovered).toBe(2);
    expect(completed?.candidates).toBe(2);

    const list = await admin.agent.get('/api/v1/admin/ai-memes/jobs?limit=5');
    expect(list.status).toBe(200);
    expect(list.body.data.jobs.map((j: { id: string }) => j.id)).toContain(jobId);

    const one = await admin.agent.get(`/api/v1/admin/ai-memes/jobs/${jobId}`);
    expect(one.status).toBe(200);
    expect(one.body.data.job.id).toBe(jobId);

    const missing = await admin.agent.get(`/api/v1/admin/ai-memes/jobs/${randomUUID()}`);
    expect(missing.status).toBe(404);

    const badId = await admin.agent.get('/api/v1/admin/ai-memes/jobs/not-a-uuid');
    expect(badId.status).toBe(400);

    const status = await admin.agent.get('/api/v1/admin/ai-memes/status');
    expect(status.status).toBe(200);
    expect(status.body.data.enabled).toBe(false);
    expect(status.body.data.autoPublish).toBe(false);
    expect(status.body.data.countsByStatus.COMPLETED).toBeGreaterThanOrEqual(1);
    expect(status.body.data.latestJob.id).toBe(jobId);
  });
});
