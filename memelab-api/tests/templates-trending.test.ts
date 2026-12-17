import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { parseTemplateSeedData } from '../prisma/seed';
import { computeTrendingScore } from '../src/modules/trending/trending.service';
import { buildTestApp, createTextPost, registerUser } from './helpers/fakes';

describe('templates', () => {
  function seedTemplates(ctx: ReturnType<typeof buildTestApp>) {
    const drake = ctx.db.addTemplate({ name: 'Drake Hotline', category: 'classic' });
    const distracted = ctx.db.addTemplate({ name: 'Distracted Boyfriend', category: 'classic' });
    const twoButtons = ctx.db.addTemplate({ name: 'Two Buttons', category: 'reaction' });
    const hidden = ctx.db.addTemplate({ name: 'Hidden Draft', category: 'reaction', isActive: false });
    return { drake, distracted, twoButtons, hidden };
  }

  it('lists only active templates with pagination metadata', async () => {
    const ctx = buildTestApp();
    seedTemplates(ctx);

    const res = await request(ctx.app).get('/api/v1/templates?page=1&limit=2');
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(3);
    expect(res.body.data.templates).toHaveLength(2);
    expect(res.body.data.totalPages).toBe(2);
    for (const t of res.body.data.templates) expect(t.isActive).toBe(true);
  });

  it('searches by name case-insensitively', async () => {
    const ctx = buildTestApp();
    seedTemplates(ctx);
    const res = await request(ctx.app).get('/api/v1/templates?search=dRAKE');
    expect(res.status).toBe(200);
    expect(res.body.data.templates).toHaveLength(1);
    expect(res.body.data.templates[0].name).toBe('Drake Hotline');
  });

  it('filters by category', async () => {
    const ctx = buildTestApp();
    seedTemplates(ctx);
    const res = await request(ctx.app).get('/api/v1/templates?category=reaction');
    expect(res.body.data.templates).toHaveLength(1);
    expect(res.body.data.templates[0].name).toBe('Two Buttons');
  });

  it('lists distinct active categories', async () => {
    const ctx = buildTestApp();
    seedTemplates(ctx);
    const res = await request(ctx.app).get('/api/v1/templates/categories');
    expect(res.status).toBe(200);
    expect(res.body.data.categories).toEqual(['classic', 'reaction']);
  });

  it('gets a template by id and hides inactive ones', async () => {
    const ctx = buildTestApp();
    const { drake, hidden } = seedTemplates(ctx);

    const ok = await request(ctx.app).get(`/api/v1/templates/${drake.id}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.template.name).toBe('Drake Hotline');

    const inactive = await request(ctx.app).get(`/api/v1/templates/${hidden.id}`);
    expect(inactive.status).toBe(404);
  });
});

describe('template seed parsing', () => {
  it('parses valid TEMPLATE_SEED_DATA and rejects malformed entries', () => {
    expect(parseTemplateSeedData(undefined)).toEqual([]);
    expect(parseTemplateSeedData('')).toEqual([]);
    const parsed = parseTemplateSeedData(
      '[{"name":"Drake","imageUrl":"https://example.test/d.jpg","category":"classic","imagePublicId":"memelab/templates/drake"}]',
    );
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.imagePublicId).toBe('memelab/templates/drake');
    expect(() => parseTemplateSeedData('[{"name":"Missing URL"}]')).toThrow();
    expect(() => parseTemplateSeedData('not json')).toThrow();
  });
});

describe('trending', () => {
  it('score rewards comments over likes and recent over old', () => {
    const now = new Date('2026-01-15T12:00:00Z');
    const fresh = new Date('2026-01-15T11:00:00Z');
    const old = new Date('2026-01-01T12:00:00Z');

    // A comment (weight 2) beats a like (weight 1) at the same age.
    expect(computeTrendingScore(0, 1, fresh, now)).toBeGreaterThan(
      computeTrendingScore(1, 0, fresh, now),
    );
    // Same engagement: fresh beats old (time decay).
    expect(computeTrendingScore(5, 0, fresh, now)).toBeGreaterThan(
      computeTrendingScore(5, 0, old, now),
    );
    // No engagement scores zero.
    expect(computeTrendingScore(0, 0, fresh, now)).toBe(0);
  });

  it('returns posts ranked by time-decayed engagement', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'xara_1' });
    const fan = await registerUser(ctx, { username: 'yann_1' });

    const now = Date.now();
    const hour = 3_600_000;
    const day = 24 * hour;

    // Old but liked twice (20 days ago).
    const oldPost = await createTextPost(owner.agent, 'old popular');
    ctx.db.backdatePost(oldPost.id, new Date(now - 20 * day));
    await fan.agent.post(`/api/v1/posts/${oldPost.id}/like`);
    await owner.agent.post(`/api/v1/posts/${oldPost.id}/like`);

    // Fresh, one like (just now).
    const likedPost = await createTextPost(owner.agent, 'fresh liked');
    await fan.agent.post(`/api/v1/posts/${likedPost.id}/like`);

    // Fresh-ish, one comment (1h ago) — comment weight beats a single like.
    const commentedPost = await createTextPost(owner.agent, 'fresh commented');
    ctx.db.backdatePost(commentedPost.id, new Date(now - hour));
    await fan.agent.post(`/api/v1/posts/${commentedPost.id}/comments`).send({ content: 'nice' });

    const res = await request(ctx.app).get('/api/v1/trending');
    expect(res.status).toBe(200);
    const ids = res.body.data.posts.map((p: { id: string }) => p.id);
    expect(ids[0]).toBe(commentedPost.id);
    expect(ids[1]).toBe(likedPost.id);
    expect(ids[2]).toBe(oldPost.id);

    const scores = res.body.data.posts.map((p: { score: number }) => p.score);
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i - 1]).toBeGreaterThan(scores[i] as number);
    }
    const top = res.body.data.posts[0];
    expect(top.author.username).toBe('xara_1');
    expect(top.commentCount).toBe(1);
    expect(top.likeCount).toBeDefined();
  });

  it('paginates trending results and excludes out-of-window posts', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'zack_1' });
    const fan = await registerUser(ctx, { username: 'amy_2' });

    const ancient = await createTextPost(owner.agent, 'ancient');
    ctx.db.backdatePost(ancient.id, new Date(Date.now() - 45 * 24 * 3_600_000));
    await fan.agent.post(`/api/v1/posts/${ancient.id}/like`);

    await createTextPost(owner.agent, 'one');
    await createTextPost(owner.agent, 'two');
    await createTextPost(owner.agent, 'three');

    const page1 = await request(ctx.app).get('/api/v1/trending?page=1&limit=2');
    expect(page1.body.data.total).toBe(3);
    expect(page1.body.data.posts).toHaveLength(2);

    const page2 = await request(ctx.app).get('/api/v1/trending?page=2&limit=2');
    expect(page2.body.data.posts).toHaveLength(1);

    const allIds = [...page1.body.data.posts, ...page2.body.data.posts].map(
      (p: { id: string }) => p.id,
    );
    expect(allIds).not.toContain(ancient.id);
  });
});
