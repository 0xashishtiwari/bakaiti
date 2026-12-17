# BAKAITI

> Internet pe bakaiti, yahan hoti hai. Create memes. Share laughs. Join the chaos.

Monorepo containing the full BAKAITI application:

```
memelab-web/   Next.js 16 frontend (Vercel)   -> see memelab-web/README.md
memelab-api/   Express 5 + Prisma backend (Render) -> see memelab-api/README.md
```

## Local development

Run the API first (`memelab-api`: Postgres via `docker compose`, migrations,
`npm run dev` on port 4000), then the frontend (`memelab-web`:
`npm run dev -- -p 3001`). Full instructions, env vars, and port/CORS
notes are in each subproject's README.

## Deployment

- **Frontend → Vercel:** import this repo, set the project's **Root
  Directory** to `memelab-web`, and set `NEXT_PUBLIC_API_URL` to the
  deployed API base URL (e.g. `https://<api>.onrender.com/api/v1`) before
  building — it is inlined at build time.
- **Backend → Render:** create a PostgreSQL instance and a Web Service
  with **Root Directory** `memelab-api` (or use `memelab-api/render.yaml`),
  build `npm install && npx prisma migrate deploy && npm run build`,
  start `npm start`, health check `/health`. Set `FRONTEND_URL` to the
  Vercel origin and the production cookie flags
  (`COOKIE_SAME_SITE=none`, `COOKIE_SECURE=true`).
- **Cloudinary** credentials are required for meme image uploads on the
  backend; the starter meme catalogue can optionally be seeded into the
  templates library via `node scripts/starter-template-seed.mjs` +
  `TEMPLATE_SEED_DATA` (see `memelab-api/README.md`).
