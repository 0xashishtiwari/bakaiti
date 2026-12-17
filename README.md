# BAKAITI

> Internet pe bakaiti, yahan hoti hai. Create memes. Share laughs. Join the chaos.

BAKAITI is a desi, meme-first social platform: public browsing of meme/text
posts, accounts with likes and comments, a trending ranking, a template
library, a full in-browser meme editor (Fabric.js), and an optional
AI-assisted content pipeline that discovers trends, researches them, ideates
memes, generates candidates, and puts them through human review before
anything is published.

This repository is a **monorepo**:

```
.
├── memelab-web/   Next.js 16 frontend            -> deploy on Vercel
├── memelab-api/   Express 5 + Prisma backend     -> deploy on Render
│                  (+ PostgreSQL, e.g. Neon)
├── render.yaml    Render Blueprint (rootDir: memelab-api, creates DB + API)
└── README.md      this file
```

Per-app deep dives live in [`memelab-web/README.md`](memelab-web/README.md)
and [`memelab-api/README.md`](memelab-api/README.md); this file is the
whole-system view.

## Table of contents

- [System architecture](#system-architecture)
- [Frontend (memelab-web)](#frontend-memelab-web)
- [Backend (memelab-api)](#backend-memelab-api)
- [Database](#database)
- [Environment variables](#environment-variables)
- [Local development](#local-development)
- [Deployment](#deployment)
- [Testing](#testing)
- [Security summary](#security-summary)
- [Known limitations](#known-limitations)

## System architecture

```
┌──────────────────────────────────────────────────────────────────┐
│  Browser                                                         │
│  Next.js 16 (Vercel) ── memelab-web                              │
│  App Router pages · Fabric meme editor · starter catalogue       │
└───────────────┬──────────────────────────────────────────────────┘
                │  HTTPS, credentials: 'include' (httpOnly cookie)
                │  NEXT_PUBLIC_API_URL = https://<api>/api/v1
                ▼
┌──────────────────────────────────────────────────────────────────┐
│  Express 5 API (Render) ── memelab-api   base path /api/v1       │
│                                                                  │
│  helmet → CORS (FRONTEND_URL allow-list) → cookies → JSON 100 KB │
│  → Origin CSRF check → global + auth rate limits → routers       │
│                                                                  │
│  Routes → Middleware → Controller → Service → Repository → Prisma│
│     │                                                            │
│     ├── PostgreSQL (Neon in prod) — users, posts, likes,         │
│     │   comments, templates, trend + AI-meme tables              │
│     ├── Cloudinary — all uploaded/generated meme images          │
│     │   (URLs stored in DB; never binary data, never local disk) │
│     └── Background schedulers (in-process, opt-in via env)       │
│         ├── Trend discovery: Imgflip · Google Trends RSS ·       │
│         │   Reddit · X → trend candidates → admin review         │
│         └── AI meme engine (LangGraph): discovery → research →   │
│             verification → scoring → ideation → generation →     │
│             human review → publishing → performance snapshots    │
└──────────────────────────────────────────────────────────────────┘
```

Everything is a **modular monolith**: no microservices, no Redis, no worker
processes. Background jobs are in-process interval schedulers gated by env
flags (`TREND_DISCOVERY_ENABLED`, `AI_MEME_ENABLED`, both off by default);
manual admin triggers work regardless.

**Auth model:** login/register set an httpOnly `access_token` JWT cookie
(bcrypt password hashing). The frontend never stores tokens; Axios is
configured with `withCredentials: true`. CORS is an explicit origin
allow-list (`FRONTEND_URL`, no wildcard). Mutations carrying a foreign
`Origin` header are rejected (403 CSRF defence). Cross-domain production
needs `COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true`.

**Response contract:** every API response uses one envelope —
`{ success, message, data }` on success, `{ success, message, errors[] }`
on failure. Pagination follows two conventions: keyset cursors
(`nextCursor`/`hasMore`) for feed, profile posts and comments; `page`/
`limit` with `total`/`totalPages` for templates and trending.

## Frontend (memelab-web)

Next.js 16 (App Router, Turbopack builds) + React 19 + TypeScript,
Tailwind CSS 4, shadcn-style primitives on Base UI, Lucide icons,
Framer Motion micro-animations, Fabric.js editor, Axios API client.

| Route | Purpose |
|---|---|
| `/` (alias `/feed`) | Home feed — For You / Trending tabs, composer, discovery rail (Trending, Popular templates, Categories, Starter memes) |
| `/explore` | Trending posts from the last 30 days, ranked |
| `/templates` | Template library: search, section/category filters, pagination |
| `/posts/[postId]` | Post detail with comments |
| `/users/[username]` | Public profile + their posts |
| `/editor` | Meme editor; accepts `?templateId=` (DB template), `?postId=` (edit), or `?imageUrl=&name=` (starter template) |
| `/login`, `/register` | Auth screens (split layout + brand panel) |
| `/admin/trends`, `/admin/ai-memes` (+ performance) | Admin review queues for trend discovery and AI-generated memes |

**Code organization**

- `app/` — routes (above), root `layout.tsx` (fonts, theme init script,
  providers), `globals.css` (design tokens)
- `components/` — app shell (sidebar/mobile nav), `post-card`,
  `template-card`, `starter-catalogue`, `feedback-states` (empty/error/
  skeleton states), `editor/` (Fabric editor, controls, presets), `ui/`
  (Base UI primitives), `theme-provider`, `motion-root`, `scroll-to-top`
- `hooks/` — `use-auth` (session from `GET /auth/me`), `use-posts`,
  `use-likes` (optimistic toggle + rollback), `use-comments`,
  `use-templates`, `use-trending`, `use-trends`, `use-generated-memes`,
  `use-performance`
- `lib/` — typed API layer (`api/client`, `api/endpoints`, `api/types`,
  `api/errors`), `motion.ts` (shared animation presets),
  `starter-catalogue.ts` (generated data, see below), `format.ts`,
  `content-filter.ts`

**Design system:** marigold primary on soft-neutral surfaces; per-theme
shadow tokens; type scale display 26 / title 20 / body 15 / caption 13
with matched leading tokens; Geist Sans/Mono with Noto Sans Devanagari
in the sans stack (400–700) so Hindi text renders in the loaded face.
Light + dark themes (`localStorage: bakaiti-theme`, no-flash init
script). Scrollbars are systemized: stable gutter (no layout shift
between routes), thin transparent-track pill thumbs, `overflow-x: clip`
on body (kills horizontal page scroll without breaking sticky), and a
`.scrollbar-none` utility for swipe strips. All motion honors
`prefers-reduced-motion`.

**Meme editor:** 3-pane Fabric.js editor (desktop) / sheet-based (mobile)
with templates, uploads, text presets + font picker (incl. Devanagari),
stickers, shapes, backgrounds, layers, undo/redo history, draft autosave
per document, pan/zoom viewport, and PNG export on publish (uploaded as a
`MEME` post). Template images load cross-origin (`anonymous`) so the
canvas is never tainted; hosts without CORS fail with an explicit
message and the file-upload path still works.

**Starter memes:** the discovery rail's starter panel carries 32
ready-to-use blank templates — 20 Indian (Mogambo, Hera Pheri, Pushpa,
Gabbar, Kaleen Bhaiya, Kohli, 3 Idiots scenes…) and 12 internet classics
(Drake, Distracted Boyfriend, This Is Fine…) — each with a verified
direct Imgflip image URL (HTTP 200, `image/*`, CORS `*`). The data file
`lib/starter-catalogue.ts` is generated from the backend manifest
`memelab-api/bakaiti_indian_meme_starter_100.json`; selecting a starter
opens the editor with the image pre-loaded (`?imageUrl=&name=`).

## Backend (memelab-api)

Node ≥20, Express 5, TypeScript, PostgreSQL + Prisma 6, Zod validation,
JWT httpOnly cookies (bcryptjs), Cloudinary + Sharp for images, Pino
logging, Swagger/OpenAPI at `/api/docs`, Vitest + Supertest tests.

**Module map** (`src/modules/`, each is Routes → Controller → Service →
Repository):

| Module | Mount | Purpose |
|---|---|---|
| `auth` | `/api/v1/auth` | register/login/logout/me, cookie auth |
| `users` | `/api/v1/users` | profiles, profile edits, user posts |
| `posts` | `/api/v1/posts` | feed + post CRUD (multipart uploads, Cloudinary cleanup on delete/replace) |
| `likes` | `/api/v1/posts/:id/like` | idempotent like/unlike |
| `comments` | `/api/v1/posts/:id/comments`, `/api/v1/comments` | cursor-paginated comments |
| `templates` | `/api/v1/templates` | active template library, categories; images are admin-seeded rows, editor loads them cross-origin |
| `trending` | `/api/v1/trending` | ranked posts: `(likes + 2·comments) / (ageHours + 2)^1.5` over `TRENDING_WINDOW_DAYS` (30), max 500 recent in-window posts considered |
| `trends` | `/api/v1/trends` + `/api/v1/admin/trends` | public trending topics; admin review/promotion of discovered candidates into templates |
| `ai-meme-engine` | `/api/v1/admin/ai-memes` | AI pipeline + human review lifecycle (below) |

Shared plumbing: `src/config/` (env validation — production refuses to
boot without required vars — CORS, Cloudinary, Swagger), `src/middlewares/`
(helmet, CSRF, rate limiters, auth, upload, validation, error handler),
`src/services/cloudinary.service.ts`, `src/utils/` (cookies, tokens,
pagination, response envelope, image signature checks), `src/database/`
(Prisma client). Dependency injection in `app.ts` wires services to
either Prisma repositories or in-memory fakes (used by tests).

**Uploads:** JPEG/PNG/WebP ≤ `MAX_IMAGE_SIZE_MB` (default 5 MB), validated
by file signature + Sharp decode (MIME alone is never trusted),
re-encoded, uploaded to Cloudinary; only URL + public ID are stored.

**Trend discovery** (`src/modules/trends/`): scheduled in-process job
(default every 4h) pulling candidates from Imgflip, Google Trends RSS,
Reddit (approved OAuth app required) and X (pay-per-use). Candidates land
in `trend_candidates`; admins review them in `/admin/trends` and can
promote one into a template (provenance recorded on the template row).

**AI meme engine** (`src/modules/ai-meme-engine/`): a LangGraph pipeline —
`discovery → normalization → dedupe → research (Tavily web search) →
verification → scoring → ideation → generation` — using Gemini/Groq LLMs
(auto-selected by configured keys). Generation renders candidates from
real templates and from typography layouts (bundled Noto fonts in
`assets/fonts/`), with quality/rights validation. Everything stops at a
**human review gate** (`/admin/ai-memes`): approve → publish as a normal
post via the bot author (idempotent, audited), reject with notes, or
collect. Post-publish engagement is aggregated into performance snapshots
feeding the admin dashboard and ideation guidance. Knobs (quality
thresholds, per-day run caps, auto-publish) are env-controlled and off by
default; see `memelab-api/.env.example`.

## Database

PostgreSQL via Prisma; 8 migrations in `memelab-api/prisma/migrations/`
(`init`, `trend_discovery`, `ai_meme_engine`, `ai_meme_research`,
`meme_ideation`, `generated_memes`, `meme_publishing`,
`meme_performance`). Local dev uses the compose Postgres on port 55432;
production here runs on **Neon** (pooler URL in `DATABASE_URL`;
migrations already applied, starter templates already seeded).

| Model | Purpose |
|---|---|
| `User` | accounts (email unique, display name, bio, avatar) |
| `Post` | meme/text posts (`type`, Cloudinary image refs, like/comment counts) |
| `Like`, `Comment` | engagement (unique like per user+post; flat comments) |
| `Template` | editor template library rows (image URL, category, optional trend provenance) |
| `TrendCandidate` | discovered trend rows awaiting admin review |
| `TrendResearch` | per-trend research/verification records |
| `MemeIdea` | ideated meme concepts with quality/opportunity scores |
| `GeneratedMeme` + `GeneratedMemeEvent` | generated candidates + their review/publish audit trail |
| `MemeGenerationJob` | AI engine run records (manual + scheduled) |
| `MemePerformanceSnapshot` | periodic performance aggregates |

Seeding templates is explicit and idempotent (`npm run db:seed` reads
`TEMPLATE_SEED_DATA`); the starter manifest converts to seed data with
`node scripts/starter-template-seed.mjs` (it prints only publishable +
verified-image entries — currently 32/32).

## Environment variables

**Frontend** (`memelab-web/.env.local`, see `.env.example`):

| Key | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | API base incl. `/api/v1` (build-time inlined — set before deploy) |

**Backend** (`memelab-api/.env`, see `.env.example` for the full annotated
list): required in production are `NODE_ENV=production`, `DATABASE_URL`,
`JWT_SECRET` (≥32 chars), `FRONTEND_URL`, `COOKIE_SAME_SITE=none`,
`COOKIE_SECURE=true`, and `CLOUDINARY_*`. Optional groups: rate limits
(`GLOBAL_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`), `TRENDING_WINDOW_DAYS`,
`ADMIN_EMAILS`, trend-discovery credentials (`REDDIT_*`, `X_BEARER_TOKEN`),
and AI engine keys (`GEMINI_API_KEY`, `GROQ_API_KEY`, `TAVILY_API_KEY` +
threshold/cap knobs), `TEMPLATE_SEED_DATA`.

## Local development

Prerequisites: Node ≥20, Docker (local Postgres).

```bash
# 1) Backend — memelab-api/
cp .env.example .env        # set PORT=4000, FRONTEND_URL=http://localhost:3001,
                            # DATABASE_URL=...localhost:55432..., JWT_SECRET=…
docker compose up -d        # PostgreSQL on localhost:55432
npm install
npm run db:migrate:deploy
npm run dev                 # http://localhost:4000 · docs at /api/docs

# 2) Frontend — memelab-web/ (separate terminal)
cp .env.example .env.local  # NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
npm install
npm run dev -- -p 3001      # http://localhost:3001
```

Both apps default to port 3000, hence the explicit ports above; the
backend only allows origins in `FRONTEND_URL`, and inside Docker the API
must not point at itself as the frontend origin. Note: if your ISP DNS
cannot resolve `*.aws.neon.tech`, point `DATABASE_URL` at a local/Docker
Postgres for development, or fix your resolver (e.g. `1.1.1.1`) — Render
is unaffected.

## Deployment

Deploy the backend first (the frontend needs its URL), then wire origins.

**Backend → Render.** New → **Blueprint** on this repo uses the root
`render.yaml` (creates the Postgres DB + web service with
`rootDir: memelab-api`; build `npm install && npx prisma migrate deploy &&
npx prisma generate && npm run build`, start `npm start`, health check
`/health`). Manual
equivalent: create PostgreSQL, then a Web Service with Root Directory
`memelab-api` and those commands. Supply the `sync: false` env vars
(`DATABASE_URL` comes from the DB in the blueprint; add `FRONTEND_URL`
after the Vercel deploy, Cloudinary keys, optional `ADMIN_EMAILS`).
Seed templates through the service Shell if desired (see Database).
Verify `https://<api>/health` and `/api/docs`.

**Frontend → Vercel.** Import this repo as a new Vercel project, set
**Root Directory = `memelab-web`**, framework preset Next.js, and env
`NEXT_PUBLIC_API_URL=https://<api>.onrender.com/api/v1` **before**
deploying (redeploy after changing it). Then set the resulting Vercel
origin as `FRONTEND_URL` on Render and redeploy/restart the API. Custom
domains: add the domain in Vercel and append it (comma-separated) to
`FRONTEND_URL`; cookie settings must stay `SameSite=None; Secure`.

**Caveats:** Render's free web service spins down when idle (first
request is slow) and free Postgres instances expire after 30 days — move
to paid instances for a durable deployment. Uploads live only on
Cloudinary, so ephemeral disks are not a concern.

## Testing

- **API:** `npm test` in `memelab-api/` — Vitest + Supertest, 16 test
  files (~190 cases) covering auth, users, posts (incl. image rules),
  likes, comments, templates, trending, trends, and the AI meme engine.
  Runs against in-memory repository fakes with a mocked Cloudinary — no
  DB, network, or credentials required. Prisma repositories/migrations
  are verified against real PostgreSQL via `docker compose`.
- **Web:** `npm run lint` and `npm run build` in `memelab-web/` (no test
  suite; production build + lint are the gates).

## Security summary

Helmet headers · explicit credentialed CORS (no wildcard) · httpOnly JWT
cookies (bcrypt, cost-configurable) · Origin-based CSRF defence on
mutations · global + auth rate limiting · 100 KB JSON body limit · Zod
validation on every input · Sharp signature validation + re-encode for
uploads · Prisma parameterized queries · ownership checks from the
verified session only · generic production errors (no stack traces) ·
secrets only via environment variables · AI publishing gated by human
review with audit events.

## Known limitations

- No refresh tokens, email verification, or password reset (MVP auth).
- No admin UI/API for templates — manage via seed script / Prisma Studio.
- No nested comments, follows, or search beyond template name.
- Trend ranking considers at most the 500 most recent in-window posts;
  rate limiting is per-instance in-memory.
- AI/trend schedulers are in-process and off by default; enabling them
  needs the external API keys listed above.
- Uploaded-image replacement deletes the old Cloudinary asset
  best-effort after the DB update; rare orphans may remain.
- The starter catalogue hot-links Imgflip template images by design
  (CORS-enabled, editor-safe); DB templates remain own-hosted. Underlying
  film/series frames belong to their original rights holders.
