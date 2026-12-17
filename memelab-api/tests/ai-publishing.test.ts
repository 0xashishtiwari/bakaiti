import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import sharp from 'sharp';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGenerationNode } from '../src/modules/ai-meme-engine/graph/nodes/generation.node';
import { MemeGenerationService } from '../src/modules/ai-meme-engine/services/generation.service';
import type { GeneratedMemeRecord } from '../src/types/domain';
import {
  FakeGeneratedMemeRepository,
  FakeMemeIdeaRepository,
  FakeTrendResearchRepository,
  MockCloudinaryService,
  buildTestApp,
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

const CANDIDATE_ID = randomUUID();
const RESEARCH_ID = randomUUID();

async function imageBuffer(): Promise<Buffer> {
  return sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 30, g: 80, b: 160 } },
  })
    .jpeg()
    .toBuffer();
}

function stubFetch(buffer: Buffer): void {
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

afterEach(() => {
  vi.unstubAllGlobals();
});

async function seedIdea(
  ctx: TestContext,
  overrides: { caption?: string; status?: string } = {},
): Promise<string> {
  const idea = await ctx.memeIdeas.upsertByDedupeKey({
    sourceTrendId: CANDIDATE_ID,
    researchId: RESEARCH_ID,
    title: 'Seeded Idea',
    caption: overrides.caption ?? 'Seed caption for publish',
    setup: 's',
    punchline: 'p',
    format: 'POV',
    targetAudience: 'Students',
    language: 'hinglish',
    humorStyle: 'relatable',
    contextSummary: 'ctx',
    confidence: 0.8,
    status: overrides.status ?? 'ACCEPTED',
    qualityScores: { relevance: 0.8, originality: 0.9, humor: 0.8, clarity: 1, culturalSuitability: 1, overall: 0.8 },
    rejectionReasons: overrides.status === 'REJECTED' ? ['LANGUAGE_MISMATCH'] : null,
    dedupeKey: `seed-${randomUUID()}`,
    provider: 'mock',
    model: 'mock-1',
  });
  return idea.id;
}

async function seedMeme(
  ctx: TestContext,
  ideaId: string,
  overrides: Partial<GeneratedMemeRecord> = {},
): Promise<GeneratedMemeRecord> {
  const status = overrides.status ?? 'PENDING_REVIEW';
  return ctx.generatedMemes.upsertByIdeaId({
    ideaId,
    researchId: RESEARCH_ID,
    sourceTrendId: CANDIDATE_ID,
    method: overrides.method ?? 'C_TYPOGRAPHY',
    templateId: overrides.templateId ?? null,
    templateSource: overrides.templateSource ?? null,
    templateSourceUrl: overrides.templateSourceUrl ?? null,
    attribution: overrides.attribution ?? null,
    rightsStatus: overrides.rightsStatus ?? 'ORIGINAL',
    rightsBasis: overrides.rightsBasis ?? 'original-programmatic-render',
    imageUrl:
      overrides.imageUrl ??
      (status === 'FAILED' ? null : 'https://res.cloudinary.com/test/image/upload/meme.jpg'),
    imagePublicId: overrides.imagePublicId ?? (status === 'FAILED' ? null : 'memelab/ai-memes/meme'),
    width: 1200,
    height: 1200,
    format: 'png',
    status,
    qualityScores: { dimensionsOk: true },
    rejectionReasons: status === 'FAILED' ? ['UPLOAD_FAILED'] : [],
  });
}

async function adminCtx(email = 'admin@example.com') {
  const ctx = buildTestApp({ adminEmails: [email] });
  const admin = await registerUser(ctx, { email });
  return { ctx, admin };
}

const approve = (ctx: TestContext, agent: ReturnType<typeof request.agent>, id: string, reason?: string) =>
  agent.post(`/api/v1/admin/ai-memes/generated/${id}/approve`).send(reason ? { reason } : {});
const publish = (agent: ReturnType<typeof request.agent>, id: string) =>
  agent.post(`/api/v1/admin/ai-memes/generated/${id}/publish`).send({});

describe('review lifecycle + publishing', () => {
  it('happy path: approve (no publish) → explicit publish → live BAKAITI post', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const ideaId = await seedIdea(ctx, { caption: 'Seed caption for publish' });
    const meme = await seedMeme(ctx, ideaId);

    const approved = await approve(ctx, admin.agent, meme.id, 'Looks good');
    expect(approved.status).toBe(200);
    expect(approved.body.data.meme.status).toBe('APPROVED');
    expect(approved.body.data.meme.reviewedBy).toBe(admin.user.id);
    // Approval alone must NOT publish.
    expect(ctx.db.posts.size).toBe(0);
    expect((await ctx.generatedMemes.findById(meme.id))?.postId).toBeNull();

    // Non-admin post creation API untouched; publish via admin action.
    const published = await publish(admin.agent, meme.id);
    expect(published.status).toBe(201);
    expect(published.body.data.meme.status).toBe('PUBLISHED');
    expect(published.body.data.meme.postId).toBe(published.body.data.post.id);
    expect(published.body.data.meme.publishedBy).toBe(admin.user.id);
    expect(published.body.data.meme.publishedAt).toBeTruthy();
    expect(ctx.db.posts.size).toBe(1);

    // Canonical PostsService product: bot author, caption content, own asset.
    const post = published.body.data.post;
    expect(post.type).toBe('MEME');
    expect(post.content).toBe('Seed caption for publish');
    expect(post.author.username).toBe('bakaiti');
    expect(post.imageUrl).toContain('res.cloudinary.com');

    // Visible in the public feed and fetchable as a normal post.
    const feed = await request(ctx.app).get('/api/v1/posts');
    expect(feed.status).toBe(200);
    expect(feed.body.data.posts.map((p: { id: string }) => p.id)).toContain(post.id);
    const single = await request(ctx.app).get(`/api/v1/posts/${post.id}`);
    expect(single.status).toBe(200);
    expect(single.body.data.post.author.username).toBe('bakaiti');

    // Audit history: APPROVED then PUBLISHED, both by the admin.
    const detail = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${meme.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.events.map((e: { action: string }) => e.action)).toEqual(['APPROVED', 'PUBLISHED']);
    expect(detail.body.data.events[0].actorId).toBe(admin.user.id);
    expect(detail.body.data.events[0].reason).toBe('Looks good');
    expect(detail.body.data.events[1].postId).toBe(post.id);
    expect(detail.body.data.idea.caption).toBe('Seed caption for publish');
  });

  it('publish without approval is refused for PENDING_REVIEW, REJECTED and FAILED', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());

    for (const status of ['PENDING_REVIEW', 'REJECTED', 'FAILED'] as const) {
      const meme = await seedMeme(ctx, await seedIdea(ctx), { status });
      const res = await publish(admin.agent, meme.id);
      expect(res.status).toBe(409);
      expect((await ctx.generatedMemes.findById(meme.id))?.postId).toBeNull();
    }
    expect(ctx.db.posts.size).toBe(0);
  });

  it('duplicate publish returns the existing post without creating another', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    const first = await publish(admin.agent, meme.id);
    expect(first.status).toBe(201);
    const second = await publish(admin.agent, meme.id);
    expect(second.status).toBe(200);
    expect(second.body.data.post.id).toBe(first.body.data.post.id);
    expect(second.body.data.meme.status).toBe('PUBLISHED');
    expect(ctx.db.posts.size).toBe(1);
  });

  it('concurrent publish attempts create exactly one post', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    const [a, b] = await Promise.all([publish(admin.agent, meme.id), publish(admin.agent, meme.id)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses.some((s) => s === 201)).toBe(true);
    for (const res of [a, b]) {
      expect([200, 201, 409]).toContain(res.status);
    }
    expect(ctx.db.posts.size).toBe(1);
    const stored = await ctx.generatedMemes.findById(meme.id);
    expect(stored?.status).toBe('PUBLISHED');
    expect(stored?.postId).toBe([...ctx.db.posts.keys()][0]);
  });

  it('compensates when linking the created post fails, and retry then succeeds', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    ctx.generatedMemes.failCompletePublish = true;
    const failed = await publish(admin.agent, meme.id);
    expect(failed.status).toBe(500);
    // The just-created post was deleted; no orphan post or duplicate asset post remains.
    expect(ctx.db.posts.size).toBe(0);
    const afterFail = await ctx.generatedMemes.findById(meme.id);
    expect(afterFail?.status).toBe('APPROVED');
    expect(afterFail?.postId).toBeNull();
    const eventsAfterFail = await ctx.generatedMemes.listEvents(meme.id);
    expect(eventsAfterFail.map((e) => e.action)).toEqual(['PUBLISH_FAILED']);

    ctx.generatedMemes.failCompletePublish = false;
    const retried = await publish(admin.agent, meme.id);
    expect(retried.status).toBe(201);
    expect(ctx.db.posts.size).toBe(1);
    expect((await ctx.generatedMemes.findById(meme.id))?.status).toBe('PUBLISHED');
    const events = await ctx.generatedMemes.listEvents(meme.id);
    expect(events.map((e) => e.action)).toEqual(['PUBLISH_FAILED', 'PUBLISHED']);
  });

  it('blocks publishing when rights metadata is missing (Method A without provenance)', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx), {
      status: 'APPROVED',
      method: 'A_TEMPLATE',
      rightsStatus: 'TEMPLATE_CLEARED',
      rightsBasis: null,
      templateId: null,
      templateSource: null,
      attribution: null,
    });

    const res = await publish(admin.agent, meme.id);
    expect(res.status).toBe(422);
    expect(ctx.db.posts.size).toBe(0);
    expect((await ctx.generatedMemes.findById(meme.id))?.status).toBe('APPROVED');
    const events = await ctx.generatedMemes.listEvents(meme.id);
    expect(events).toHaveLength(1);
    expect(events[0]!.action).toBe('PUBLISH_FAILED');
    expect(events[0]!.reason).toContain('MISSING_RIGHTS_METADATA');
  });

  it('includes template attribution in the published post content', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx, { caption: 'Drake caption' }), {
      status: 'APPROVED',
      method: 'A_TEMPLATE',
      rightsStatus: 'TEMPLATE_CLEARED',
      rightsBasis: 'promoted:IMGFLIP',
      templateId: randomUUID(),
      templateSource: 'IMGFLIP',
      attribution: 'Template via Imgflip (id 181913649)',
    });

    const res = await publish(admin.agent, meme.id);
    expect(res.status).toBe(201);
    expect(res.body.data.post.content).toContain('Drake caption');
    expect(res.body.data.post.content).toContain('Template credit: Template via Imgflip (id 181913649)');
  });

  it('blocks publishing when the source idea is no longer ACCEPTED', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx, { status: 'REJECTED' }), { status: 'APPROVED' });

    const res = await publish(admin.agent, meme.id);
    expect(res.status).toBe(409);
    expect(ctx.db.posts.size).toBe(0);
    const events = await ctx.generatedMemes.listEvents(meme.id);
    expect(events[0]!.reason).toContain('SOURCE_IDEA_NOT_ACCEPTED');
  });

  it('rolls back to APPROVED when the generated image bytes are corrupted at publish time', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(Buffer.from('definitely not an image'));
    const meme = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    const failed = await publish(admin.agent, meme.id);
    expect(failed.status).toBe(400);
    expect(ctx.db.posts.size).toBe(0);
    expect((await ctx.generatedMemes.findById(meme.id))?.status).toBe('APPROVED');

    stubFetch(await imageBuffer());
    const retried = await publish(admin.agent, meme.id);
    expect(retried.status).toBe(201);
    expect(ctx.db.posts.size).toBe(1);
  });

  it('reject lifecycle: APPROVED → REJECTED blocks publish; PUBLISHED cannot be rejected', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const meme = await seedMeme(ctx, await seedIdea(ctx));

    await approve(ctx, admin.agent, meme.id);
    const rejected = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${meme.id}/reject`).send({ reason: 'Not funny' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.meme.status).toBe('REJECTED');
    expect(rejected.body.data.meme.reviewReason).toBe('Not funny');

    const pub = await publish(admin.agent, meme.id);
    expect(pub.status).toBe(409);
    const reapprove = await approve(ctx, admin.agent, meme.id);
    expect(reapprove.status).toBe(409);
    expect(ctx.db.posts.size).toBe(0);

    const other = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });
    const published = await publish(admin.agent, other.id);
    expect(published.status).toBe(201);
    const rejectPublished = await admin.agent
      .post(`/api/v1/admin/ai-memes/generated/${other.id}/reject`)
      .send({});
    expect(rejectPublished.status).toBe(409);
    expect((await ctx.generatedMemes.findById(other.id))?.status).toBe('PUBLISHED');
  });

  it('records reviewer notes in the audit history without changing status', async () => {
    const { ctx, admin } = await adminCtx();
    const meme = await seedMeme(ctx, await seedIdea(ctx));

    const note = await admin.agent
      .post(`/api/v1/admin/ai-memes/generated/${meme.id}/notes`)
      .send({ note: 'Check caption spelling before approval' });
    expect(note.status).toBe(201);
    expect(note.body.data.event.action).toBe('NOTE');
    expect(note.body.data.event.actorId).toBe(admin.user.id);
    expect((await ctx.generatedMemes.findById(meme.id))?.status).toBe('PENDING_REVIEW');

    await approve(ctx, admin.agent, meme.id, 'Approved after check');
    const detail = await admin.agent.get(`/api/v1/admin/ai-memes/generated/${meme.id}`);
    expect(detail.body.data.events.map((e: { action: string }) => e.action)).toEqual(['NOTE', 'APPROVED']);
    expect(detail.body.data.events[1].reason).toBe('Approved after check');

    const empty = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${meme.id}/notes`).send({ note: '  ' });
    expect(empty.status).toBe(400);
  });

  it('uses one bot author identity across multiple publishes', async () => {
    const { ctx, admin } = await adminCtx();
    stubFetch(await imageBuffer());
    const first = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });
    const second = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    const a = await publish(admin.agent, first.id);
    const b = await publish(admin.agent, second.id);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.data.post.author.id).toBe(b.body.data.post.author.id);
    expect(a.body.data.post.author.username).toBe('bakaiti');
    const bots = [...ctx.db.users.values()].filter((u) => u.username === 'bakaiti');
    expect(bots).toHaveLength(1);
    expect(ctx.db.posts.size).toBe(2);
  });

  it('rejects unauthenticated and non-admin publish/approve/notes calls', async () => {
    const { ctx, admin } = await adminCtx();
    const nonAdmin = await registerUser(ctx);
    const meme = await seedMeme(ctx, await seedIdea(ctx), { status: 'APPROVED' });

    const anon = await request(ctx.app).post(`/api/v1/admin/ai-memes/generated/${meme.id}/publish`).send({});
    expect(anon.status).toBe(401);

    const forbiddenPublish = await publish(nonAdmin.agent, meme.id);
    expect(forbiddenPublish.status).toBe(403);
    const forbiddenNote = await nonAdmin.agent
      .post(`/api/v1/admin/ai-memes/generated/${meme.id}/notes`)
      .send({ note: 'sneaky' });
    expect(forbiddenNote.status).toBe(403);
    const forbiddenList = await nonAdmin.agent.get('/api/v1/admin/ai-memes/generated');
    expect(forbiddenList.status).toBe(403);
    expect(ctx.db.posts.size).toBe(0);
    void admin;
  });

  it('404s on unknown meme ids for publish and notes', async () => {
    const { admin } = await adminCtx();
    const missing = randomUUID();
    const pub = await publish(admin.agent, missing);
    expect(pub.status).toBe(404);
    const note = await admin.agent.post(`/api/v1/admin/ai-memes/generated/${missing}/notes`).send({ note: 'x' });
    expect(note.status).toBe(404);
  });
});

describe('generation node skips published memes', () => {
  it('never regenerates over a PUBLISHED row', async () => {
    const generatedRepo = new FakeGeneratedMemeRepository();
    const ideaRepo = new FakeMemeIdeaRepository();
    const cloudinary = new MockCloudinaryService();
    const idea = await ideaRepo.upsertByDedupeKey({
      sourceTrendId: CANDIDATE_ID,
      researchId: RESEARCH_ID,
      title: 't',
      caption: 'c',
      setup: 's',
      punchline: 'p',
      format: 'f',
      targetAudience: 'a',
      language: 'en',
      humorStyle: 'h',
      contextSummary: 'ctx',
      confidence: 0.9,
      status: 'ACCEPTED',
      qualityScores: { relevance: 1, originality: 1, humor: 1, clarity: 1, culturalSuitability: 1, overall: 1 },
      dedupeKey: 'k1',
      provider: 'mock',
      model: 'm',
    });
    const published = await generatedRepo.upsertByIdeaId({
      ideaId: idea.id,
      researchId: RESEARCH_ID,
      sourceTrendId: CANDIDATE_ID,
      method: 'C_TYPOGRAPHY',
      rightsStatus: 'ORIGINAL',
      imageUrl: 'https://res.cloudinary.com/test/image/upload/meme.jpg',
      imagePublicId: 'memelab/ai-memes/meme',
      status: 'PUBLISHED',
      qualityScores: {},
      rejectionReasons: [],
    });
    // Stamp the publish linkage the way completePublish would.
    const row = generatedRepo.rows.find((r) => r.id === published.id)!;
    row.postId = randomUUID();

    const node = createGenerationNode({
      generation: new MemeGenerationService({
        templates: { list: async () => ({ templates: [], total: 0 }) },
        logger: silentLogger,
      }),
      generatedRepo,
      ideaRepo,
      researchRepo: new FakeTrendResearchRepository(),
      cloudinary,
      maxMemesPerCycle: 3,
      logger: silentLogger,
    });
    const state = {
      jobId: randomUUID(),
      queue: [{ id: CANDIDATE_ID, category: 'Cricket', name: 'trend' }],
    } as unknown as Parameters<ReturnType<typeof createGenerationNode>>[0];
    const result = await node(state);
    expect(result.generated).toBe(0);
    expect(result.imageCalls).toBe(0);
    expect(cloudinary.uploads).toEqual([]);
    expect(generatedRepo.rows).toHaveLength(1);
    expect(generatedRepo.rows[0]!.status).toBe('PUBLISHED');
  });
});
