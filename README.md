# BAKAITI

**Internet pe bakaiti, yahan hoti hai.**  
Create memes. Share laughs. Join the chaos.

BAKAITI is a desi, meme-first social platform for discovering internet culture, creating memes, and sharing image or text posts. Visitors can browse publicly. Registered users can publish and interact through likes and comments.

The platform includes a searchable template library, an in-browser meme editor, trend discovery, and an AI-assisted meme production pipeline. The AI pipeline researches trends, proposes meme concepts, generates image candidates, and sends them through human review before publication.

> **Status:** The core social platform and AI meme pipeline through performance tracking have been implemented and audited. AI-generated publishing remains human-controlled. Internet Pulse is a proposed product direction, not a shipped feature unless verified in the current codebase.

---

## Contents

- [Product overview](#product-overview)
- [Repository structure](#repository-structure)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Frontend](#frontend)
- [Backend](#backend)
- [AI meme engine](#ai-meme-engine)
- [Trend discovery](#trend-discovery)
- [Meme editor and templates](#meme-editor-and-templates)
- [Database](#database)
- [API conventions](#api-conventions)
- [Security and rights](#security-and-rights)
- [Environment variables](#environment-variables)
- [Local development](#local-development)
- [Database commands](#database-commands)
- [Testing](#testing)
- [Deployment](#deployment)
- [Operations](#operations)
- [Limitations and roadmap](#limitations-and-roadmap)
- [Contributing](#contributing)

---

## Product overview

| Area | Capabilities |
|---|---|
| Public discovery | Home feed, For You and Trending views, Explore, templates and categories |
| Social publishing | Image/meme posts and text posts |
| Accounts | Registration, login, logout, profiles and profile posts |
| Engagement | Likes and comments |
| Templates | Searchable template library, categories and starter formats |
| Meme creation | Fabric.js editor, uploads, text, shapes, stickers, layers and PNG export |
| Trend discovery | External source adapters, normalization, deduplication and admin review |
| AI meme production | Research, verification, scoring, ideation, quality checks and image generation |
| Human review | Approval, rejection, reviewer notes and append-only audit events |
| Publishing | Explicit admin publish action through the existing Posts service |
| Performance | Timestamped likes/comments snapshots and aggregate guidance |

### Product principles

1. Browsing is public; protected actions require authentication.
2. Do not fabricate posts, trends, sources, quotes or engagement metrics.
3. AI-generated content must pass validation and human review before publication.
4. A publicly accessible image is not automatically reusable.
5. Unavailable metrics must be represented as unavailable, not zero.
6. Preserve existing behavior when extending the platform.

---

## Repository structure

This is a two-application monorepo.

```text
.
├── memelab-web/                 # Next.js frontend
│   ├── app/                     # App Router pages and layouts
│   ├── components/              # Shared UI, feed, editor and admin components
│   ├── hooks/                   # Client-side data and interaction hooks
│   ├── lib/                     # API client, types, utilities and catalogue data
│   └── public/                  # Static assets
│
├── memelab-api/                 # Express API and background workflows
│   ├── prisma/                  # Prisma schema and migrations
│   ├── scripts/                 # Database and seed scripts
│   ├── src/
│   │   ├── config/
│   │   ├── database/
│   │   ├── middlewares/
│   │   ├── modules/
│   │   ├── services/
│   │   └── utils/
│   ├── tests/
│   └── assets/fonts/            # Fonts used by image rendering
│
├── render.yaml                  # Render Blueprint
└── README.md
```

Application-specific documentation:
- [`memelab-web/README.md`](memelab-web/README.md)
- [`memelab-api/README.md`](memelab-api/README.md)

---

## Architecture

BAKAITI is a **modular monolith**. The frontend and backend are separate deployable applications. Backend capabilities are organized into modules in one API process. Background schedulers run inside that API process. The current architecture does not use microservices, Redis, BullMQ or separate worker processes.

```text
                           VISITORS / USERS
                                  |
                                  v
                 +----------------------------------+
                 | Next.js 16 frontend              |
                 | memelab-web                      |
                 |                                  |
                 | Feed / Explore / Templates       |
                 | Profiles / Post detail           |
                 | Fabric.js meme editor            |
                 | Admin review / performance       |
                 +----------------+-----------------+
                                  |
                       HTTPS + httpOnly cookie
                                  |
                                  v
                 +----------------------------------+
                 | Express 5 REST API               |
                 | memelab-api                     |
                 | Base path: /api/v1               |
                 |                                  |
                 | Helmet / CORS / Cookies          |
                 | CSRF / Rate limits / Zod         |
                 +----------------+-----------------+
                                  |
                                  v
                 +----------------------------------+
                 | Application modules              |
                 | Auth / Users / Posts             |
                 | Likes / Comments / Templates     |
                 | Trending / Trends                |
                 | AI Meme Engine / Performance     |
                 +----------------+-----------------+
                                  |
                 +----------------+----------------+
                 |                |                |
                 v                v                v
          +-------------+  +-------------+  +----------------+
          | PostgreSQL  |  | Cloudinary  |  | External APIs  |
          | Prisma ORM  |  | Image store |  | Tavily         |
          | Users/posts|  | Meme assets |  | Groq / Gemini  |
          | Trends/jobs|  |              |  | Google Trends  |
          | Reviews    |  |              |  | Imgflip, etc.  |
          | Snapshots  |  |              |  |                |
          +-------------+  +-------------+  +----------------+

                 IN-PROCESS BACKGROUND SCHEDULERS
                 ---------------------------------
                 Trend discovery scheduler
                 AI meme engine scheduler
                 Job claim / heartbeat / recovery
                 LangGraph execution and checkpoints
```

### Request lifecycle

```text
HTTP Request
  -> Router
  -> Authentication / Authorization / Validation
  -> Controller
  -> Service
  -> Repository
  -> Prisma
  -> PostgreSQL
```

The application factory supports dependency injection. Production uses Prisma-backed repositories; tests can use in-memory fakes.

### Background execution

- Trend discovery and AI generation have independent schedulers.
- Jobs are persisted in PostgreSQL.
- Database-backed locks prevent duplicate claims.
- Heartbeats extend locks during long-running work.
- LangGraph checkpoints support interrupted workflow recovery.
- Stale claims can be reclaimed through the recovery path.
- Manual admin triggers run asynchronously rather than holding an HTTP request open for the full workflow.
- Scheduler execution is controlled by environment flags.

Because schedulers run in-process, scheduled ticks require the API process to be alive.

---

## Technology stack

### Frontend

| Technology | Role |
|---|---|
| Next.js 16 | Framework and App Router |
| React 19 | UI |
| TypeScript | Static typing |
| Tailwind CSS 4 | Styling |
| Base UI / shadcn-style primitives | Accessible components |
| Lucide React | Icons |
| Framer Motion | Micro-interactions |
| Fabric.js | Meme editor canvas |
| Axios | API communication |
| Geist Sans / Mono | Typography |
| Noto Sans Devanagari | Hindi and Devanagari rendering |

### Backend

| Technology | Role |
|---|---|
| Node.js 20+ | Runtime |
| Express 5 | HTTP API |
| TypeScript | Static typing |
| PostgreSQL | Persistent database |
| Prisma 6 | ORM and migrations |
| Zod | Validation and structured output |
| JWT + httpOnly cookies | Authentication |
| bcryptjs | Password hashing |
| Cloudinary | Image storage |
| Sharp | Image processing and rendering |
| Pino | Structured logging |
| Swagger / OpenAPI | API documentation |
| Vitest + Supertest | Automated testing |

### AI and discovery

| Technology | Role |
|---|---|
| LangGraph.js | Stateful AI workflow orchestration |
| Groq | Primary LLM provider when configured |
| `openai/gpt-oss-120b` | Primary model in the audited configuration |
| Gemini | Fallback LLM provider |
| Tavily | Web search and research |
| Google Trends RSS | Trend discovery |
| Imgflip | Meme template discovery |
| Reddit / X adapters | Optional sources requiring credentials and access |

The provider and model actually used should be recorded with research and generation records.

---

## Frontend

The frontend uses the Next.js App Router.

### Routes

| Route | Purpose |
|---|---|
| `/` and `/feed` | Home feed, For You and Trending, discovery rail |
| `/explore` | Trending posts and discovery |
| `/templates` | Searchable template library |
| `/posts/[postId]` | Post detail and comments |
| `/users/[username]` | Public profile and posts |
| `/editor` | Meme editor |
| `/login` | Login |
| `/register` | Registration |
| `/admin/trends` | Trend candidate review |
| `/admin/ai-memes` | Generated meme review and publishing |
| `/admin/ai-memes/performance` | AI meme performance dashboard |

### Code organization

```text
memelab-web/
├── app/                 # Routes, layouts, providers and global styles
├── components/
│   ├── editor/          # Fabric editor and controls
│   ├── ui/              # Shared UI primitives
│   ├── post-card/
│   ├── template-card/
│   ├── starter-catalogue/
│   ├── feedback-states/
│   └── theme-provider/
├── hooks/               # Auth, posts, likes, comments, templates, trends
└── lib/
    ├── api/             # Typed API client, endpoints, types and errors
    ├── motion.ts        # Shared motion presets
    ├── starter-catalogue.ts
    ├── format.ts
    └── content-filter.ts
```

### Design system

- Geist typography with Noto Sans Devanagari in the sans-serif stack.
- Light and dark themes.
- Shared tokens for surfaces, borders, text, shadows and motion.
- Marigold/orange primary accent in the current design.
- Framer Motion and CSS transitions for restrained interaction feedback.
- Motion respects `prefers-reduced-motion`.
- Reusable loading, empty, error and skeleton states.

### Meme editor

The Fabric.js editor supports:

- Three-pane desktop layout and sheet-based mobile controls.
- Template selection and image uploads.
- Text objects, presets and font selection.
- Hindi and Devanagari text rendering.
- Stickers, shapes and backgrounds.
- Layer ordering and object manipulation.
- Undo and redo history.
- Draft autosave per document.
- Pan and zoom.
- PNG export.
- Publishing exported images as `MEME` posts through the API.

Remote template images require appropriate CORS headers. If a host blocks canvas access, the editor should show an explicit error and retain the local upload path.

### Starter template catalogue

The starter catalogue source is:

- Backend manifest: `memelab-api/bakaiti_indian_meme_starter_100.json`
- Frontend data: `memelab-web/lib/starter-catalogue.ts`

The current frontend implementation described in the supplied project README contains 32 starter templates with verified direct Imgflip image URLs. The broader 100-entry catalogue includes formats that may still need an asset and rights review.

The seed conversion script must emit only entries marked publishable with a verified image asset and required provenance. Never infer publishability from a source page URL.

---

## Backend

The API is an Express 5 application mounted at `/api/v1`.

### Module map

| Module | API mount | Responsibility |
|---|---|---|
| `auth` | `/api/v1/auth` | Register, login, logout and current session |
| `users` | `/api/v1/users` | Profiles, profile edits and user posts |
| `posts` | `/api/v1/posts` | Feed and text/meme post CRUD |
| `likes` | `/api/v1/posts/:id/like` | Like and unlike |
| `comments` | `/api/v1/posts/:id/comments`, `/api/v1/comments` | Comment creation and pagination |
| `templates` | `/api/v1/templates` | Template library, search and categories |
| `trending` | `/api/v1/trending` | Ranked posts |
| `trends` | `/api/v1/trends`, `/api/v1/admin/trends` | Trend candidates and admin review |
| `ai-meme-engine` | `/api/v1/admin/ai-memes` | AI jobs, research, ideation, generation, review and publishing |
| `performance` | Admin AI meme performance routes | Snapshot collection and aggregation |

### Shared infrastructure

- `src/config/` — environment parsing and validation.
- `src/middlewares/` — auth, authorization, CSRF, rate limits, uploads, validation and error handling.
- `src/services/cloudinary.service.ts` — Cloudinary operations.
- `src/utils/` — cookies, tokens, pagination, response envelope and image validation.
- `src/database/` — Prisma client.
- `src/app.ts` — application factory and dependency wiring.

### Image upload flow

1. Accept JPEG, PNG or WebP within the configured size limit.
2. Validate file signature; do not trust MIME type alone.
3. Decode and validate with Sharp.
4. Re-encode the image.
5. Upload to Cloudinary.
6. Store Cloudinary URL and public ID in PostgreSQL.
7. Perform compensating asset cleanup if a later persistence step fails, where supported.

Binary image data is not stored in PostgreSQL or on the API's ephemeral disk.

---

## AI meme engine

The AI meme engine is a TypeScript LangGraph.js workflow. It is designed as a human-controlled content production pipeline.

### Workflow

```text
Discovery
   |
   v
Normalization
   |
   v
Deduplication
   |
   v
Research (Tavily + LLM synthesis)
   |
   v
Verification
   |
   v
Scoring
   |
   v
Ideation (qualified research only)
   |
   v
Idea quality validation
   |
   v
Image generation
   |
   v
Asset and rights validation
   |
   v
PENDING_REVIEW
   |             |
   v             v
REJECTED      APPROVED
                 |
                 v
             PUBLISHING
                 |
                 v
              PUBLISHED
                 |
                 v
       Performance snapshots
                 |
                 v
       Ideation performance guidance
```

Rejected or unverified research must not reach ideation. Rejected ideas must not reach image generation. Approval does not publish a meme; publishing requires a separate explicit admin action.

### Research and verification

- Trend candidates are researched using Tavily and configured LLM providers.
- Evidence, source URLs, dates and confidence are evaluated.
- Verification can reject stale, unsupported or insufficiently sourced claims.
- LLM timeouts or invalid structured output can fall back to a heuristic result; a fallback is not equivalent to verified evidence.
- Provider calls and token usage are recorded where available.
- Research records currently use mutable upserts; stronger historical decision preservation remains an improvement area.

### Ideation

- Only qualified research records are eligible.
- Structured concepts are validated with Zod.
- Concepts include title, caption, setup, punchline, format, audience, language and humour style.
- Deterministic checks evaluate relevance, originality, humour, clarity and cultural suitability.
- Language consistency is checked independently of the model's language label.
- Duplicate, generic, context-free, off-topic and repetitive concepts can be rejected.
- Accepted and rejected ideas, scores and rejection reasons are persisted.
- Language mismatch regeneration is bounded.

### Image generation

**Method A: Rights-cleared template composition**

- Uses admin-promoted or operator-hosted templates with recorded provenance and rights basis.
- Renders original caption and punchline text using Sharp.
- Skips templates when required provenance is missing.

**Method C: Original typography memes**

- Creates original 1200 × 1200 typography layouts.
- Uses multiple palettes and bundled fonts.
- Supports Hindi, Hinglish and English, including Devanagari.
- Does not require a third-party meme image.

### Image validation

Pre-upload checks include:

- Image decoding and corruption.
- Dimensions and blank output.
- Text fit and clipping.
- Caption fidelity.
- Text contrast.
- Duplicate SHA-256 hashes.
- Rights and provenance requirements for template-based images.

Validated assets are uploaded to Cloudinary. Persistence failures use compensating cleanup where supported.

### Human review and publishing

Generated memes enter `PENDING_REVIEW`.

Admins can inspect the generated image, original idea, source trend, research evidence and provenance; add internal notes; approve or reject; and explicitly publish an approved meme.

An append-only event trail records review and publishing actions with actor and timestamp. Publishing uses the existing Posts service and a bot author. Idempotency guards prevent duplicate posts during retries and concurrent requests.

**Automatic publishing is disabled.**

### Performance tracking

The current social API tracks likes and comments. It does not have a view counter or share endpoint.

Snapshots therefore record:

- Likes: measured count.
- Comments: measured count.
- Engagement: likes + comments.
- Views: `null` when unavailable.
- Shares: `null` when unavailable.

Snapshots use hourly windows and are idempotent per post/window. Aggregates include average and median performance by format, language, humour style and category. Low-sample groups are flagged.

Performance guidance is added to future ideation prompts only after a configured minimum sample threshold is met. It is observational and must not be treated as causal evidence.

---

## Trend discovery

The separate trend discovery module collects candidate topics from configured sources.

| Source | Purpose | Availability |
|---|---|---|
| Imgflip | Meme template discovery | Adapter implemented |
| Google Trends RSS | Search interest and emerging topics | Configured RSS adapter |
| Reddit | Public discussion discovery | Requires approved credentials/access |
| X | Public trend discovery | Requires API access and token |

Source availability depends on credentials, provider access and rate limits.

### Discovery flow

```text
Fetch sources
   -> Normalize candidate data
   -> Deduplicate
   -> Classify and score
   -> Persist trend candidates
   -> Admin review
   -> Promote eligible template or research input
```

The audited local configuration uses a four-hour trend discovery interval. The AI engine uses a separate two-hour interval by default. Verify effective values in each environment.

Trend candidates are not automatically public posts.

---

## Database

PostgreSQL is accessed through Prisma.

### Main models

| Model | Responsibility |
|---|---|
| `User` | Accounts and profile information |
| `Post` | Text and meme posts |
| `Like` | User-post likes |
| `Comment` | Post comments |
| `Template` | Approved/editor template records |
| `TrendCandidate` | Discovered trend candidates |
| `TrendResearch` | Research and verification results |
| `MemeIdea` | Meme concepts and quality data |
| `GeneratedMeme` | Rendered assets and lifecycle state |
| `GeneratedMemeEvent` | Append-only review/publishing audit |
| `MemeGenerationJob` | Manual and scheduled AI workflow runs |
| `MemePerformanceSnapshot` | Time-window performance measurements |

### Important constraints

- Unique user email and username.
- One like per user/post.
- Unique idea dedupe key per research record.
- One generated meme per idea where enforced by the schema.
- Unique post reference for generated meme publishing.
- Unique performance snapshot per post and hourly window.
- Foreign keys and indexes for common query paths.

Always inspect the current Prisma schema and migrations before changing models.

### Migrations and seeding

Migrations live in `memelab-api/prisma/migrations/`.

Use additive Prisma migrations for schema changes. Do not edit an already-applied migration in a shared or deployed environment.

Template seeding is explicit and idempotent. The starter manifest conversion script must emit only entries with `publishable: true`, a verified image asset and the required provenance. Backend checks must not trust frontend flags.

---

## API conventions

Base URL:

```text
http://localhost:4000/api/v1
```

Production:

```text
https://<api-host>/api/v1
```

Swagger/OpenAPI:

```text
/api/docs
```

### Response envelope

Success:

```json
{
  "success": true,
  "message": "Request completed",
  "data": {}
}
```

Failure:

```json
{
  "success": false,
  "message": "Request could not be completed",
  "errors": []
}
```

### Pagination

- Feed, profile posts and comments use cursor pagination with `nextCursor` and `hasMore`.
- Template and trending endpoints use page/limit pagination with totals where applicable.

### Authentication

Login and registration set an httpOnly `access_token` cookie. The frontend uses credentialed Axios requests. Tokens are not stored in localStorage.

---

## Security and content rights

### Application security

- Helmet security headers.
- Explicit credentialed CORS allow-list.
- httpOnly JWT cookies.
- bcrypt password hashing.
- Origin-based CSRF protection for mutations.
- Global and authentication rate limits.
- Zod input validation.
- JSON body-size limit.
- Image signature validation and Sharp decoding.
- Prisma parameterized database access.
- Ownership and role checks from the verified session.
- Generic production errors.
- Secrets supplied through environment variables.

### Content and asset rights

- Publicly accessible does not mean freely reusable.
- A source page URL is not a redistribution licence.
- Template generation requires recorded provenance and a rights basis.
- Pending or unverified assets must not be seeded as public templates.
- Retain attribution where required.
- Admin approval is not proof of copyright ownership.
- Use fonts and assets with compatible licences for original typography memes.

### AI content integrity

- Do not fabricate facts, quotes, sources or engagement metrics.
- Present allegations as allegations unless independently verified.
- Keep source evidence associated with generated concepts.
- Require human review before publication.
- Do not use meme quality scoring as a substitute for safety moderation.

---

## Environment variables

Use each app's `.env.example` as the authoritative variable list. Never commit `.env` or `.env.local`.

### Frontend

File: `memelab-web/.env.local`

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_API_URL` | Backend API base URL, including `/api/v1` |

Example:

```env
NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
```

### Backend

File: `memelab-api/.env`

Core production variables include:

| Variable | Purpose |
|---|---|
| `NODE_ENV` | Runtime environment |
| `PORT` | HTTP server port |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | JWT signing secret; use at least 32 characters |
| `FRONTEND_URL` | Comma-separated trusted frontend origins |
| `COOKIE_SAME_SITE` | Cookie SameSite policy |
| `COOKIE_SECURE` | Secure-cookie flag |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary account |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `ADMIN_EMAILS` | Admin account allow-list |

AI and discovery variables include:

| Variable | Purpose |
|---|---|
| `TREND_DISCOVERY_ENABLED` | Enable trend scheduler |
| `AI_MEME_ENABLED` | Enable AI meme scheduler |
| `GROQ_API_KEY` | Groq credentials |
| `GEMINI_API_KEY` | Gemini credentials/fallback |
| `TAVILY_API_KEY` | Tavily search |
| `AI_LLM_PROVIDER` | Research provider selection |
| `AI_IDEATION_PROVIDER` | Ideation provider selection |
| `AI_MEME_MAX_RUNS_PER_DAY` | Daily job creation cap; set a finite production value |
| `AI_MEME_*` | AI workflow limits, intervals, thresholds and execution settings |
| `REDDIT_*` | Reddit adapter credentials/settings |
| `X_BEARER_TOKEN` | X API access |
| `TEMPLATE_SEED_DATA` | JSON input for explicit template seeding |

Exact names and defaults can evolve. Check `memelab-api/.env.example` and `src/config/` before deployment. Production startup should fail fast on malformed or missing required configuration.

Never place secrets in source files, frontend variables or Git.

---

## Local development

### Prerequisites

- Node.js 20 or newer.
- npm.
- Docker or a local PostgreSQL instance.
- Cloudinary account for upload/generation flows.
- Optional provider keys for AI and trend discovery.

### 1. Start the backend

```bash
cd memelab-api
cp .env.example .env
```

Configure local values in `.env`. Typical local settings:

```env
NODE_ENV=development
PORT=4000
FRONTEND_URL=http://localhost:3001
DATABASE_URL=postgresql://postgres:postgres@localhost:55432/memelab
JWT_SECRET=replace-with-a-local-secret-at-least-32-characters
COOKIE_SAME_SITE=lax
COOKIE_SECURE=false
```

Start PostgreSQL and the API:

```bash
docker compose up -d
npm install
npm run db:migrate:deploy
npm run dev
```

API: `http://localhost:4000`  
Health: `http://localhost:4000/health`  
API docs: `http://localhost:4000/api/docs`

### 2. Start the frontend

In another terminal:

```bash
cd memelab-web
cp .env.example .env.local
```

Set:

```env
NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
```

Then:

```bash
npm install
npm run dev -- -p 3001
```

Frontend: `http://localhost:3001`

The API `FRONTEND_URL` must exactly match the frontend origin. The frontend API URL must point to the backend.

### 3. Optional AI setup

Add credentials to the backend `.env`:

```env
GROQ_API_KEY=
GEMINI_API_KEY=
TAVILY_API_KEY=
```

Keep schedulers disabled while initially validating the application. Use admin-triggered runs for controlled tests. Enable scheduled execution only after reviewing provider quotas, run caps and operational settings.

---

## Database commands

Run from `memelab-api/`.

Apply committed migrations:

```bash
npm run db:migrate:deploy
```

Create a development migration:

```bash
npx prisma migrate dev --name describe_the_change
```

Generate Prisma client:

```bash
npx prisma generate
```

Open Prisma Studio:

```bash
npx prisma studio
```

Seed approved templates:

```bash
npm run db:seed
```

Convert the starter manifest to eligible seed JSON:

```bash
node scripts/starter-template-seed.mjs
```

Review generated output before seeding. A source URL or frontend badge is not sufficient rights evidence.

---

## Testing

### Backend

From `memelab-api/`:

```bash
npm test
npm run build
```

The Vitest/Supertest suite primarily uses in-memory repository fakes and mocked external services. PostgreSQL-backed migration and checkpoint behavior should also be tested against a real local PostgreSQL instance when relevant.

### Frontend

From `memelab-web/`:

```bash
npm run lint
npm run build
```

Run the TypeScript check using the script in the app's `package.json`, if separate from the build.

### Last reported verification

The latest Phase 7 audit report supplied for this repository recorded:

- 191 backend tests passed.
- 1 test skipped.
- API and web typechecks clean.
- Web lint and production build clean.
- Database integrity checks reported no duplicate or orphan records in the audited datasets.

These are historical results, not a guarantee about the current working tree. Re-run checks after changes.

---

## Deployment

Intended deployment split:

| Component | Platform |
|---|---|
| Frontend | Vercel |
| Backend | Render Web Service |
| Database | PostgreSQL provider such as Neon |
| Images | Cloudinary |

### Backend on Render

The root `render.yaml` defines the Render Blueprint.

1. Create a Blueprint from the repository.
2. Confirm the PostgreSQL database and API service.
3. Set required secrets and environment values.
4. Set the frontend origin in `FRONTEND_URL`.
5. Deploy and verify `/health`.
6. Verify `/api/docs`.
7. Confirm Prisma migrations have been applied.

Typical build flow:

```bash
npm install
npx prisma migrate deploy
npx prisma generate
npm run build
```

Start command:

```bash
npm start
```

Use the exact commands in the current `render.yaml` and backend `package.json` if they differ.

### Frontend on Vercel

1. Import the repository.
2. Set Root Directory to `memelab-web`.
3. Use the Next.js framework preset.
4. Set `NEXT_PUBLIC_API_URL` to the deployed API URL including `/api/v1`.
5. Deploy.
6. Add the Vercel origin to backend `FRONTEND_URL`.
7. Restart or redeploy the backend after changing CORS/cookie settings.

For cross-site production cookies:

```env
COOKIE_SAME_SITE=none
COOKIE_SECURE=true
```

Use HTTPS for both frontend and API.

### Production checklist

- [ ] `DATABASE_URL` points to durable PostgreSQL.
- [ ] Production `JWT_SECRET` is strong and unique.
- [ ] `FRONTEND_URL` contains only trusted origins.
- [ ] Cross-site cookies use `SameSite=None; Secure`.
- [ ] Cloudinary credentials are configured.
- [ ] `ADMIN_EMAILS` is configured and verified.
- [ ] Provider keys are configured only when required.
- [ ] Scheduler settings are intentional.
- [ ] `AI_MEME_MAX_RUNS_PER_DAY` has a finite production value.
- [ ] Database migrations are applied.
- [ ] Template seed data has been rights-reviewed.
- [ ] No `.env` files or secrets are committed.
- [ ] Health check and API documentation are reachable.
- [ ] Admin review and explicit publishing have been tested.
- [ ] Database backup and retention policies are configured.

---

## Operations

The latest Phase 7 audit reported these effective local settings. Production values must be verified in the deployed environment.

| Setting | Audited local value |
|---|---|
| Trend discovery interval | 4 hours |
| AI engine interval | 2 hours |
| Maximum trends queued per run | 5 |
| Search budget per run | 15 |
| Maximum concepts per trend | 3 |
| Maximum memes per cycle | 3 |
| Job lock TTL | 10 minutes |
| Lock heartbeat | 2 minutes |
| LLM primary | Groq `openai/gpt-oss-120b` |
| LLM fallback | Gemini |
| Global rate limit | 300 requests / 15 minutes |
| Auth rate limit | 20 requests / 15 minutes |

Operational notes:

- Trend discovery and AI generation are separate schedulers.
- An AI scheduler tick does not necessarily discover new trends.
- Schedulers run only while the API process is alive.
- In the audited configuration, `AI_MEME_MAX_RUNS_PER_DAY=0` means unlimited. Set a finite production value.
- Provider quotas can cause fallback, candidate rejection or an observable job error.
- Monitor token usage, Tavily calls, Cloudinary storage and bandwidth.
- The Phase 7 audit identified missing automated checkpoint pruning. Add a tested retention policy before checkpoint volume becomes difficult to maintain.
- Expired locks from stopped local processes are designed to be reclaimed by the recovery mechanism.

---

## Limitations and roadmap

These limitations were identified in the supplied Phase 7 audit and product discussions. Verify against the current code before treating each item as still open.

### Platform

- No refresh-token flow, email verification or password reset in the MVP auth flow.
- No nested comments or follow system.
- Rate limiting is in-memory and per API instance.
- No dedicated server-side UGC moderation system was confirmed in the audit.
- Template administration is primarily through seed tooling and database operations.

### AI and operations

- Automatic publishing is disabled; AI-generated memes require human review and explicit publishing.
- Views and shares are not tracked by the current social API.
- Cost estimates are not fully populated for every provider and operation.
- Checkpoint pruning/retention needs a safe operational policy.
- Pending-review Cloudinary assets may be accessible to anyone who knows their unguessable URL, depending on delivery configuration.
- Reddit and X adapters depend on approved credentials and access.
- Research records are mutable upserts; historical verification decisions need stronger version preservation.
- Performance guidance is correlation-based, not causal evidence.
- Small samples must not drive aggressive ranking or prompt changes.

### Proposed product direction: Internet Pulse

A text-first discovery section, tentatively called **Internet Pe Kya Chal Raha Hai?**, could surface current internet happenings and discussions alongside memes.

Potential categories:

- Internet Lafda
- Influencer discussions
- Bollywood
- Cricket
- Tech drama
- Reddit discussions
- Viral topics
- Funny internet moments

This feature should reuse trend discovery and research infrastructure where practical. It must provide source links, distinguish confirmed facts from allegations and opinions, avoid fabricated reactions, and use editorial review for sensitive claims.

Do not describe Internet Pulse as implemented until its routes, data model, source integrations and admin review flow have been verified in the codebase.

### Suggested priorities

1. Add server-side UGC moderation.
2. Configure a finite daily AI job cap in production.
3. Implement accurate provider and infrastructure cost accounting.
4. Add safe checkpoint retention and pruning.
5. Improve access controls for pending-review assets.
6. Preserve immutable research evidence for published AI memes.
7. Build Internet Pulse as a source-attributed, text-first discovery experience.
8. Collect meaningful audience data before considering autonomous publishing.

---

## Contributing

1. Create a focused branch.
2. Inspect the relevant module and tests before changing behavior.
3. Preserve API contracts unless a migration is required.
4. Add or update tests for new behavior.
5. Run backend tests and build.
6. Run frontend lint, typecheck and build.
7. Use additive Prisma migrations for schema changes.
8. Never commit secrets, local databases or credentials.
9. Do not seed third-party images without verified usage rights.
10. Update this README when architecture, environment variables, routes or operational behavior changes.

---

## License

Add the project's chosen software licence before making the repository public. Without a licence file, reuse of this code is not automatically permitted.
