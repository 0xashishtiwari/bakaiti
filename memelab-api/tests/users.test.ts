import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp, createTextPost, registerUser } from './helpers/fakes';

describe('users', () => {
  it('returns a public profile without private fields', async () => {
    const ctx = buildTestApp();
    const { username } = await registerUser(ctx, { username: 'ivan_1' });

    const res = await request(ctx.app).get(`/api/v1/users/${username}`);
    expect(res.status).toBe(200);
    expect(res.body.data.user.username).toBe('ivan_1');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('@example.com');
  });

  it('404s for unknown usernames', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/api/v1/users/nobody_here');
    expect(res.status).toBe(404);
  });

  it('lets the owner update their profile', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'judy_1' });

    const res = await agent
      .patch('/api/v1/users/me')
      .send({ displayName: 'Judy J', bio: 'meme curator' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.displayName).toBe('Judy J');
    expect(res.body.data.user.bio).toBe('meme curator');
  });

  it('rejects taking another user\'s username', async () => {
    const ctx = buildTestApp();
    await registerUser(ctx, { username: 'karl_1' });
    const second = await registerUser(ctx, { username: 'lara_1' });

    const res = await second.agent.patch('/api/v1/users/me').send({ username: 'karl_1' });
    expect(res.status).toBe(409);
  });

  it('requires auth to update a profile', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).patch('/api/v1/users/me').send({ displayName: 'X' });
    expect(res.status).toBe(401);
  });

  it('lists only the user\'s posts with cursor pagination', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'mike_1' });
    const other = await registerUser(ctx, { username: 'nina_1' });

    await createTextPost(owner.agent, 'mike one');
    await createTextPost(other.agent, 'nina post');
    await createTextPost(owner.agent, 'mike two');
    await createTextPost(owner.agent, 'mike three');

    const page1 = await request(ctx.app).get('/api/v1/users/mike_1/posts?limit=2');
    expect(page1.status).toBe(200);
    expect(page1.body.data.posts).toHaveLength(2);
    expect(page1.body.data.hasMore).toBe(true);
    expect(page1.body.data.nextCursor).toBeTruthy();
    for (const post of page1.body.data.posts) {
      expect(post.author.username).toBe('mike_1');
    }

    const page2 = await request(ctx.app).get(
      `/api/v1/users/mike_1/posts?limit=2&cursor=${page1.body.data.nextCursor}`,
    );
    expect(page2.status).toBe(200);
    expect(page2.body.data.posts).toHaveLength(1);
    expect(page2.body.data.hasMore).toBe(false);

    const ids = [...page1.body.data.posts, ...page2.body.data.posts].map((p: { id: string }) => p.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('404s listing posts of an unknown user', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/api/v1/users/ghost_9/posts');
    expect(res.status).toBe(404);
  });
});
