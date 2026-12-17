# BAKAITI Web

> Internet pe bakaiti, yahan hoti hai. Create memes. Share laughs. Join the chaos.

Frontend for the backend API (`../memelab-api`): a feed-first social platform
with auth, feed, meme editor (Fabric.js), trending/explore, templates, post
detail and profiles. App data comes from the backend — there is no mock
data; the one exception is the starter meme catalogue, a curated static
list of Imgflip template images (see Editor notes).
(The `memelab-*` package/directory names are technical identifiers and are
intentionally unchanged.)

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript
- Axios (`lib/api/`) with `withCredentials: true` — auth is the backend's
  httpOnly `access_token` cookie; tokens are never stored client-side
- Tailwind CSS 4 + shadcn-style UI primitives (Base UI) + Lucide icons
- Framer Motion micro-animations (shared presets in `lib/motion.ts`), on top
  of `tw-animate-css` enter/exit animations for dialogs, sheets and menus
- Geist Sans/Mono with Noto Sans Devanagari in the sans stack (Hindi text
  renders in the loaded face at 400–700 — see Design system below)

## Routes

| Route | Purpose |
|---|---|
| `/` (`/feed`) | Home feed (For You / Trending tabs), composer, discovery rail |
| `/explore` | Trending posts of the last 30 days, ranked |
| `/templates` | Template library (search, section/category filters, pagination) |
| `/posts/[postId]` | Post detail with comments |
| `/users/[username]` | Public profile + their posts |
| `/editor` | Meme editor (Fabric.js); accepts `?templateId=`, `?postId=`, or starter `?imageUrl=&name=` |
| `/login`, `/register` | Auth screens |
| `/admin/trends`, `/admin/ai-memes` | Admin review queues (admin accounts only) |

## Design system

Tokens live in `app/globals.css` (`@theme`): marigold primary, per-theme
`--shadow-card`/`--shadow-pop`, and a type scale — display 26 / title 20 /
body 15 / caption 13 with matched `leading-*` tokens. Light and dark themes
are both supported (`components/theme-provider.tsx`, persisted to
`localStorage: bakaiti-theme`, no-flash init script in the root layout).

Scrollbars are part of the system, don't fight them at call sites:

- `scrollbar-gutter: stable` on `html` — the centered feed column never
  jumps when a scrollbar appears/disappears between routes
- Thin, transparent-track, floating-pill thumbs globally (theme-aware,
  darker on hover); editor panels get a slimmer variant
  (`.editor-panel-scroll`, with `overscroll-behavior: contain`)
- `overflow-x: clip` on `body` kills accidental horizontal page scroll
  without breaking `position: sticky` (unlike `overflow-x: hidden`)
- `.scrollbar-none` for intentional swipe strips (editor toolbars, icon
  rails) — still scrollable, no visible track

Panels: the desktop sidebar is grouped (Menu/Admin sections, sliding
active pill, tooltips + `aria-label`s on the icon rail, marigold Create
CTA, bordered account panel in the footer); the feed discovery rail
sections are raised cards with icon-chip headings; editor side panels
have sticky headers and animated tab switches. A floating back-to-top
button appears beyond 700px of scroll on shell routes. All motion
honors `prefers-reduced-motion` (`MotionConfig reducedMotion="user"` +
a CSS kill-switch).

## Running locally

The API and the frontend use different ports (both default to 3000, so pick
one side to move). The backend only allows origins listed in its
`FRONTEND_URL`, so the frontend origin must be added there.

Backend (`../memelab-api`):

```bash
# .env — at minimum:
PORT=4000
FRONTEND_URL=http://localhost:3001
DATABASE_URL=postgresql://memelab:memelab@localhost:55432/memelab?schema=public
JWT_SECRET=<at least 32 chars>

docker compose up -d
npm run db:migrate:deploy
npm run dev          # http://localhost:4000, docs at /api/docs
```

Frontend:

```bash
cp .env.example .env.local   # NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
npm install
npm run dev -- -p 3001       # http://localhost:3001
```

Production: set `NEXT_PUBLIC_API_URL` to the deployed API base URL
(`https://<api>/api/v1`) at build time, put the deployed frontend origin in
the backend's `FRONTEND_URL`, and keep the backend's production cookie
settings (`COOKIE_SAME_SITE=none`, `COOKIE_SECURE=true`) for cross-domain
deployments.

## API layer

Contracts were taken from the backend README, the Swagger annotations in
`src/modules/**/*.routes.ts`, and the Zod/service shapes:

- `lib/api/types.ts` — request/response types (envelope, `PublicUser`,
  `Post`, `CommentItem`, `TemplateItem`, `TrendingPost`, pagination)
- `lib/api/client.ts` — Axios instance (`baseURL` from
  `NEXT_PUBLIC_API_URL`, `withCredentials`), unwraps
  `{ success, message, data }`, reports 401s to the auth provider
- `lib/api/errors.ts` — `ApiError` normalization (envelope `errors[]`,
  network failures, status helpers)
- `lib/api/endpoints.ts` — one typed function per backend route
- `hooks/use-auth.tsx` — session state resolved from `GET /auth/me`
- `hooks/use-posts.ts` — feed / user posts (cursor), post detail, mutations
- `hooks/use-likes.ts` — optimistic like toggle with rollback
- `hooks/use-comments.ts` — cursor comment lists, create/delete
- `hooks/use-templates.ts` / `hooks/use-trending.ts` — page pagination

Pagination follows the backend: feed, user posts and comments use opaque
`nextCursor`/`hasMore`; templates and trending use `page`/`limit` with
`total`/`totalPages`.

## Editor notes

Publishing exports the canvas as PNG and uploads it as a `MEME` post
(multipart `type`/`content`/`image`); editing a post PATCHes the same
shape. Template images are loaded cross-origin (`anonymous`) so the canvas
isn't tainted — a template host without CORS headers fails with an explicit
message and the file-upload path still works.

### Starter memes

The feed's discovery rail has a **Starter memes** panel (32 templates)
backed by `lib/starter-catalogue.ts`, generated from the backend manifest
`../memelab-api/bakaiti_indian_meme_starter_100.json`. Every entry is a
ready-to-use blank meme template with a verified direct Imgflip image URL
(HTTP 200, `image/*`, CORS `*` — re-verified before inclusion): 20 Indian
templates (Mogambo, Hera Pheri, Pushpa, Gabbar, Kaleen Bhaiya, Kohli,
3 Idiots scenes, Binod, Harshad Mehta…) and 12 internet classics (Drake,
Distracted Boyfriend, This Is Fine…). Picking one opens
`/editor?imageUrl=…&name=…` with the image already loaded as the canvas
base. Thumbnails fall back to a placeholder tile if a host image ever
fails to load. Unlike DB templates these are hot-linked from Imgflip by
design (see Known integration notes); keep the web data file and the API
manifest in sync when curating entries.

## Known integration notes

- Backend `FRONTEND_URL` defaults to a Vite origin (`http://localhost:5173`)
  and its `PORT` defaults to 3000 — the same as Next. Configure both sides
  as shown above; no code change needed.
- Meme publishing needs the backend's Cloudinary variables configured;
  text posts work without them.
- DB template rows must point at images you own (seed via the backend's
  `TEMPLATE_SEED_DATA`); the UI renders whatever URLs the API returns. The
  separate starter catalogue is the one exception: it hot-links verified
  Imgflip template images (CORS-enabled, editor-safe) and never goes
  through the templates API.
