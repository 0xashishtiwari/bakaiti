import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp, createTextPost, registerUser } from './helpers/fakes';

describe('comments', () => {
  it('creates a comment with author info', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'quim_1' });
    const commenter = await registerUser(ctx, { username: 'rosa_1' });
    const post = await createTextPost(owner.agent, 'comment bait');

    const res = await commenter.agent
      .post(`/api/v1/posts/${post.id}/comments`)
      .send({ content: 'great meme' });
    expect(res.status).toBe(201);
    expect(res.body.data.comment.content).toBe('great meme');
    expect(res.body.data.comment.author.username).toBe('rosa_1');
    expect(res.body.data.comment.postId).toBe(post.id);
  });

  it('rejects empty and over-long comments', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'stef_1' });
    const post = await createTextPost(owner.agent, 'strict');

    const empty = await owner.agent
      .post(`/api/v1/posts/${post.id}/comments`)
      .send({ content: '   ' });
    expect(empty.status).toBe(400);

    const long = await owner.agent
      .post(`/api/v1/posts/${post.id}/comments`)
      .send({ content: 'x'.repeat(501) });
    expect(long.status).toBe(400);
  });

  it('requires auth to comment and 404s for missing posts', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'tara_1' });
    const post = await createTextPost(owner.agent, 'guarded');

    const guest = await request(ctx.app)
      .post(`/api/v1/posts/${post.id}/comments`)
      .send({ content: 'hi' });
    expect(guest.status).toBe(401);

    const missing = await owner.agent
      .post('/api/v1/posts/00000000-0000-4000-8000-000000000000/comments')
      .send({ content: 'hi' });
    expect(missing.status).toBe(404);

    const listMissing = await request(ctx.app).get(
      '/api/v1/posts/00000000-0000-4000-8000-000000000000/comments',
    );
    expect(listMissing.status).toBe(404);
  });

  it('lists comments publicly, oldest first, with cursor pagination', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'umar_1' });
    const post = await createTextPost(owner.agent, 'thread');
    await owner.agent.post(`/api/v1/posts/${post.id}/comments`).send({ content: 'first' });
    await owner.agent.post(`/api/v1/posts/${post.id}/comments`).send({ content: 'second' });
    await owner.agent.post(`/api/v1/posts/${post.id}/comments`).send({ content: 'third' });

    const page1 = await request(ctx.app).get(`/api/v1/posts/${post.id}/comments?limit=2`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.comments.map((c: { content: string }) => c.content)).toEqual([
      'first',
      'second',
    ]);
    expect(page1.body.data.hasMore).toBe(true);

    const page2 = await request(ctx.app).get(
      `/api/v1/posts/${post.id}/comments?limit=2&cursor=${page1.body.data.nextCursor}`,
    );
    expect(page2.body.data.comments.map((c: { content: string }) => c.content)).toEqual(['third']);
    expect(page2.body.data.hasMore).toBe(false);
  });

  it('only the owner can delete a comment', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'vera_1' });
    const other = await registerUser(ctx, { username: 'walt_1' });
    const post = await createTextPost(owner.agent, 'minefield');

    const created = await owner.agent
      .post(`/api/v1/posts/${post.id}/comments`)
      .send({ content: 'delete me' });
    const commentId = created.body.data.comment.id as string;

    const forbidden = await other.agent.delete(`/api/v1/comments/${commentId}`);
    expect(forbidden.status).toBe(403);

    const removed = await owner.agent.delete(`/api/v1/comments/${commentId}`);
    expect(removed.status).toBe(200);

    const list = await request(ctx.app).get(`/api/v1/posts/${post.id}/comments`);
    expect(list.body.data.comments).toHaveLength(0);

    const again = await owner.agent.delete(`/api/v1/comments/${commentId}`);
    expect(again.status).toBe(404);
  });

  it('requires auth to delete a comment', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).delete(
      '/api/v1/comments/00000000-0000-4000-8000-000000000000',
    );
    expect(res.status).toBe(401);
  });
});
