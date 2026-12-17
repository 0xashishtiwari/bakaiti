import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp, createTextPost, makePngBuffer, registerUser } from './helpers/fakes';

describe('posts', () => {
  it('creates a text post', async () => {
    const ctx = buildTestApp();
    const { agent, username } = await registerUser(ctx, { username: 'olga_1' });

    const res = await agent
      .post('/api/v1/posts')
      .field('type', 'TEXT')
      .field('content', 'hello meme lab');
    expect(res.status).toBe(201);
    expect(res.body.data.post.type).toBe('TEXT');
    expect(res.body.data.post.content).toBe('hello meme lab');
    expect(res.body.data.post.imageUrl).toBeNull();
    expect(res.body.data.post.author.username).toBe(username);
    expect(res.body.data.post.likeCount).toBe(0);
    expect(res.body.data.post.commentCount).toBe(0);
  });

  it('rejects an empty text post', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'pete_1' });
    const res = await agent.post('/api/v1/posts').field('type', 'TEXT').field('content', '  ');
    expect(res.status).toBe(400);
  });

  it('creates a meme post with an uploaded image stored via Cloudinary', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'quinn_1' });
    const png = await makePngBuffer();

    const res = await agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'my caption')
      .attach('image', png, { filename: 'meme.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.data.post.type).toBe('MEME');
    expect(res.body.data.post.imageUrl).toContain('res.cloudinary.com/test/image/upload/');
    expect(ctx.cloudinary.uploads).toHaveLength(1);
  });

  it('rejects a meme post without an image', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'ruth_1' });
    const res = await agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'no image here');
    expect(res.status).toBe(400);
    expect(ctx.cloudinary.uploads).toHaveLength(0);
  });

  it('rejects a text post carrying an image', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'sam_1' });
    const png = await makePngBuffer();
    const res = await agent
      .post('/api/v1/posts')
      .field('type', 'TEXT')
      .field('content', 'text only please')
      .attach('image', png, { filename: 'meme.png', contentType: 'image/png' });
    expect(res.status).toBe(400);
  });

  it('rejects files that are not really images (signature check)', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'tina_1' });
    const res = await agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'fake image')
      .attach('image', Buffer.from('this is definitely not a png'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(400);
    expect(ctx.cloudinary.uploads).toHaveLength(0);
  });

  it('requires authentication to create a post', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app)
      .post('/api/v1/posts')
      .field('type', 'TEXT')
      .field('content', 'guest post');
    expect(res.status).toBe(401);
  });

  it('serves a public feed with author + engagement metadata', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'uma_1' });
    await createTextPost(agent, 'feed me');

    const res = await request(ctx.app).get('/api/v1/posts');
    expect(res.status).toBe(200);
    expect(res.body.data.posts).toHaveLength(1);
    const post = res.body.data.posts[0];
    expect(post.author.username).toBe('uma_1');
    expect(post.likedByMe).toBe(false);
    expect(post.imagePublicId).toBeUndefined();
  });

  it('paginates the feed with a cursor without overlap', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'vic_1' });
    await createTextPost(agent, 'one');
    await createTextPost(agent, 'two');
    await createTextPost(agent, 'three');

    const page1 = await request(ctx.app).get('/api/v1/posts?limit=2');
    expect(page1.body.data.posts).toHaveLength(2);
    expect(page1.body.data.hasMore).toBe(true);
    // newest first
    expect(page1.body.data.posts[0].content).toBe('three');

    const page2 = await request(ctx.app).get(
      `/api/v1/posts?limit=2&cursor=${page1.body.data.nextCursor}`,
    );
    expect(page2.body.data.posts).toHaveLength(1);
    expect(page2.body.data.posts[0].content).toBe('one');
    expect(page2.body.data.nextCursor).toBeNull();

    const ids = [...page1.body.data.posts, ...page2.body.data.posts].map(
      (p: { id: string }) => p.id,
    );
    expect(new Set(ids).size).toBe(3);
  });

  it('rejects an invalid cursor', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/api/v1/posts?cursor=@@@notbase64@@@');
    expect(res.status).toBe(400);
  });

  it('gets a single post and 404s/400s appropriately', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'wendy_1' });
    const post = await createTextPost(agent, 'single');

    const ok = await request(ctx.app).get(`/api/v1/posts/${post.id}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.post.id).toBe(post.id);

    const missing = await request(ctx.app).get(
      '/api/v1/posts/00000000-0000-4000-8000-000000000000',
    );
    expect(missing.status).toBe(404);

    const malformed = await request(ctx.app).get('/api/v1/posts/not-a-uuid');
    expect(malformed.status).toBe(400);
  });

  it('lets the owner edit content', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'xena_1' });
    const post = await createTextPost(agent, 'before');

    const res = await agent
      .patch(`/api/v1/posts/${post.id}`)
      .field('content', 'after');
    expect(res.status).toBe(200);
    expect(res.body.data.post.content).toBe('after');
  });

  it('rejects editing another user\'s post with 403', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'yuri_1' });
    const intruder = await registerUser(ctx, { username: 'zoe_1' });
    const post = await createTextPost(owner.agent, 'mine');

    const res = await intruder.agent
      .patch(`/api/v1/posts/${post.id}`)
      .field('content', 'hijacked');
    expect(res.status).toBe(403);
  });

  it('replaces a meme image and deletes the old Cloudinary asset afterwards', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'adam_1' });
    const png = await makePngBuffer();

    const created = await agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'v1')
      .attach('image', png, { filename: 'v1.png', contentType: 'image/png' });
    expect(created.status).toBe(201);
    const postId = created.body.data.post.id as string;
    const oldPublicId = ctx.cloudinary.uploads[0]?.publicId;

    const updated = await agent
      .patch(`/api/v1/posts/${postId}`)
      .attach('image', png, { filename: 'v2.png', contentType: 'image/png' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.post.imageUrl).not.toBe(created.body.data.post.imageUrl);
    expect(ctx.cloudinary.deleteCalls).toContain(oldPublicId);
  });

  it('deletes own post, cleans the image and forbids deleting others\' posts', async () => {
    const ctx = buildTestApp();
    const owner = await registerUser(ctx, { username: 'beth_1' });
    const other = await registerUser(ctx, { username: 'cory_1' });
    const png = await makePngBuffer();

    const created = await owner.agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'delete me')
      .attach('image', png, { filename: 'meme.png', contentType: 'image/png' });
    const postId = created.body.data.post.id as string;
    const publicId = ctx.cloudinary.uploads[0]?.publicId;

    const forbidden = await other.agent.delete(`/api/v1/posts/${postId}`);
    expect(forbidden.status).toBe(403);

    const removed = await owner.agent.delete(`/api/v1/posts/${postId}`);
    expect(removed.status).toBe(200);
    expect(ctx.cloudinary.deleteCalls).toContain(publicId);

    const gone = await request(ctx.app).get(`/api/v1/posts/${postId}`);
    expect(gone.status).toBe(404);

    const again = await owner.agent.delete(`/api/v1/posts/${postId}`);
    expect(again.status).toBe(404);
  });

  it('still deletes the post when Cloudinary cleanup fails', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'dora_1' });
    const png = await makePngBuffer();
    const created = await agent
      .post('/api/v1/posts')
      .field('type', 'MEME')
      .field('content', 'fragile')
      .attach('image', png, { filename: 'meme.png', contentType: 'image/png' });
    const postId = created.body.data.post.id as string;

    ctx.cloudinary.failDelete = true;
    const removed = await agent.delete(`/api/v1/posts/${postId}`);
    expect(removed.status).toBe(200);
    const gone = await request(ctx.app).get(`/api/v1/posts/${postId}`);
    expect(gone.status).toBe(404);
  });
});
