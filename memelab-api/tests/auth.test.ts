import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp, registerUser } from './helpers/fakes';

function cookieHeader(res: { headers: Record<string, unknown> }): string {
  const value = res.headers['set-cookie'];
  if (Array.isArray(value)) return value.join(';');
  return typeof value === 'string' ? value : '';
}

describe('auth', () => {
  it('health endpoint responds', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers successfully and sets an httpOnly cookie without leaking secrets', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ username: 'alice_1', email: 'alice@example.com', password: 'Str0ng!pass1' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.username).toBe('alice_1');
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('passwordHash');
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('Str0ng!pass1');
    const cookie = cookieHeader(res);
    expect(cookie).toContain('access_token=');
    expect(cookie).toContain('HttpOnly');
  });

  it('rejects duplicate email', async () => {
    const ctx = buildTestApp();
    await registerUser(ctx, { username: 'bob_1', email: 'dup@example.com' });
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ username: 'bob_2', email: 'dup@example.com', password: 'Str0ng!pass1' });
    expect(res.status).toBe(409);
  });

  it('rejects duplicate username (case-insensitive)', async () => {
    const ctx = buildTestApp();
    await registerUser(ctx, { username: 'Carol_9', email: 'carol@example.com' });
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ username: 'carol_9', email: 'other@example.com', password: 'Str0ng!pass1' });
    expect(res.status).toBe(409);
  });

  it('rejects weak passwords and invalid emails with field errors', async () => {
    const ctx = buildTestApp();
    const weak = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ username: 'dave_1', email: 'dave@example.com', password: 'weak' });
    expect(weak.status).toBe(400);
    expect(Array.isArray(weak.body.errors)).toBe(true);
    expect(weak.body.success).toBe(false);

    const badEmail = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ username: 'dave_1', email: 'not-an-email', password: 'Str0ng!pass1' });
    expect(badEmail.status).toBe(400);
  });

  it('logs in with correct credentials and rejects wrong password', async () => {
    const ctx = buildTestApp();
    const registered = await registerUser(ctx, {
      username: 'erin_1',
      email: 'erin@example.com',
      password: 'Str0ng!pass1',
    });
    void registered;

    const ok = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: 'erin@example.com', password: 'Str0ng!pass1' });
    expect(ok.status).toBe(200);
    expect(cookieHeader(ok)).toContain('access_token=');

    const wrong = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: 'erin@example.com', password: 'Wrong!pass1' });
    expect(wrong.status).toBe(401);

    const unknown = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: 'ghost@example.com', password: 'Str0ng!pass1' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });

  it('GET /me requires authentication and returns the current user', async () => {
    const ctx = buildTestApp();
    const unauth = await request(ctx.app).get('/api/v1/auth/me');
    expect(unauth.status).toBe(401);

    const { agent, user } = await registerUser(ctx, { username: 'frank_1' });
    const me = await agent.get('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.data.user.id).toBe(user.id);
    expect(me.body.data.user.email).toBeUndefined();
  });

  it('logout clears the cookie and blocks protected routes', async () => {
    const ctx = buildTestApp();
    const { agent } = await registerUser(ctx, { username: 'grace_1' });

    const logout = await agent.post('/api/v1/auth/logout');
    expect(logout.status).toBe(200);
    const cookie = cookieHeader(logout);
    expect(cookie).toContain('access_token=');

    const after = await agent.post('/api/v1/posts').field('type', 'TEXT').field('content', 'hi');
    expect(after.status).toBe(401);
  });

  it('protected routes reject guests', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app)
      .post('/api/v1/posts')
      .field('type', 'TEXT')
      .field('content', 'hi');
    expect(res.status).toBe(401);
  });

  it('rejects mutating requests from a disallowed Origin (CSRF defence)', async () => {
    const ctx = buildTestApp();
    await registerUser(ctx, { username: 'heidi_1', email: 'heidi@example.com' });
    const res = await request(ctx.app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'heidi@example.com', password: 'Str0ng!pass1' });
    expect(res.status).toBe(403);
  });
});

describe('misc api behaviour', () => {
  it('unknown routes return the standard 404 shape', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ success: false, message: 'Route not found' });
  });

  it('serves the OpenAPI document', async () => {
    const ctx = buildTestApp();
    const res = await request(ctx.app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBeDefined();
    expect(res.body.paths['/api/v1/auth/register']).toBeDefined();
    expect(res.body.paths['/api/v1/posts']).toBeDefined();
  });
});

