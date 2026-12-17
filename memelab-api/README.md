# MemeLab API

Production-ready backend for MemeLab: a meme-focused social platform with public
browsing, meme/text posts, likes, comments, templates and trending.

- **Stack:** Node.js ≥20, Express 5, TypeScript, PostgreSQL + Prisma, Zod,
  JWT in httpOnly cookies (bcryptjs hashing), Cloudinary + Sharp, Pino,
  Vitest + Supertest, Swagger/OpenAPI.
- **Architecture:** modular monolith — Routes → Middleware → Controller →
  Service → Repository → Prisma → PostgreSQL. No microservices, no Redis,
  no background workers.

## Quick start (local)

Prerequisites: Node.js ≥ 20 and Docker (for a local PostgreSQL), or any
reachable PostgreSQL 14+ database.

```bash
npm install
cp .env.example .env          # then edit values
docker compose up -d          # PostgreSQL on localhost:55432
npm run db:migrate:deploy     # apply migrations (or db:migrate:dev to develop them)
npm run db:seed               # optional: seed templates (see below)
npm run dev                   # http://localhost:3000 (tsx watch)
curl http://localhost:3000/health
```

Without Docker, point `DATABASE_URL` in `.env` at your own Postgres and run
the same migrate/seed commands.

### Scripts

| Script | Description |
|---|---|
| `npm run dev` | Dev server with tsx watch |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the production build (`node dist/server.js`) |
| `npm run typecheck` | Type-check `src`, `tests` and `prisma/seed.ts` |
| `npm test` | Run the Vitest/Supertest suite (no external services needed) |
| `npm run db:generate` | Regenerate the Prisma client |
| `npm run db:migrate:dev` | Create/apply a development migration |
| `npm run db:migrate:deploy` | Apply migrations in production (idempotent) |
| `npm run db:seed` | Seed meme templates from `TEMPLATE_SEED_DATA` |
| `npm run db:studio` | Prisma Studio |

## Authentication & frontend integration

- Login/register set an **httpOnly cookie** (`access_token`). Tokens must
  **never** be stored in `localStorage`.
- Frontend requests must send credentials:
  `fetch(url, { credentials: 'include', ... })` (or `withCredentials: true`).
- **CORS:** only origins listed in `FRONTEND_URL` (comma-separated) are
  allowed, with credentials. There is no wildcard.
- **Cookies across Render domains:** when the frontend and API live on
  different domains, production must use `COOKIE_SAME_SITE=none` and
  `COOKIE_SECURE=true` (the defaults when `NODE_ENV=production`).
- **CSRF:** mutating requests (POST/PATCH/PUT/DELETE) whose `Origin` header
  is present but not on the allow-list are rejected with 403. Browsers
  always send `Origin` on cross-origin mutations, so a normal browser
  frontend on `FRONTEND_URL` works with no extra token handling.
- Passwords: min 8 chars with upper, lower, digit and special character;
  hashed with bcrypt (cost from `BCRYPT_ROUNDS`, default 12).
- Token lifetime: `JWT_EXPIRES_IN` (default `7d`). There are no refresh
  tokens in this MVP — users log in again when the cookie expires.

## API

Base URL: `/api/v1`. Interactive docs (Swagger UI): `/api/docs`
(raw spec: `/api/docs.json`). Health: `GET /health`.

All responses use one envelope:

```json
{ "success": true,  "message": "Post created successfully", "data": { ... } }
{ "success": false, "message": "Validation failed", "errors": [{ "field": "email", "message": "..." }] }
```

| Method & path | Auth | Description |
|---|---|---|
| `POST /auth/register` | public | Create account, sets cookie |
| `POST /auth/login` | public | Log in, sets cookie |
| `POST /auth/logout` | cookie | Clear cookie |
| `GET /auth/me` | cookie | Current user |
| `GET /users/:username` | public | Public profile |
| `PATCH /users/me` | cookie (owner) | Update displayName/bio/avatarUrl/username |
| `GET /users/:username/posts` | public | User's posts, cursor pagination |
| `GET /posts` | public | Feed, cursor pagination (`limit`, `cursor`), `likedByMe` when logged in |
| `GET /posts/:postId` | public | Single post |
| `POST /posts` | cookie | Create post (multipart, see below) |
| `PATCH /posts/:postId` | cookie (owner) | Edit content / replace or remove image |
| `DELETE /posts/:postId` | cookie (owner) | Delete post (+ image cleanup) |
| `POST /posts/:postId/like` | cookie | Like (idempotent) |
| `DELETE /posts/:postId/like` | cookie | Unlike (idempotent) |
| `GET /posts/:postId/comments` | public | Comments, oldest first, cursor pagination |
| `POST /posts/:postId/comments` | cookie | Comment (1–500 chars) |
| `DELETE /comments/:commentId` | cookie (owner) | Delete own comment |
| `GET /templates` | public | Active templates: `search`, `category`, `page`, `limit` |
| `GET /templates/categories` | public | Distinct active categories |
| `GET /templates/:templateId` | public | Single active template |
| `GET /trending` | public | Ranked posts: `page`, `limit` |

**Creating posts** uses `multipart/form-data` with fields `type` (`MEME` or
`TEXT`), optional `content`, and an `image` file for MEME posts.
MEME posts require an image; TEXT posts require non-empty content and must
not carry an image. Images (JPEG/PNG/WebP, ≤ `MAX_IMAGE_SIZE_MB`, default 5 MB)
are validated by file signature + Sharp decoding (MIME alone is never
trusted), re-encoded, then uploaded to Cloudinary. Only the Cloudinary URL
and public ID are stored — never binary data, and never on Render's
ephemeral disk.

**Pagination conventions:** feed/profile/comments use keyset cursors
(`data.nextCursor`, `data.hasMore`); templates/trending use `page`/`limit`
with `total`/`totalPages`.

**Trending** ranks posts from the last `TRENDING_WINDOW_DAYS` (30) by
`(likes + 2·comments) / (ageHours + 2)^1.5` — a deterministic,
engagement-based score of popularity *within MemeLab*, with stable
tie-breaking. It does not claim internet-wide virality.

## Configuration

See `.env.example` for the full list. Required in production:
`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET` (≥32 chars),
`FRONTEND_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
`CLOUDINARY_API_SECRET`. The app validates these at startup and refuses to
boot in production without them.

### Seeding templates

For DB template rows, MemeLab does not hot-link third-party images. Upload
template images to your own Cloudinary account (free tier is enough), then
provide them as JSON:

```bash
TEMPLATE_SEED_DATA='[{"name":"Drake","imageUrl":"https://res.cloudinary.com/<cloud>/image/upload/.../drake.jpg","category":"classic","imagePublicId":"memelab/templates/drake"}]' \
  npm run db:seed
```

Seeding is idempotent (skips name+URL pairs that already exist). With no
`TEMPLATE_SEED_DATA` set, the seed prints instructions and exits cleanly.
Admin template management is out of MVP scope; edit rows via Prisma Studio
or SQL if needed.

#### Starter catalogue seed

`bakaiti_indian_meme_starter_100.json` (filename kept for compatibility;
it now holds 32 entries) is a curated starter set: 20 Indian blank meme
templates (individual Imgflip template pages — Mogambo, Hera Pheri,
Pushpa, Gabbar, Kaleen Bhaiya, Kohli, 3 Idiots scenes…) and 12 internet
classics from the Imgflip `get_memes` API. Every entry has a verified
direct image URL (HTTP 200, `image/*`, CORS `*`) with
`image_url_status: "verified_direct_image"` and `publishable: true`, so
the helper script passes all of them through:

```bash
node scripts/starter-template-seed.mjs > seed.json
# stderr reports eligibility, e.g. "32/32 entries eligible"
TEMPLATE_SEED_DATA="$(cat seed.json)" npm run db:seed
```

The same manifest is the source of truth for the frontend starter panel
(`memelab-web/lib/starter-catalogue.ts`, generated from it) — keep the
two in sync when curating entries, and re-verify image URLs before
flipping an entry to publishable. The script only prints JSON to stdout;
it never writes to the database directly.

## Testing

```bash
npm test
```

56 integration tests cover auth, users, posts (incl. image rules), likes,
comments, templates and trending. They run against in-memory repository
fakes with a **mocked Cloudinary service** — no database, network or
production credentials required. The Prisma repositories and migrations are
verified separately against a real PostgreSQL (see project notes): the
app boots on the production build and full flows (register → post → like →
comment → trending → profile) pass against `docker compose` Postgres.

## Render deployment

1. Create a **PostgreSQL** database on Render; copy its internal
   `DATABASE_URL`.
2. Create a **Web Service** from this repo:
   - **Build command:** `npm install && npx prisma migrate deploy && npx prisma generate && npm run build`
   - **Start command:** `npm start`
   - `typescript` and the `@types/*` packages used by `src/` deliberately
     live in `dependencies` (not `devDependencies`): Render builds with
     `NODE_ENV=production`, where `npm install` omits devDependencies —
     with them in dev, `tsc` fails with `TS2688: Cannot find type
     definition file for 'node'`. Test-only types (`@types/supertest`)
     stay in devDependencies.
   - Health check path: `/health`
   Migrations run during build (never `prisma migrate dev` at startup).
   Equivalently, use the included `render.yaml` blueprint.
3. Set environment variables (see `.env.example`): `NODE_ENV=production`,
   `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL=https://<your-frontend>`,
   `COOKIE_SAME_SITE=none`, `COOKIE_SECURE=true`, and the three
   `CLOUDINARY_*` values.
4. Create a Cloudinary account, put its credentials in env vars, and
   (optionally) seed templates with `TEMPLATE_SEED_DATA` via a Render
   shell / one-off job: `npm run db:seed` (the starter catalogue in
   `bakaiti_indian_meme_starter_100.json` can be converted to seed data
   with `node scripts/starter-template-seed.mjs` — see "Seeding
   templates" above).

The server binds `0.0.0.0:$PORT`, enables `trust proxy` in production (for
correct rate-limit client IPs), logs structured JSON via Pino, and shuts
down gracefully on `SIGTERM`/`SIGINT` (closes HTTP, disconnects Prisma).

## Security summary

Helmet headers · explicit credentialed CORS · auth + global rate limiting ·
100 KB JSON body limit · Zod validation on every input · bcrypt password
hashing · httpOnly/SameSite/Secure cookies · Origin-based CSRF defence for
mutations · Sharp signature validation + re-encode for uploads · Prisma
parameterised queries · ownership checks from the verified session only ·
generic error responses (no stack traces or internals in production) ·
secrets only via environment variables.

## Known limitations

- No refresh tokens, email verification, or password reset (MVP).
- No admin UI/API for templates — manage via seed script/Prisma Studio.
- No nested comments, follows, feeds ranking beyond trending, or search
  beyond template name.
- Trending considers at most the 500 most recent in-window posts.
- Rate limiting is per-instance in-memory (fine for a single Render
  service; move to a shared store if scaled horizontally).
- Uploaded-image replacement deletes the old Cloudinary asset on a
  best-effort basis after the DB update; failures are logged, and a
  rare orphan asset may remain in Cloudinary.
