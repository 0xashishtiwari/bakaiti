import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createIdeationNode } from '../src/modules/ai-meme-engine/graph/nodes/ideation.node';
import { ideationPrompt } from '../src/modules/ai-meme-engine/providers/llm/llm.interface';
import {
  MemePerformanceService,
  buildPerformanceGuidance,
  hourWindowStart,
  MIN_SAMPLE_POSTS,
} from '../src/modules/ai-meme-engine/services/performance.service';
import { MemeIdeationService } from '../src/modules/ai-meme-engine/services/ideation.service';
import type { TestAgent } from './helpers/fakes';
import {
  FakeMemeIdeaRepository,
  FakeTrendResearchRepository,
  MockLlmProvider,
  buildTestApp,
  makePngBuffer,
  registerUser,
  type TestContext,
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

async function createRealPost(agent: TestAgent, content: string): Promise<string> {
  const res = await agent
    .post('/api/v1/posts')
    .field('type', 'MEME')
    .field('content', content)
    .attach('image', await makePngBuffer(), { filename: 'meme.png', contentType: 'image/png' });
  if (res.status !== 201) throw new Error(`post create failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.post.id as string;
}

async function likePost(agent: TestAgent, postId: string): Promise<void> {
  const res = await agent.post(`/api/v1/posts/${postId}/like`).send({});
  if (res.status !== 200 && res.status !== 201) throw new Error(`like failed: ${res.status}`);
}

async function commentPost(agent: TestAgent, postId: string, content: string): Promise<void> {
  const res = await agent.post(`/api/v1/posts/${postId}/comments`).send({ content });
  if (res.status !== 201) throw new Error(`comment failed: ${res.status} ${JSON.stringify(res.body)}`);
}

interface SeededMeme {
  generatedMemeId: string;
  ideaId: string;
  postId: string;
  sourceTrendId: string;
}

async function seedPublishedMeme(
  ctx: TestContext,
  postId: string,
  dims: { format: string; language: string; humorStyle: string; category: string },
): Promise<SeededMeme> {
  const sourceTrendId = randomUUID();
  const researchId = randomUUID();
  await ctx.trendResearch.upsertByCandidate({
    candidateId: sourceTrendId,
    status: 'QUALIFIED',
    summary: 'research summary',
    verifiedFacts: ['fact one', 'fact two'],
    sources: [{ title: 'src', url: 'https://example.com/a', publishedAt: null }],
    evidenceUrls: ['https://example.com/a'],
    fabricatedRefs: false,
    confidence: 0.8,
    memePotential: 0.7,
    isMemeWorthy: true,
    category: dims.category,
    searchCalls: 3,
    llmCalls: 1,
  });
  const idea = await ctx.memeIdeas.upsertByDedupeKey({
    sourceTrendId,
    researchId,
    title: `Idea ${dims.format}`,
    caption: 'caption',
    setup: 's',
    punchline: 'p',
    format: dims.format,
    targetAudience: 'Students',
    language: dims.language,
    humorStyle: dims.humorStyle,
    contextSummary: 'ctx',
    confidence: 0.8,
    status: 'ACCEPTED',
    qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.8 },
    dedupeKey: `perf-${randomUUID()}`,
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
    status: 'PUBLISHED',
    qualityScores: {},
    rejectionReasons: [],
  });
  const row = ctx.generatedMemes.rows.find((r) => r.id === meme.id)!;
  row.postId = postId;
  return { generatedMemeId: meme.id, ideaId: idea.id, postId, sourceTrendId };
}

async function seedEngagement(
  ctx: TestContext,
  agents: TestAgent[],
  dims: { format: string; language: string; humorStyle: string; category: string },
  likes: number,
  comments: number,
): Promise<SeededMeme> {
  const author = agents[0]!;
  const postId = await createRealPost(author, `post ${dims.format} ${randomUUID().slice(0, 6)}`);
  for (let i = 0; i < likes; i += 1) {
    await likePost(agents[(i % (agents.length - 1)) + 1]!, postId);
  }
  for (let i = 0; i < comments; i += 1) {
    await commentPost(agents[(i % (agents.length - 1)) + 1]!, postId, `comment ${i}`);
  }
  return seedPublishedMeme(ctx, postId, dims);
}

function performanceService(ctx: TestContext): MemePerformanceService {
  // Rebuild a service over the same fakes the app was wired with is not
  // exposed; tests drive collection through the admin API instead and use
  // this only where noted. (Kept for type clarity in helpers below.)
  void ctx;
  throw new Error('use admin API');
}

describe('performance snapshots', () => {
  it('collects real like/comment counts with denormalized dimensions; views/shares null', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const author = await registerUser(ctx);
    const fan1 = await registerUser(ctx);
    const fan2 = await registerUser(ctx);
    const seeded = await seedEngagement(
      ctx,
      [author.agent, fan1.agent, fan2.agent],
      { format: 'POV reaction', language: 'hinglish', humorStyle: 'relatable', category: 'Cricket' },
      2,
      1,
    );

    const res = await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(res.status).toBe(201);
    expect(res.body.data.collected).toBe(1);

    expect(ctx.memePerformance.rows).toHaveLength(1);
    const snap = ctx.memePerformance.rows[0]!;
    expect(snap.postId).toBe(seeded.postId);
    expect(snap.generatedMemeId).toBe(seeded.generatedMemeId);
    expect(snap.likes).toBe(2);
    expect(snap.comments).toBe(1);
    // Not tracked by BAKAITI: unavailable (null), never invented as zero.
    expect(snap.views).toBeNull();
    expect(snap.shares).toBeNull();
    expect(snap.format).toBe('POV reaction');
    expect(snap.language).toBe('hinglish');
    expect(snap.humorStyle).toBe('relatable');
    expect(snap.category).toBe('Cricket');

    const history = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${seeded.generatedMemeId}/performance`);
    expect(history.status).toBe(200);
    expect(history.body.data.snapshots).toHaveLength(1);
    expect(history.body.data.snapshots[0].likes).toBe(2);
  });

  it('same-hour recollection upserts (no duplicates); next hour is a new snapshot', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const author = await registerUser(ctx);
    const fan = await registerUser(ctx);
    const seeded = await seedEngagement(
      ctx,
      [author.agent, fan.agent, author.agent],
      { format: 'POV reaction', language: 'en', humorStyle: 'dry', category: 'Tech' },
      1,
      0,
    );

    await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    const lateFan = await registerUser(ctx);
    await likePost(lateFan.agent, seeded.postId);
    // Second collection in the same hour updates the same row.
    const again = await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(again.status).toBe(201);
    const forPost = ctx.memePerformance.rows.filter((r) => r.postId === seeded.postId);
    expect(forPost).toHaveLength(1);
    expect(forPost[0]!.likes).toBe(2);

    // A new hourly window (next hour) creates a distinct snapshot row.
    const nextHour = new Date(hourWindowStart(new Date()).getTime() + 60 * 60 * 1000);
    const svc = new MemePerformanceService({
      snapshots: ctx.memePerformance,
      generated: ctx.generatedMemes,
      ideas: ctx.memeIdeas,
      research: ctx.trendResearch,
      likes: { countByPost: async (postId: string) =>
        [...ctx.db.likes].filter((l) => l.postId === postId).length },
      comments: { countByPost: async (postId: string) =>
        [...ctx.db.comments.values()].filter((c) => c.postId === postId).length },
      logger: silentLogger,
    });
    await svc.collect(nextHour);
    expect(ctx.memePerformance.rows.filter((r) => r.postId === seeded.postId)).toHaveLength(2);
  });

  it('surfaces DB failures on collect and stores nothing', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const author = await registerUser(ctx);
    await seedEngagement(
      ctx,
      [author.agent, author.agent, author.agent],
      { format: 'POV reaction', language: 'en', humorStyle: 'dry', category: 'Tech' },
      0,
      0,
    );
    ctx.memePerformance.failUpsert = true;
    const res = await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(res.status).toBe(500);
    expect(ctx.memePerformance.rows).toEqual([]);
  });

  it('requires admin auth for collect/dashboard and 404s unknown memes', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const nonAdmin = await registerUser(ctx);

    const anon = await request(ctx.app).post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(anon.status).toBe(401);
    const forbiddenDash = await nonAdmin.agent.get('/api/v1/admin/ai-memes/performance');
    expect(forbiddenDash.status).toBe(403);
    const forbiddenCollect = await nonAdmin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(forbiddenCollect.status).toBe(403);

    const missing = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${randomUUID()}/performance`);
    expect(missing.status).toBe(404);
    void performanceService;
  });
});

describe('aggregation accuracy + small-sample flags', () => {
  async function seedDashboard(ctx: TestContext, admin: { agent: TestAgent }) {
    const author = await registerUser(ctx);
    const fans = [await registerUser(ctx), await registerUser(ctx), await registerUser(ctx), await registerUser(ctx)];
    const agents = [author.agent, ...fans.map((f) => f.agent)];
    const pov = { format: 'POV reaction', language: 'hinglish', humorStyle: 'relatable', category: 'Cricket' };
    // POV reaction: engagement 12, 6, 0 (likes+comments)
    await seedEngagement(ctx, agents, pov, 4, 2); // 6? -> likes unique users: fans 4 -> but likes capped by distinct users
    await seedEngagement(ctx, agents, pov, 3, 1);
    await seedEngagement(ctx, agents, pov, 0, 0);
    // single 'comic' post engagement 20 via 4 fans liking + comments (distinct like users = 4 fans)
    await seedEngagement(
      ctx,
      agents,
      { format: 'comic', language: 'en', humorStyle: 'dry', category: 'Tech' },
      4,
      2,
    );
    const collect = await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});
    expect(collect.status).toBe(201);
    const dash = await admin.agent.get('/api/v1/admin/ai-memes/performance');
    expect(dash.status).toBe(200);
    return dash.body.data.dashboard as {
      publishedMemes: number;
      totalLikes: number;
      totalComments: number;
      metricsAvailable: { views: boolean; shares: boolean };
      byFormat: Array<{ key: string; posts: number; avgEngagement: number; medianEngagement: number; lowSample: boolean }>;
      byCategory: Array<{ key: string; posts: number; lowSample: boolean }>;
    };
  }

  it('aggregates latest snapshots with exact averages/medians and low-sample flags', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const dashboard = await seedDashboard(ctx, admin);

    expect(dashboard.publishedMemes).toBe(4);
    expect(dashboard.metricsAvailable.views).toBe(false);
    expect(dashboard.metricsAvailable.shares).toBe(false);

    const pov = dashboard.byFormat.find((f) => f.key === 'POV reaction')!;
    // engagements: 6, 4, 0 -> avg 10/3=3.33, median 4
    expect(pov.posts).toBe(3);
    expect(pov.avgEngagement).toBe(3.33);
    expect(pov.medianEngagement).toBe(4);
    expect(pov.lowSample).toBe(false);

    const comic = dashboard.byFormat.find((f) => f.key === 'comic')!;
    expect(comic.posts).toBe(1);
    expect(comic.lowSample).toBe(true);

    const cricket = dashboard.byCategory.find((c) => c.key === 'Cricket')!;
    expect(cricket.posts).toBe(3);
    expect(cricket.lowSample).toBe(false);
    expect(MIN_SAMPLE_POSTS).toBe(3);
    void dashboard;
  });

  it('uses only the latest snapshot per post after further engagement', async () => {
    const ctx = buildTestApp({ adminEmails: ['admin@example.com'] });
    const admin = await registerUser(ctx, { email: 'admin@example.com' });
    const author = await registerUser(ctx);
    const fan = await registerUser(ctx);
    const seeded = await seedEngagement(
      ctx,
      [author.agent, fan.agent, author.agent],
      { format: 'POV reaction', language: 'en', humorStyle: 'dry', category: 'Tech' },
      1,
      0,
    );
    await admin.agent.post('/api/v1/admin/ai-memes/performance/collect').send({});

    const svc = new MemePerformanceService({
      snapshots: ctx.memePerformance,
      generated: ctx.generatedMemes,
      ideas: ctx.memeIdeas,
      research: ctx.trendResearch,
      likes: { countByPost: async (postId: string) => [...ctx.db.likes].filter((l) => l.postId === postId).length },
      comments: { countByPost: async (postId: string) =>
        [...ctx.db.comments.values()].filter((c) => c.postId === postId).length },
      logger: silentLogger,
    });
    await likePost(fan.agent, seeded.postId).catch(() => undefined); // already liked; no-op
    await svc.collect(new Date(hourWindowStart(new Date()).getTime() + 60 * 60 * 1000));
    const dashboard = await svc.getDashboard();
    const latest = dashboard.latestByPost.find((s) => s.postId === seeded.postId)!;
    expect(latest.likes).toBe(1);
    expect(dashboard.publishedMemes).toBe(1);
    expect(dashboard.snapshots).toBe(2);
  });
});

describe('performance guidance (feedback loop)', () => {
  const baseDashboard = {
    publishedMemes: 6,
    snapshots: 6,
    totalLikes: 60,
    totalComments: 12,
    avgEngagement: 12,
    metricsAvailable: { likes: true as const, comments: true as const, views: false as const, shares: false as const },
    byFormat: [
      { key: 'POV reaction', posts: 4, avgLikes: 9, avgComments: 2, avgEngagement: 11, medianEngagement: 11, lowSample: false },
      { key: 'comic', posts: 2, avgLikes: 50, avgComments: 0, avgEngagement: 50, medianEngagement: 50, lowSample: true },
    ],
    byLanguage: [],
    byHumorStyle: [],
    byCategory: [],
    latestByPost: [],
  };

  it('cites only sufficient-sample dimensions and frames correlation honestly', () => {
    const guidance = buildPerformanceGuidance(baseDashboard);
    expect(guidance).toBeTruthy();
    expect(guidance).toContain('POV reaction');
    expect(guidance).not.toContain('comic (n=2'); // low-sample excluded despite higher average
    expect(guidance).toContain('NOT causation');
  });

  it('returns null when every dimension is below the sample threshold', () => {
    const thin = {
      ...baseDashboard,
      byFormat: [{ key: 'POV reaction', posts: 1, avgLikes: 5, avgComments: 0, avgEngagement: 5, medianEngagement: 5, lowSample: true }],
    };
    expect(buildPerformanceGuidance(thin)).toBeNull();
  });

  it('appears in the shared ideation prompt only when provided', () => {
    const input = {
      candidate: { id: 'c1', name: 'Match', description: null, category: 'Cricket', region: 'IN', source: 'X', sourceUrl: null },
      research: {
        researchId: 'r1', summary: 's', verifiedFacts: ['f'], sources: [], category: 'Cricket',
        region: 'IN', language: 'hinglish', confidence: 0.8, memePotential: 0.7,
      },
      count: 3,
      existingConcepts: [],
    };
    const without = ideationPrompt(input);
    expect(without).not.toContain('Historical BAKAITI performance');
    const withGuidance = ideationPrompt({ ...input, performanceGuidance: 'GUIDANCE-BLOCK' });
    expect(withGuidance).toContain('GUIDANCE-BLOCK');
  });

  it('ideation node forwards guidance to the provider and degrades on failure', async () => {
    const researchRepo = new FakeTrendResearchRepository();
    const ideaRepo = new FakeMemeIdeaRepository();
    const llm = new MockLlmProvider();
    await researchRepo.upsertByCandidate({
      candidateId: 'c1', status: 'QUALIFIED', summary: 's', verifiedFacts: ['f1', 'f2'],
      sources: [{ title: 't', url: 'https://example.com', publishedAt: null }], evidenceUrls: ['https://example.com'], fabricatedRefs: false, confidence: 0.9, memePotential: 0.9,
      isMemeWorthy: true, category: 'Cricket', searchCalls: 1, llmCalls: 1,
    });
    const node = createIdeationNode({
      ideation: new MemeIdeationService({ llm, logger: silentLogger }),
      researchRepo,
      ideaRepo,
      conceptsPerTrend: 3,
      qualityThreshold: 0.55,
      logger: silentLogger,
      performanceGuidance: async () => 'GUIDANCE-BLOCK',
    });
    const state = {
      jobId: 'job-perf',
      queue: [{
        id: 'c1', name: 'Match', category: 'Cricket', region: 'IN', source: 'X',
        trendScore: 90, status: 'AWAITING_REVIEW', description: null, confidence: 0.8, sourceUrl: null,
      }],
    } as unknown as Parameters<ReturnType<typeof createIdeationNode>>[0];
    await node(state);
    expect(llm.ideationCalls[0]?.performanceGuidance).toBe('GUIDANCE-BLOCK');

    // Guidance provider failure must not block ideation.
    const failingNode = createIdeationNode({
      ideation: new MemeIdeationService({ llm, logger: silentLogger }),
      researchRepo,
      ideaRepo: new FakeMemeIdeaRepository(),
      conceptsPerTrend: 3,
      qualityThreshold: 0.55,
      logger: silentLogger,
      performanceGuidance: async () => {
        throw new Error('snapshots down');
      },
    });
    const before = llm.ideationCalls.length;
    await failingNode(state);
    expect(llm.ideationCalls.length).toBeGreaterThan(before);
    expect(llm.ideationCalls[llm.ideationCalls.length - 1]?.performanceGuidance).toBeNull();
  });
});
