import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp, createTextPost, registerUser } from './helpers/fakes';

describe('likes', () => {
  it('likes a post and returns the updated count', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'ella_1' });
    const fan = await registerUser(ctx, { username: 'fred_1' });
    const post = await createTextPost(owner.agent, 'like me');

    const res = await fan.agent.post(`/api/v1/posts/${post.id}/like`);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ postId: post.id, liked: true, likeCount: 1 });
  });

  it('prevents duplicate likes (count stays 1, idempotent success)', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'gina_1' });
    const fan = await registerUser(ctx, { username: 'hank_1' });
    const post = await createTextPost(owner.agent, 'once only');

    await fan.agent.post(`/api/v1/posts/${post.id}/like`);
    const again = await fan.agent.post(`/api/v1/posts/${post.id}/like`);
    expect(again.status).toBe(200);
    expect(again.body.data.likeCount).toBe(1);

    const feed = await request(ctx.app).get('/api/v1/posts');
    expect(feed.body.data.posts[0].likeCount).toBe(1);
  });

  it('unlikes and is idempotent', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'iris_1' });
    const fan = await registerUser(ctx, { username: 'jack_1' });
    const post = await createTextPost(owner.agent, 'flip flop');

    await fan.agent.post(`/api/v1/posts/${post.id}/like`);
    const unlike = await fan.agent.delete(`/api/v1/posts/${post.id}/like`);
    expect(unlike.status).toBe(200);
    expect(unlike.body.data).toMatchObject({ liked: false, likeCount: 0 });

    const again = await fan.agent.delete(`/api/v1/posts/${post.id}/like`);
    expect(again.status).toBe(200);
    expect(again.body.data.likeCount).toBe(0);
  });

  it('counts likes from distinct users', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'kate_1' });
    const a = await registerUser(ctx, { username: 'liam_1' });
    const b = await registerUser(ctx, { username: 'mona_1' });
    const post = await createTextPost(owner.agent, 'popular');

    await a.agent.post(`/api/v1/posts/${post.id}/like`);
    const res = await b.agent.post(`/api/v1/posts/${post.id}/like`);
    expect(res.body.data.likeCount).toBe(2);
  });

  it('requires auth and an existing post', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'noel_1' });
    const post = await createTextPost(owner.agent, 'guarded');

    const guest = await request(ctx.app).post(`/api/v1/posts/${post.id}/like`);
    expect(guest.status).toBe(401);

    const missing = await owner.agent.post(
      '/api/v1/posts/00000000-0000-4000-8000-000000000000/like',
    );
    expect(missing.status).toBe(404);
  });

  it('reflects likedByMe for the authenticated caller only', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'olga_2' });
    const fan = await registerUser(ctx, { username: 'pablo_1' });
    const post = await createTextPost(owner.agent, 'personalised');

    await fan.agent.post(`/api/v1/posts/${post.id}/like`);

    const asFan = await fan.agent.get('/api/v1/posts');
    expect(asFan.body.data.posts[0].likedByMe).toBe(true);

    const asGuest = await request(ctx.app).get('/api/v1/posts');
    expect(asGuest.body.data.posts[0].likedByMe).toBe(false);

    const single = await fan.agent.get(`/api/v1/posts/${post.id}`);
    expect(single.body.data.post.likedByMe).toBe(true);
  });
});
