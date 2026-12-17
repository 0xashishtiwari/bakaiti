# BAKAITI AI Meme Engine — Phase 0 Architecture Audit (updated)

Date: 2026-12-18 · Scope: read-only audit of `memelab-api` + `memelab-web`, live-probed.
**Supersedes the earlier Phase 0 draft** (written before Phase 1–2 were built; its
"nothing installed / no LangGraph" claims are now false). No implementation code changed.

## 0. Executive summary — current state

Phase 1 (LangGraph integration + autonomous discovery) and Phase 2 (research,
verification, scoring) are **already implemented, wired, and tested** in
`src/modules/ai-meme-engine/`. Phases 3–7 (ideation → publishing → auto-publish →
performance) are **not implemented**: the graph ends at scoring.

Live-verified 2026-12-18 (this audit): Imgflip 200/100 memes, Google Trends RSS IN 200,
Tavily search OK (key present), Gemini structured output OK (`gemini-flash-latest`),
Cloudinary ping OK. DB: 153 candidates (87 IMGFLIP AWAITING_REVIEW, 53 GOOGLE_TRENDS
DISCOVERED, 13 APPROVED), 14 templates, 1 user, 0 posts, **0 TrendResearch rows**,
2 COMPLETED + 1 stale RUNNING AI jobs, LangGraph checkpoint tables present
(`checkpoints`, `checkpoint_blobs`, `checkpoint_writes`, `checkpoint_migrations`).

Tests: `npm test` → 9 files, 84 passed / 1 skipped (Postgres-checkpoint test gated on
`AI_MEME_PG_URL`). `npm run typecheck` → clean.

Blockers/risks found: (a) completed jobs show `researched=0, searchCalls=0` — they ran
the Phase-1 graph; no live Phase-2 research has persisted yet; (b) one SCHEDULED job
stuck RUNNING with expired lock (reclaimable, but reclaim re-invokes the same thread);
(c) AI env vars absent from `.env.example` and `render.yaml`; (d) almost all source is
uncommitted in git (only 8 files tracked in memelab-api).

## 1. Existing trend discovery implementation

Flow (`src/modules/trends/`): scheduler → `TrendsService.runDiscovery()`
(`trends.service.ts:57-149`): per source `fetchWithRetry` (3×, backoff) →
`classifyTrend()` heuristic (`classifier.ts`, keyword-only, no LLM) →
`computeTrendScore()` (`ranking.ts`: 35% recency, 25% engagement log-norm, 15%
cross-platform, 15% regional IN=1.0/GLOBAL=0.6, 10% persistence) → upsert on
`@@unique([source, externalId])` → expire unseen >45d (`EXPIRED`).
Lifecycle `DISCOVERED → AWAITING_REVIEW` (meme && conf ≥0.55) → `APPROVED`
(→Template) / `REJECTED`. Cross-source dedupe = normalized-name match in 14d window,
only boosts `sourcesSeen`; rows never merge. Upsert is check-then-create (not atomic).
`TrendsService.approve()` (`:231-280`): Reddit items require admin-supplied
rights-verified URL (422); HEAD-verify image, optional Cloudinary re-host,
`template.create(candidateId=@unique)` idempotent repair path. Non-transactional.

Known defects carried from prior audit, still present: Reddit token fetch has no
timeout (`sources.ts:186-194`); trend-scheduler stop handle discarded in `app.ts`;
manual `/discover` bypasses scheduler overlap guard and is synchronous; status reflux
on rediscovery (DISCOVERED never promoted); whole-adapter retry re-spends paid calls;
discovery env numbers unvalidated (`NaN` interval risk).

## 2. Source adapters and actual availability

Contract `{name, configured, fetch()}` (`sources.ts:20-24`); unconfigured adapters are
skipped (`ok:false, 'not configured'`).

| Source | Endpoint | Auth | Live status (this audit) |
|---|---|---|---|
| Imgflip | `api.imgflip.com/get_memes` | none | ✅ 200, 100 memes |
| Google Trends RSS | `trends.google.com/trending/rss?geo=IN` + `US` | none | ✅ 200 (10 items IN); text-only, regex-parsed |
| Reddit | OAuth + `oauth.reddit.com/r/{IndianDankMemes,indianmemer,memes,wholesomemes}/hot` | app credentials | ❌ keys absent in `.env` → skipped. Legacy-only (new Data API requests closed 31 Oct 2026 per header) |
| X | `api.x.com/2/trends/by/woeid/{23424848,1}` | Bearer, pay-per-use | ❌ no token → skipped |
| TikTok/other social | — | — | ❌ not integrated by design (no commercial API); no YouTube/IG code |
| Tavily Search/Extract/News | `@tavily/core`, news = Tavily `topic:'news', timeRange:'week'` | `TAVILY_API_KEY` | ✅ live probe OK; real code in `tools/` |
| Gemini LLM | `@langchain/google-genai` structured output | `GEMINI_API_KEY` | ✅ live probe OK (`gemini-flash-latest`) |

## 3. Existing Prisma models and reusable tables

8 models in `prisma/schema.prisma`. Only enum: `PostType{MEME,TEXT}`; statuses are
`VarChar` app-level strings. No relations on Template/TrendCandidate/MemeGenerationJob/
TrendResearch loose uuids (application-enforced integrity).

| Model | Reuse | Gaps |
|---|---|---|
| `TrendCandidate` | Discovery queue; unique `[source,externalId]`; provenance+score+status | No language, evidence quality, reviewer audit |
| `Template` | Rights-cleared assets; `candidateId @unique` promotion anchor | `TemplateRepository` has no `create` (approve bypasses via raw prisma); no licence field |
| `Post` | Publishing target (feed/trending surface) | No provenance (trend/job/meme), no idempotency key, no bot author yet (1 user total, 0 posts) |
| `MemeGenerationJob` ✅ exists | Run record + DB lock (`lockedBy/lockExpiresAt`, `claimNext` conditional updateMany, 10-min TTL) + LangGraph `thread_id`; counters search/llm/image calls, estCost | `generated/published/imageCalls/estCostUsd` never populated by runner yet; no whole-run timeout |
| `TrendResearch` ✅ exists | Per-candidate research: summary, verifiedFacts/sources/evidenceUrls (Json), fabricatedRefs, confidence, memePotential, opportunityScore, rejectionReasons, provider/model, call counts | Currently 0 rows in DB — Phase 2 not yet live-run to verification |
| `User/Like/Comment` | Authorship + Phase 7 performance signals | No system/bot user; no `role` (admin = `ADMIN_EMAILS` env) |

Missing entities for Phases 3–6 (additive migrations): `MemeIdea`, `GeneratedMeme`
(with `postId? @unique` publish idempotency anchor, method A/B/C, quality/rights
verdicts, rejectionReasons), `MemeReview` (audit trail), `MemePerformance` (optional
snapshots). Migrations so far: `init`, `trend_discovery`, `20261218000001_ai_meme_engine`,
`20261218000002_ai_meme_research` (idempotent `IF NOT EXISTS` style).

## 4. Publishing and Cloudinary services

- **Posts path (canonical publish sequence):** `PostsService.createPost`
  (`posts.service.ts:63-107`): `validateAndProcessImage` (Sharp magic-byte sniff,
  decode, ≤8000px, EXIF-rotate re-encode — `utils/image.ts`) → `CloudinaryService.upload`
  (`upload_stream`, single `CLOUDINARY_FOLDER`, quality auto) → DB write → compensating
  delete on failure. No `$transaction` anywhere in `src/`; no idempotency on posts.
- **Trends approve path:** HEAD-only verify, no Sharp, no orphan cleanup (see §1).
  Keep its Reddit rights gate + `candidateId @unique` repair pattern.
- **AI publishing: NOT implemented.** No GeneratedMeme/Post creation from the engine;
  `AI_MEME_AUTO_PUBLISH` is parsed and echoed in `/status` but consumed nowhere.
- Cloudinary live-verified this audit (ping ok, 499/500 allowance remaining).

## 5. Existing admin review workflow

Backend: `/api/v1/admin/trends` behind `createRequireAuth` + `createRequireAdmin`
(email ∈ `ADMIN_EMAILS`, re-read from DB each request — `trends.routes.ts:16-33`).
List (status/category/region/search, score-ordered, paginated), synchronous
`POST /discover`, `GET /:id`, `POST /:id/approve` (optional name/category/region/imageUrl;
no status gate), `POST /:id/reject` (409 if APPROVED). No reviewer/reason recorded.
Public `GET /trends` exposes topics only (no imageUrl) — mirror for unapproved AI assets.

AI routes exist (`ai-meme.routes.ts`): `POST /run-discovery` (202 async), `GET /jobs`,
`GET /jobs/:id`, `GET /status`. Missing per spec: `POST /generate`, `GET /reviews`,
`POST /:id/approve|reject|regenerate`.

Frontend (`memelab-web`, Next 16.5.3): single admin page `app/admin/trends/page.tsx`
(search, status pills, run-discovery, approve-with-image-URL/reject; sidebar link only
when `user.isAdmin`; no mobile-nav admin link). Landing `/` = feed (`app/feed/page.tsx`,
For You `/posts` + Trending `/trending`). Editor = Fabric.js manual canvas. **No AI
surface at all** in web (no ai-memes client, jobs, reviews, costs). Client auth = httpOnly
cookie via Axios (`withCredentials`, 30s timeout — note: sync `/discover` can exceed it).

## 6. Existing scheduler implementation

Two in-process schedulers (no cron/Redis/BullMQ — per spec): trends
(`trends/scheduler.ts`, in-memory overlap flag, stop handle discarded) and AI meme
(`ai-meme-engine/ai-meme.scheduler.ts`, ticks through `AiMemeCoordinator`, DB claim
lock, stop handle retained → wired into `server.ts` graceful shutdown). Local `.env`:
both enabled (trends 4h, AI default 2h). AI discovery node calls
`TrendsService.runDiscovery()` unconditionally, so AI runs discover even if
`TREND_DISCOVERY_ENABLED=false`. Coordinator serializes in-process + claims in Postgres;
lock TTL 10 min but a full run can exceed it (one manual job took 5m35s for discovery
alone) → cross-replica duplicate-run risk until heartbeat/timeout added.

## 7. Missing LangGraph capabilities (current)

Installed and wired: `@langchain/langgraph@1.8.1`,
`@langchain/langgraph-checkpoint-postgres@1.2.0` (`PostgresSaver.fromConnString` +
`setup()`, `thread_id=job.id`, tables verified in DB), `@langchain/google-genai@2.3.11`,
`@tavily/core@1.1.0`, `@langchain/core@1.5.6` (peer), zod v4. Graph:
`discovery → normalization → dedupe → research → verification → scoring → END`
(`graph/meme-graph.ts`). Checkpoint-resume proven only in tests (MemorySaver +
gated `AI_MEME_PG_URL` Postgres test, skipped by default).

Missing: ideation, selection, image-generation, quality-check, rights-check,
approval/interrupt, publishing nodes (explicitly deferred in code comments);
OpenAI/image-provider abstractions; LangSmith (optional); dynamic query generation
(research queries are 2 fixed templates from candidate name,
`research.service.ts:37-40`); real dedupe removal (node only counts duplicates);
per-trend loop/cursor (nodes iterate the ≤5 queue internally instead).

## 8. Proposed LangGraph state schema (target vs current)

Current (`graph/meme-state.ts`, Annotation.Root): `jobId, trigger, discovered, created,
updated, expired, queue[], duplicates, researched, verified, qualified, rejected
(sum reducer), searchCalls, llmCalls, errors[] (append)`. Ids/small results only — correct.

Target additions per phase (same conventions): `budget{searchRemaining,maxImages}`,
`ideas[]` (zod MemeIdea drafts), `selectedIdeaId`, `generatedMemeId`,
`asset{url,publicId,provider,method}`, `quality{total,dimensions,hardGates}`,
`rights{status,basis,attribution}`, `decision`, `rejectionReasons[]`, `postId`,
`usage{imageCalls,estCostUsd}`. Every LLM response zod-parsed (`withStructuredOutput`
already used for research).

## 9. Proposed node and conditional-edge architecture

```
START → discovery (existing runDiscovery + bounded queue ≤5)
  → normalization → dedupe (deterministic; future: actually drop dupes)
  → research ✦ (Tavily ≤3 calls/trend, budget 15/run; injection-framed evidence)
  → verification (det: no fabricated refs, ≥2 facts, ≥2 domains, dated ≤14d, conf ≥0.3)
  → scoring (det: 40% trendScore + 35% confidence + 25% memePotential; ≥50 → qualified)
  → ideation ✦ (Phase 3: 3–5 concepts/trend, Hinglish/Hindi/English, caption-similarity guard)
  → selection (det) → image-generation (Phase 4: A template+Sharp | B provider+Sharp | C typography)
  → quality-check (det + ✦ semantic; hard gates: rights/safety/duplicate/corrupt)
  → rights-check (det state machine) → publishing-decision
  → approval interrupt (Phase 5 default) | auto-publish (Phase 6, policy-gated)
  → publishing via PostsService sequence + GeneratedMeme.postId @unique
  → END
```
Deterministic: URL/date/dedupe/scoring/image/rights/publish/retry. LLM ✦: research
synthesis (exists), ideation, semantic quality only. Conditional edges to add with
each phase; bounded retries (≤1) inside nodes; no graph-level loops beyond queue cursor.

## 10. Required package dependencies

Already installed (Phase 1 done): `@langchain/langgraph`, `@langchain/langgraph-checkpoint-postgres`,
`@langchain/google-genai`, `@tavily/core`. Already present: zod@4, sharp, cloudinary@2,
pino, prisma@6, express@5, vitest. To add later only: `@langchain/openai` (only if a
second LLM provider is wanted), an image-provider SDK or fetch adapter (Phase 4,
behind our interface). Explicitly not adding: Redis/BullMQ, Python, cron libs.

## 11. Required environment variables

Parsed in `src/config/env.ts:153-168` (`aiMeme` group) — but **missing from
`.env.example` and `render.yaml`** (production relies on dashboard env):

| Variable | Default (code) | Status |
|---|---|---|
| `AI_MEME_ENABLED` / `AI_MEME_INTERVAL_MS` / `AI_MEME_INITIAL_DELAY_MS` | false / 7200000 / 15000 | local `.env`: enabled |
| `AI_MEME_MAX_TRENDS_PER_CYCLE` / `_MAX_MEMES_PER_CYCLE` / `_CONCEPTS_PER_TREND` / `_MAX_IMAGE_CONCURRENCY` | 5 / 3 / 3 / 1 | last three parsed but unused until Phases 3–4 |
| `AI_MEME_AUTO_PUBLISH` / `AI_MEME_QUALITY_THRESHOLD` / `AI_MEME_OPPORTUNITY_THRESHOLD` | false / 70 / 50 | auto-publish unused until Phase 6 |
| `AI_MEME_SEARCH_BUDGET_PER_RUN` | 15 | used by research node |
| `AI_LLM_MODEL` | `gemini-flash-latest` | used |
| `TAVILY_API_KEY`, `GEMINI_API_KEY` | — | ✅ set locally + live-verified |
| `AI_LLM_PROVIDER`, `AI_IMAGE_PROVIDER/MODEL`, `AI_BOT_USER_ID`, `AI_MEME_DAILY_SPEND_CAP_USD`, `LANGSMITH_*` | — | proposed, not yet in code |

Existing reused: `DATABASE_URL`, `CLOUDINARY_*`, `ADMIN_EMAILS`, `TREND_DISCOVERY_*`,
`JWT_SECRET`. Test-only: `AI_MEME_PG_URL`.

## 12. External provider requirements

Have + verified: Tavily (search/extract), Gemini (structured output), Cloudinary,
Imgflip, Google Trends RSS. Absent: Reddit OAuth (legacy/dead-end), X bearer
(pay-per-use $0.01/trends call), any image-generation provider (Phase 4 decision:
Method A/C need none and should ship first), LangSmith (optional). Bot/system User
for AI-authored posts does not exist — Phase 5 decision needed.

## 13. Cost and resource considerations

Bounded today: ≤5 researched/run, Tavily budget 15/run (≤3/trend), 1 LLM call/trend,
sequential queue, node timeouts (search 20s, extract 30s, LLM 60s). No daily spend cap,
no token accounting, `estCostUsd` never written. Dominant future cost = Method B images;
keep Methods A/C first. One manual discovery-only job took 5m35s (120 items × DB
round-trips + retries) — research adds ~10–30s/candidate; runs must stay async (they are:
202 + job). Checkpoint tables grow unbounded — prune in Phase 7. Render free plan +
in-process scheduler: DB claim lock is the real guard; add lock heartbeat or run
deadline before enabling multi-replica/long runs.

## 14. Detailed phased implementation plan (re-grounded)

- **Phase 0 (this audit):** done. Exit: findings here; stale draft corrected.
- **Phase 1 ✅ shipped:** LangGraph+PostgresSaver, `MemeGenerationJob`, coordinator
  lock, scheduler v2, 4 admin endpoints, checkpoint resume test. Remaining polish:
  commit the uncommitted tree; add AI vars to `.env.example`/`render.yaml`.
- **Phase 2 ✅ code shipped, ❌ not yet live-proven:** Tavily tools, `TrendResearch`,
  research/verification/scoring nodes, Gemini structured synthesis w/ citation
  allowlist + fabricated-ref rejection, heuristic fallback. Next: one real run →
  persisted QUALIFIED/REJECTED rows with reasons; fix before Phase 3.
- **Phase 3:** `MemeIdea` migration; ideation node (✦, zod concepts 3–5/trend,
  language/audience/format, contextRefs); caption-similarity vs recent ideas;
  selection node. Tests: mocked LLM, duplicate-caption block.
- **Phase 4:** `GeneratedMeme` migration; image provider interface; Method A
  (approved template + Sharp text) and C (typography) first, B behind flag;
  `validateAndProcessImage` → Cloudinary; quality node (det + ✦) with configurable
  weights (freshness20/relevance20/originality20/humour15/visual10/context10/
  provenance5 starting point) and hard gates (rights, safety, duplicate, corrupt).
- **Phase 5:** bot user; publishing service (`$transaction`, `postId @unique`,
  idempotency key, audit `MemeReview`); approval `interrupt()` + routes
  `GET /reviews`, `POST /:id/approve|reject|regenerate` (+edit caption);
  admin AI section in web (`/admin/ai-memes` page mirroring trends page).
- **Phase 6:** flip `AI_MEME_AUTO_PUBLISH` only with all gates + daily spend cap +
  ≥2 weeks measured Phase-5 false-approve data; kill-switch test.
- **Phase 7:** `MemePerformance` snapshots vs community baseline, source/provider
  metrics, checkpoint pruning, scoring-weight tuning from outcomes.

Cross-phase invariants: reuse `TrendsService.runDiscovery` (never duplicate discovery);
admin behind `createRequireAdmin`; every external call budgeted+timeboxed; web evidence
treated as untrusted (injection framing exists in Gemini prompt — keep + extend to
ideation/quality prompts); no fabricated metrics/refs; mock providers in tests, one
opt-in live smoke per phase gated on keys.

---

## Phase 2 live-proof addendum (2026-12-18)

**Why both earlier COMPLETED jobs showed `researched=0`:** Job `4063793e` ran the
Phase-1 graph (no research node; checkpoint channels end at `dedupe`). Job
`d230789e` ran Phase 2, but its checkpointed `errors` show all 5 candidates failed
with `Gemini research synthesis timed out` (60s): Tavily search succeeded, the LLM
throw discarded the outcome, counters, and persistence. Fixed: LLM failures now
fall back to the heuristic outcome in `TrendResearchService` (verification rejects
it with reasons; spend stays counted), the research node counts provider calls
before the upsert, and the Gemini timeout is 90s.

**Stuck SCHEDULED job `ec5372ce`:** died mid-graph on a process restart (checkpoint
pending after normalization; same PID-liveness pattern). Recovered via the normal
path — `AiMemeCoordinator.tickScheduled()` → `claimNext` reclaimed the expired
lock → runner resumed/fresh-invoked on the same thread. Completed 20:59:10Z:
`researched=4, rejected=4, searchCalls=12, llmCalls=4`. Its 5th candidate
("Gru's Plan") failed on a Gemini timeout in that (pre-fix) process and has no row.

**Persisted evidence (outcome B):** 4 `TrendResearch` rows, all `REJECTED` with
reasons — Boardroom (gemini, conf 0.95, 4 facts, 3 sources) → `STALE_EVIDENCE`;
Left Exit / Running Away Balloon / Waiting Skeleton (heuristic fallback after
LLM failure, 9–10 evidence URLs each) → `UNVERIFIED_FACTS, INSUFFICIENT_SOURCES,
NO_DATED_EVIDENCE`. Rows are keyed `candidateId @unique`; re-runs upsert, never
duplicate (test-proven).

**Gemini quota blocker:** free tier is 20 generate requests/day/project/model;
exhausted during verification (429, retry ~11h from 2026-12-17T20:58Z). A
`QUALIFIED` row should be re-attempted after the quota resets (~2026-12-18T08:00Z)
with the fixed code. Note the still-running local dev-server processes predate the
fallback fix and throw 429s as research errors until restarted.

**Concurrency fix:** two processes ran jobs concurrently on 2026-12-17 (observed
live: research upserts overwriting each other's `jobId`). `claimNext` now refuses
to claim while any other instance holds a live RUNNING lock (Prisma + fake), the
coordinator heartbeats the lock every 2 min during long runs, and the runner
resumes mid-graph checkpoints (`invoke(null)`) with fresh-invoke fallback.

**Duplicate manual job `62f9af37`** (the trigger whose claim actually recovered
`ec5372ce`): terminated with its runner, then cancelled in DB
(`FAILED` + reason) before lock expiry to prevent duplicate spend/overwrite.

**Other fixes this phase:** trends `POST /admin/trends/discover` is now async
(202 + in-flight collapse; web client updated), trends scheduler stop handle wired
into graceful shutdown, `AI_MEME_*`/`TAVILY_API_KEY`/`GEMINI_API_KEY`/`ADMIN_EMAILS`
added to `.env.example` and `render.yaml`. Tests: 92 passed / 1 skipped; typecheck
clean (api + web). New tests cover LLM timeout/invalid-output fallback, Tavily
failure, DB persistence failure, duplicate-execution safety, expired-lock
recovery, lock heartbeat, and the async discover trigger.

---

## Phase 3 addendum — Ideation (2026-12-18)

Graph is now `… → scoring → ideation → END`. The ideation node processes only
`QUALIFIED` TrendResearch rows (rejected/unverified rows never reach the LLM),
one structured-output call per qualified trend (≤5/run by queue bound), then
deterministic quality/dedupe evaluation. No images, uploads, posts, or
auto-publishing (Phase 4+ boundaries respected).

**Files changed:** `prisma/schema.prisma` + migration
`20261218000003_meme_ideation` (applied via `migrate deploy`; new `meme_ideas`
table — `@@unique([researchId, dedupeKey])`, indexes on trend/research/status/job
— plus additive `ideas_generated/accepted/rejected`, `input_tokens`,
`output_tokens` job columns); `src/types/domain.ts` (MemeIdea types + job fields);
`providers/llm/llm.interface.ts` + `gemini.provider.ts` (`generateIdeas`, Zod
batch ≤5, injection-framed prompt with existing-concept avoidance, raw-usage
token capture); new `services/ideation.service.ts` (normalize/tokenize/Jaccard,
dedupeKey=sha256, weighted quality: relevance .30/originality .25/humor .20/
clarity .15/cultural .10, hard gates: duplicate, blocked term, missing
setup/punchline, unsupported language, caption >280; threshold
`AI_MEME_IDEA_QUALITY_THRESHOLD=0.55`); new `graph/nodes/ideation.node.ts`
(per-idea persistence error capture, attempted-call counting on
timeout/quota/invalid output); `graph/meme-state.ts` + `meme-graph.ts` (node +
counters `ideas*`, `ideationCalls`, token sums); `ai-meme.service.ts` (shared
LLM instance, runner counter mapping `llmCalls = research + ideationCalls`);
`ai-meme.repository.ts` (`PrismaMemeIdeaRepository` upsert-by-dedupe-key);
`ai-meme.controller/routes/schema` (`GET /admin/ai-memes/ideas`,
`GET /admin/ai-memes/ideas/:id` with trend + research provenance, existing
admin guard); `src/app.ts` wiring; `src/config/env.ts` + `.env.example`
(threshold var); `services/research.service.ts` (extract failure no longer
discards the candidate — see live evidence). Tests: `tests/ai-ideation.test.ts`
(new, 11) + fakes (`FakeMemeIdeaRepository`, mock `generateIdeas`) + updated
graph deps in `ai-meme/ai-research` tests.

**Tests:** 104 passed / 1 skipped (PG-checkpoint gated), typecheck clean api+web.
Covered: qualified→ideas persisted with provider/model/scores; rejected→zero
ideation calls; invalid structured output; timeout/quota (counters preserved);
quality rejection (missing punchline, blocked term) with persisted reasons;
partial persistence failure; duplicate prevention (unit + rerun upsert);
checkpoint resume before ideation; counter reconciliation vs persisted rows;
admin API auth + detail provenance; extract-timeout resilience.

**Live execution (2026-12-17T21:11Z, job `d0d4ad13`):** targeted real run
(messi + big boss Google candidates) through coordinator + PostgresSaver +
real Tavily/Gemini/DB. Result: `researched=1, rejected=1, qualified=0,
ideasGenerated=0, searchCalls=3, llmCalls=1`. Gemini free-tier quota (20/day)
was exhausted (429 on every model; retry ≈2026-12-18T08:00Z), so messi's
research fell back to heuristic and was correctly REJECTED
(`UNVERIFIED_FACTS/INSUFFICIENT_SOURCES/NO_DATED_EVIDENCE/LOW_CONFIDENCE`);
ideation correctly generated nothing from zero QUALIFIED rows. The run also
exposed a real bug — a Tavily extract timeout discarded the big-boss candidate
and its search spend; fixed in `research.service.ts` (extract failure now
degrades to snippets; test-proven). **Live idea generation is therefore not yet
proven** — the generation path is integration-test-proven with structured
mock output; re-run after quota reset to produce the first live `MemeIdea`
rows (expected ≤1 research + 1 ideation call per qualified trend at
`gemini-flash-latest` free-tier rates; tokens are captured when the provider
returns usage metadata, ideation calls only).

**Remaining limitations:** quality rubric is heuristic v1 (calibrated weights,
no semantic similarity beyond token Jaccard — no embedding dependency added);
research-synthesis token usage is not captured (ideation only); selection,
image generation, rights, approval, and publishing remain Phase 4–6. Three
stale local API server processes were stopped to release the Prisma engine DLL
during `prisma generate` — restart a single API instance.

---

## Phase 3 live-validation addendum — provider verification (2026-12-18)

**§1 Provider mismatch — confirmed and fixed.** Before this pass, ideation used
`GeminiResearchProvider` (`gemini-flash-latest`); Groq was **not integrated**
(no code, no env vars, no key anywhere in either repo). Research synthesis also
used Gemini. Invalid structured output (Zod) and 429/timeout already degraded
safely (attempt counted, zero ideas, run continues).

Implemented now: `GroqIdeationProvider` (`providers/llm/groq.provider.ts`,
OpenAI-compatible `api.groq.com` chat completions, default model
`openai/gpt-oss-120b`, `AI_GROQ_MODEL` override) as the **primary** ideation
provider via `resolveIdeationProvider()` in `ai-meme.service.ts`:
`AI_IDEATION_PROVIDER=auto` (default) → Groq when `GROQ_API_KEY` is set, else
Gemini; `=groq` forces Groq (null + warn if unkeyed); `=gemini` forces Gemini.
Structured output: strict `json_schema` response_format first, one fallback to
`json_object` if Groq rejects schema mode (400), then the **same Zod schema**
(`memeIdeationSchema`) validates either way — invalid JSON/Zod failures throw
and are counted as failed attempts; HTTP 429 throws (one bounded
retry-after retry added in §1b). The ideation prompt is now shared (`ideationPrompt()` in
`llm.interface.ts`) so Gemini/Groq frame identically. Research synthesis
initially remained Gemini (extended to Groq in §1b below). Env added:
`GROQ_API_KEY`, `AI_IDEATION_PROVIDER`, `AI_GROQ_MODEL`
(`.env.example` + `render.yaml`).

**§1b Groq research provider (added same pass):** at the owner's direction,
`GroqProvider` now implements the full `LlmProvider` (research synthesis via
the shared `researchPrompt()`, Zod `researchSynthesisSchema`, temperature 0.2;
ideation via `ideationPrompt()`, temperature 0.7). Selection:
`resolveResearchProvider()` (`AI_LLM_PROVIDER`) and
`resolveIdeationProvider()` (`AI_IDEATION_PROVIDER`), both default `auto` =
Groq when `GROQ_API_KEY` set else Gemini; explicit `groq` with no key disables
with a warning rather than silently falling back. One bounded retry honours
Groq's own 429 retry-after (≤35s) — needed because free-tier
`openai/gpt-oss-120b` allows only 8000 TPM and research prompts request
5–7k tokens. A live-found bug (error body read twice → `Body is unusable`
masking real HTTP errors) was fixed and regression-tested.

**§2 Live validation — PASSED (2026-12-17T21:28Z, job `bb42af9e-0699-4ed1-9e25-1c065a3a29f0`, same-thread rerun).**
Providers resolved `groq/openai/gpt-oss-120b` for both research and ideation.
Run 2 outcomes: **Dubai Capitals vs MI Emirates QUALIFIED** (Groq synthesis:
conf 0.80, memePotential 0.45, opportunityScore 66.3, 6 verified facts, 6 cited
sources incl. sportskeeda/insidesport/Times of India) → **1 real Groq ideation
call → 3 MemeIdea rows persisted, 3 ACCEPTED / 0 REJECTED** (tokens 917 in /
902 out). Counters reconcile exactly with persisted rows. The other two
candidates were correctly rejected by deterministic verification (not forced):
messi — `FABRICATED_REFERENCES + STALE_EVIDENCE` (Groq cited URLs outside the
evidence set; flagged and dropped by the service, then stale-only dates);
big boss — `STALE_EVIDENCE` (Groq conf 0.78, 6 facts/6 sources, all >14d old).
Persisted ideas (all `provider=groq`, `model=openai/gpt-oss-120b`,
`sourceTrendId=9ae5bcc5…`, `researchId=7cd4fd35…`, `jobId=bb42af9e…`):
`d7c787e7` "Leaderboard Rollercoaster" (overall 0.79), `339c8b64` "Emirates vs
Capitals: The Bollywood Plot" (0.76), `50b4dbc3` "Techie's Standings
Algorithm" (0.77); each with sha256 `dedupeKey`, per-dimension qualityScores,
empty rejectionReasons. Run 1 of the same job had 0 qualified (Dubai hit a TPM
429 even after retry → heuristic → rejected); run 2 qualified it. Note the
state `rejected` channel is a sum reducer, so a fresh same-thread rerun
accumulates (run2 state `rejected=5` = 3 retained + 2 new) while the job row
keeps run-1 counters — production resume uses `invoke(null)` and does not
double-count.

**§3 Idempotency — PASSED live.** A third same-thread invocation (run 3) left
all 3 ideas byte-unchanged (same ids/titles/scores/`updatedAt`, unique keys
3/3, no duplicates, no incorrect overwrites). Caveat made visible by run 3:
Dubai's research call hit TPM 429 again (Used 1305 + Requested 7125 > 8000
TPM), fell back to heuristic, and verification flipped its research row to
`REJECTED` — the accepted ideas remain persisted and linked, but their research
record no longer shows QUALIFIED. Research rows are mutable upserts per
candidate (Phase 2 design); treat idea provenance accordingly.

**§4 Quality inspection (manual, first real batch).** (1) "Leaderboard
Rollercoaster" — relevant (verified standings-flip context), mildly amusing,
but caption/setup/punchline are English while `language=hinglish` (mislabel;
scoring doesn't verify the label). (2) "Bollywood Plot" — Hinglish punchline
works ("har episode mein hero badalta hai") but the caption grammar is awkward
("Koi bhi hero ko koi bhi villain se pyaar nahi hota"); relevance 0.46 (lowest
of the batch) yet accepted. (3) "Techie's Standings Algorithm" — tech-satire
angle is distinct, but the punchline ("AI bhi confused!") is generic.
**Deterministic-scoring findings:** humor/clarity/cultural subscores saturated
at 1.0 for all three (structural heuristics barely discriminate); acceptance was
driven by relevance+originality+LLM confidence. Likely false positives:
ideas 2–3 (weak/generic jokes passing on structure). No false negatives
observed (0 rejected in batch — itself a sign the 0.55 threshold is lenient
for fluent LLM output). Thresholds unchanged per instructions; recommended
Phase 4+ tuning: penalize humor saturation, verify language label vs script,
treat relevance <0.5 as review-required.

**Remaining blockers/risks:** Groq free-tier TPM (8000/min) makes multi-candidate
research flaky (heuristic fallback + REJECTED flips); mitigate later by trimming
research evidence for Groq or pacing calls. Gemini quota still exhausted
(resets ~2026-12-18T08:00Z) but no longer on the critical path when Groq is
keyed. **Tests:** 119 passed / 1 skipped; typecheck clean (api + web). Phase 4
untouched.

---

## Phase 3.1 addendum — ideation quality improvements (2026-12-18)

Deterministic-only changes in `services/ideation.service.ts` +
`graph/nodes/ideation.node.ts` (Groq primary/Gemini fallback unchanged; no new
LLM calls except the bounded regeneration below; no threshold changes — the
0.55 acceptance threshold and job counters/idempotency semantics are preserved;
no migration: new score fields live in the existing `qualityScores` Json).

**Language consistency.** Caption+punchline tokens are classified against
disjoint Roman-Hindi/English lexicons (loans like scene/trailer/group count as
English insertions) plus Devanagari script detection; the model label is never
trusted. `en` fails on Devanagari or >20% Hindi; `hi` needs Devanagari or
Hindi-majority; `hinglish` needs Hindi-side ≥2, English ≥1, Hindi share ≤92%
(genuine mixing). Failures hard-reject as `LANGUAGE_MISMATCH` with a persisted
`languageConsistency` subscore. The node then regenerates **exactly once per
trend** (mismatched drafts fed back as avoid-list; same evaluation/persistence;
attempt counted) — never more.

**Humour v2.** Specificity is now punchline∩verified-context only (a coherent
but off-topic joke no longer scores as specific via its own setup), plus
setup-linkage/contrast markers (token-boundary matched — benchmark caught a
substring bug: 'par' inside 'paranthe'), cliché-phrase/≤2-content-token
genericity, cadence, and punchline-repetition penalty vs batch/pool; capped at
0.9 (old rubric saturated at 1.0 for nearly everything). Hard gates added:
`GENERIC_PUNCHLINE` (cliché phrase, or ≤2 content tokens with zero specificity),
`CONTEXT_FREE_PUNCHLINE` (zero specificity + zero linkage), `OFF_TOPIC`
(punchline and setup both disjoint from verified context),
`REPETITIVE_PUNCHLINE` (≥0.8 Jaccard vs an accepted punchline). Cross-script
fairness: Devanagari-majority punchlines get neutral 0.5 specificity instead of
a false zero against English context.

**Clarity/cultural.** Within-field repeated content words (consecutive
reduplication exempt), filler overuse (`bhi` ≥3), mixed-script, and
context-free penalties; cultural suitability now derives from measured language
consistency. Non-rejecting review `flags` persisted in `qualityScores`
(`BORDERLINE_OVERALL`, `LOW_RELEVANCE` (<0.45), `REPEATED_WORDS`,
`OVERUSED_FILLER`, `MIXED_SCRIPT`, `CONTEXT_FREE_PUNCHLINE`,
`GENERIC_PUNCHLINE`, `REPETITIVE_PUNCHLINE`) for the Phase 5 admin queue.

**Benchmark (26 fixed cases, `tests/benchmark-cases.ts` +
`tests/ideation-benchmark.test.ts` + runnable `scripts/ideation-benchmark.ts`;
legacy column is a frozen replica of the pre-3.1 formulas sharing only the
tokenizer).** Results: legacy accepted 23/26, new accepted 13/26;
**10 false positives fixed** (legacy ACCEPT → new REJECT: all 6 language-label
traps, generic punchline, context-free punchline, repetitive punchline,
unrelated joke; plus duplicate-caption now also repetitive-flagged);
**0 false negatives introduced** (all 9 genuinely-good cases still ACCEPT,
including Devanagari and contrast-twist zero-overlap cases); 4 flagged-accept
cases carry review flags as designed. All 26 hand-labelled expectations match.

**Before/after on the 3 real persisted ideas** (offline re-score only — DB rows
untouched, still `ACCEPTED` with stored scores): `d7c787e7` Leaderboard
Rollercoaster 0.79 ACCEPTED → **REJECTED `LANGUAGE_MISMATCH`** (English-only
text labelled hinglish; langConsistency 0.20); `339c8b64` Bollywood Plot 0.76 →
**REJECTED `CONTEXT_FREE_PUNCHLINE`** (humor 1.0→0.45; flags REPEATED_WORDS —
"koi bhi … koi bhi" — + LOW_RELEVANCE); `50b4dbc3` Techie's Algorithm 0.77 →
**REJECTED `GENERIC_PUNCHLINE`** ("AI bhi confused!" cliché; humor 0.56).
Known residual false-negative risk: semantically-linked punchlines with zero
lexical overlap and no contrast marker will hard-reject as context-free —
accepted v1 trade-off, visible via persisted reasons for Phase 5 review.

**Tests:** 128 passed / 1 skipped; typecheck clean. New coverage: benchmark
suite (6), language-mismatch unit, regeneration success + exactly-once bound.
Phase 4 untouched.

---

## Phase 4 addendum — Meme image generation (2026-12-18)

Graph is now `… → ideation → generation → END`. The generation node loads
only `ACCEPTED` MemeIdeas (`findAcceptedByCandidateId`); rejected ideas can
never reach rendering. No publishing, feed integration, analytics, or AI
image providers (Method B deliberately not integrated — A + C need none).

**Audit findings reused:** Cloudinary upload/delete contract
(`services/cloudinary.service.ts`, folder parameter added), Sharp pipeline
(`utils/image.ts` magic-byte sniff + re-encode), the `Template` table with
`source/sourceUrl/attribution/candidateId` provenance from admin promotion,
`ADMIN_EMAILS` admin guard, the loose-uuid/no-FK schema convention, and the
`AI_MEME_MAX_MEMES_PER_CYCLE` budget (now consumed).

**Files changed:**
- `prisma/schema.prisma` + migration `20261218000004_generated_memes`
  (applied via `migrate deploy`; `ideaId @unique` is the idempotency anchor).
- `services/generation.service.ts` (new): asset planning (category match →
  trendScore), rights gate, Method A render (72%-black caption/punchline
  bands composited with Sharp over the template), Method C render (original
  1200×1200 typography, 5 palettes chosen by idea hash), deterministic
  validation, and `fitText` wrapping with descending font-size fit.
- `graph/nodes/generation.node.ts` (new): per-idea orchestration —
  skip-if-PENDING_REVIEW/APPROVED, duplicate-hash block, Cloudinary upload to
  `memelab/ai-memes`, upsert persistence, compensating delete when persistence
  fails after upload, old-asset cleanup after a successful retry.
- `graph/meme-graph.ts` / `meme-state.ts`: `generation` node + `generated` /
  `imageCalls` channels; `ai-meme.service.ts` maps both onto the job counters.
- `ai-meme.repository.ts` (`PrismaGeneratedMemeRepository`), `types/domain.ts`
  (`GeneratedMemeRecord`/`UpsertGeneratedMemeData`/`GeneratedMemeRepository`),
  `app.ts` wiring.
- Admin API (`ai-meme.controller/routes/schema`): `GET /admin/ai-memes/generated`,
  `GET /generated/:id` (meme + idea + trend + research), `POST /generated/:id/approve|reject`
  (reviewer + reason + timestamp persisted; re-approve/re-reject idempotent;
  approving REJECTED or FAILED → 409). Nothing is published on approval.
- Web: `app/admin/ai-memes/page.tsx` + `hooks/use-generated-memes.ts` +
  `aiMemesApi` endpoints + sidebar link (admins only). Shows image, method,
  quality line, rights/attribution, failure reasons, expandable source idea,
  approve/reject with optional note.
- Fonts: bundled Noto Sans + Noto Sans Devanagari (SIL OFL, `assets/fonts/`)
  registered with fontconfig at first render (`FONTCONFIG_FILE` → tmpdir
  `fonts.conf`); librsvg does not reliably honour `@font-face` data URIs
  (verified). System-font fallback remains if registration fails.

**Rights gate (Method A):** a template is usable only when active, has an
image, and carries provenance (`source`/`sourceUrl`/`attribution` from admin
promotion ⇒ basis `promoted:<source>`) or is operator-hosted
(`imagePublicId` set ⇒ `operator-seeded-template`). Everything else — e.g.
the seeded `Test Drake` row with no provenance — is skipped and recorded in
the render attempts. **Honest limitation:** the schema has no licence field;
"cleared" means *explicitly admin-approved with recorded provenance*, not a
legal licence opinion. Attribution is persisted on every GeneratedMeme.
Method C is original artwork (`rightsStatus=ORIGINAL`).

**Quality validation (deterministic, pre-upload):** decode integrity via
`validateAndProcessImage` (`CORRUPT_IMAGE`), exact expected dimensions
(`WRONG_DIMENSIONS`), blank detection via channel stdev (`BLANK_IMAGE`),
text-fit from the layout search (`TEXT_CLIPPED`), caption fidelity vs the
source idea (`CAPTION_MISMATCH`), WCAG contrast ≥ 4.5 (`LOW_CONTRAST` —
Method A uses worst-case white-on-72%-black-over-white ≈ 9.3:1), duplicate
sha256 asset hash vs other ideas' uploaded assets (`DUPLICATE_ASSET`).
Funny-or-not is explicitly not judged.

**Tests:** 158 passed / 1 skipped (PG-checkpoint gated; separately run with
`AI_MEME_PG_URL` against the real DB: passed), typecheck clean (api + web),
web lint + production build clean (`/admin/ai-memes` route present). New
`tests/ai-generation.test.ts` (30): Hinglish/Hindi/English typography
renders, all 5 palettes' contrast, fit/clipping/hard-split, corrupt/blank/
wrong-dims/caption-mismatch validation, rights gate (4 cases), Method A
success + uncleared/corrupt/HTTP-500 fallbacks, node idempotent rerun,
rejected-idea exclusion, upload-failure FAILED row, persistence-failure
compensating delete, FAILED→PENDING retry into the same row, duplicate-asset
block, per-cycle cap, admin API (auth, detail provenance, approve/reject
audit, 409s, idempotent re-approval), and full-graph checkpoint
interrupt-before-generation → resume → exactly-once generation.

**Live execution (2026-12-17T21:50Z, production node + real repos +
Cloudinary + DB):** run against the 3 persisted ACCEPTED ideas of candidate
`9ae5bcc5` (Dubai Capitals vs MI Emirates). Run 1 (real templates, cap 2)
`generated=2`; run 2 (typography) `generated=1`; run 3 (idempotent rerun)
`generated=0, imageCalls=0`. Persisted evidence (all `PENDING_REVIEW`,
`generationProvider=sharp`):

| idea | method | template/rights | size | contrast | Cloudinary publicId |
|---|---|---|---|---|---|
| `d7c787e7` Leaderboard Rollercoaster | A_TEMPLATE | Drake Hotline Bling, `promoted:IMGFLIP`, attribution stored | 1200×1200 jpeg | 9.29 | `memelab/ai-memes/lg0xprxofspy96ujbnfr` |
| `339c8b64` Bollywood Plot | A_TEMPLATE | same template | 1200×1200 jpeg | 9.29 | `memelab/ai-memes/wteyhnzqivdqgwxwvt2h` |
| `50b4dbc3` Techie's Algorithm | C_TYPOGRAPHY | `ORIGINAL` | 1200×1200 png | 8.18 | `memelab/ai-memes/jrkmvkfatwepgzvsfwty` |

Images were downloaded back from Cloudinary and visually inspected: captions
and punchlines legible, no clipping, Hinglish correct. Hindi (Devanagari)
proof: synthetic Hindi idea rendered + validated (`contrastRatio 9.52`,
captionMatch true) and uploaded to
`memelab/phase4-smoke/xotmmie46vzqb1cndprl` (deletable smoke asset);
glyphs/shaping verified visually. One live bug found and worked around in
the proof script only (non-UUID `jobId` — production always passes the real
job UUID); during that failed run the compensating Cloudinary deletes fired
correctly, leaving no orphaned assets or rows.

**Known limitations / remaining work:**
- Template selection is category + trendScore only (no semantic fit); the
  two live Method A memes both landed on Drake, whose Imgflip asset has a
  blank right half — bands still read correctly, but template art quality is
  an admin-review responsibility until selection improves.
- Typography layout v1 leaves the lower third of the 1200×1200 canvas empty
  for short captions; acceptable, not yet balanced.
- `maxMemesPerCycle` counts successes; failed ideas don't consume the cap
  (bounded anyway by queue ≤5 candidates × accepted ideas).
- Char-width estimation for wrapping is heuristic (1.12 safety factor);
  extreme scripts beyond Devanagari/Latin are not specially handled.
- Font registration relies on fontconfig being honoured by the host's
  librsvg build (verified locally on Windows; Linux/Render uses the same
  mechanism — verify on first deploy).
- No `postId` on GeneratedMeme yet — that is Phase 5 publishing, with the
  approval gate already in place. Phase 5 not started.

---

## Phase 5 addendum — Human review & controlled publishing (2026-12-18)

Phase 4 was checkpoint-committed first (api `54c7e29`, web `e95ab54`);
generation logic untouched except the node now also skips
PUBLISHING/PUBLISHED rows so a live post is never regenerated over.

**Lifecycle:** `PENDING_REVIEW → APPROVED → PUBLISHING → PUBLISHED`, or
`→ REJECTED` (from PENDING/APPROVED/FAILED). Approval never publishes; only
the explicit `POST /admin/ai-memes/generated/:id/publish` action does.
Re-approve/re-reject/re-publish are idempotent no-ops returning current
state; approving REJECTED/FAILED or rejecting PUBLISHED/PUBLISHING → 409.

**Schema:** migration `20261218000005_meme_publishing` (applied) adds
`generated_memes.post_id @unique` (publish idempotency anchor),
`published_by`, `published_at`, and append-only `generated_meme_events`
(actor, action, reason, postId, timestamp). Every approve/reject/note/
publish/publish-failure writes an event; `POST /generated/:id/notes` adds
internal reviewer notes without changing status. The detail endpoint now
returns `events` alongside idea/trend/research.

**Publishing (`services/publishing.service.ts`, canonical PostsService
sequence reused — no parallel post system):** guards in order —
status must be APPROVED (else 409; PUBLISHED returns the existing post);
rights re-validation (Method A needs `TEMPLATE_CLEARED` + basis +
templateId + provenance, Method C needs `ORIGINAL`, image present —
else 422 `MISSING_RIGHTS_METADATA` + `PUBLISH_FAILED` event); source idea
must still be `ACCEPTED` (else 409). Then an atomic claim
(`updateMany` APPROVED→PUBLISHING where postId null) serializes concurrent
publishers; the winner fetches the generated bytes and calls
`PostsService.createPost` as the find-or-created bot user `@bakaiti`
(random unusable password hash — cannot log in), so Sharp validation,
Cloudinary upload, moderation/schema limits, and compensating asset
deletion all come from the existing path. Content = idea caption +
`Template credit: <attribution>` for Method A. Linking is a conditional
PUBLISHING→PUBLISHED update; on any failure the just-created post is
deleted via `PostsService.deletePost` (cleaning its uploaded asset), the
claim rolls back to APPROVED, a `PUBLISH_FAILED` event is recorded, and a
retry is safe. The generated meme's own Cloudinary asset remains as the
provenance copy; the post carries its own asset in `memelab/posts/*`.

**Web (`/admin/ai-memes`, Phase 4 page extended):** status filter gains
Published; APPROVED cards get a Publish button with an inline confirmation
step naming the bot author and template credit; PUBLISHED cards link to
`/posts/:postId` with publish timestamp; the expandable detail now shows
source trend, verified-research summary/status, full review-history event
list, and a reviewer-note composer.

**Tests:** 173 passed / 1 skipped (PG-checkpoint gated), typecheck clean
(api + web), web lint + production build clean. New
`tests/ai-publishing.test.ts` (15): happy-path lifecycle incl. feed
visibility and bot authorship; approval-does-not-publish; publish refused
for PENDING/REJECTED/FAILED; duplicate publish idempotent; concurrent
publish → exactly one post; link-failure compensation (post deleted, claim
released, retry succeeds); missing-rights 422; rejected-source-idea 409;
corrupt-bytes rollback + retry; reject lifecycle incl. PUBLISHED 409;
notes + audit ordering; single bot identity across publishes;
unauthenticated/non-admin 401/403; 404s; generation-node PUBLISHED skip.

**Live execution (2026-12-17T21:56Z, real Prisma repos + PostsService +
Cloudinary):** on the Phase 4 Method C meme `2b698692` (idea `50b4dbc3`):
publish while PENDING_REVIEW → blocked (`Only APPROVED memes can be
published`); reviewer NOTE + APPROVED recorded by admin `ashish`
(`89166a56…`) with posts count still 0; explicit publish → Post
`356baf0a-baa6-4072-8f86-d33a37de5dbc` by `@bakaiti` (`37f630af…`),
content `Code likho, standings predict karo`, image
`memelab/posts/zjlhhtuqvg7hzuyangr8` (canonical upload in the posts
folder); duplicate publish returned the same post (`alreadyPublished`);
meme row shows `PUBLISHED`, postId set, `publishedBy=89166a56…`,
`publishedAt=2026-12-17T21:56:32.913Z`; events
`NOTE → APPROVED → PUBLISHED` all attributed. The two Method A memes
remain `PENDING_REVIEW` untouched as live examples of the gate.

**Known limitations / remaining work:**
- Approval records provenance-based permission only — never proof of
  copyright ownership (schema still has no licence field; admin judgement
  remains the rights control, Phase 4 limitation carried forward).
- Publishing re-uploads the image through PostsService, so two Cloudinary
  assets exist per published meme (provenance copy + post copy). Acceptable
  for v1; dedupe is a storage optimisation, not Phase 6 scope.
- A crash between post creation and linking leaves an orphan post with the
  meme stuck in PUBLISHING; recovery is manual (delete post / reset status)
  — no reconciler exists. Window is one conditional update.
- Bot user is a constant identity (`bakaiti` / `bot@bakaiti.local`), not
  env-configurable; rename requires a DB update.
- No scheduled/auto publishing, cross-posting, or analytics (Phase 6+).
  Phase 6 not started.

---

## Phase 6 addendum — Performance tracking & feedback loop (2026-12-18)

Phase 5 checkpoint-committed first (api `ffbab2f`, web `0fc6d33`). Human
approval/publishing unchanged; no auto-publishing, no external scraping,
no new workers (collection is admin-triggered).

**Metric audit (reuse, nothing invented):** `Post` has no view/share
fields and no view/share endpoints exist anywhere in `src/` (grep-verified).
Supported metrics are exactly **likes** (`Like` rows) and **comments**
(`Comment` rows) — the same counts the feed/trending surfaces already
compute. Views/shares are therefore recorded as `null` (unavailable),
never 0, and surfaced in the dashboard as `metricsAvailable.views/shares
= false`. "Engagement" everywhere below means likes + comments only.

**Schema:** migration `20261218000006_meme_performance` (applied) adds
`meme_performance_snapshots`: generatedMeme/idea/post/research/trend ids,
denormalized dimensions at capture time (`category` from research,
`format`/`language`/`humorStyle` from the idea — preserved even if a
source row later changes), `likes`, `comments`, nullable `views`/`shares`,
`windowStart` (hour floor) + `capturedAt`, `@@unique([postId,
windowStart])` so same-hour re-collection upserts instead of duplicating.
Original ideas and their Phase 3 quality scores are never rewritten.

**Collection (`services/performance.service.ts`):** `POST
/admin/ai-memes/performance/collect` snapshots every PUBLISHED meme
(limit 200/run) using `LikeRepository.countByPost` and a new
`CommentRepository.countByPost` (Prisma + fake). Snapshot persistence
failures abort the collection (500, earlier posts in the batch already
stored — each upsert independent, no partial-row corruption).

**Aggregation:** `GET /admin/ai-memes/performance` returns latest-snapshot-
per-post aggregates by format/language/humorStyle/category (count,
avg likes/comments/engagement, median engagement) plus `latestByPost`.
Groups with < 3 posts are flagged `lowSample`. `GET
/generated/:id/performance` returns one meme's snapshot history (empty
array until first collection — distinct from missing meme → 404).

**Feedback loop (bounded, anti-overfitting):** when a dimension value has
≥3 published memes, `buildPerformanceGuidance` emits a short prompt block
(top/bottom values with n and averages, framed "correlation only, NOT
causation; small samples… never force a format"). The ideation node
resolves it once per run (failure degrades to no guidance) and passes it
through `IdeationInput.performanceGuidance` into the shared
Groq/Gemini prompt. Acceptance scoring is deliberately **not** adjusted:
with tiny samples that would overfit and churn the Phase 3.1 benchmark;
"ranking" influence is therefore prompt-time preference + dashboard
ordering only, to be revisited when sample sizes grow.

**Web:** `/admin/ai-memes/performance` dashboard (totals, dimension
tables with low-sample badges, latest-per-post with post links,
"Collect snapshots now" button, unavailable-metrics labelling) linked
from the review queue; hooks/types/endpoints follow existing patterns.

**Tests:** 183 passed / 1 skipped (PG-checkpoint gated), typecheck clean
(api + web), web lint + production build clean (route present). New
`tests/ai-performance.test.ts` (10) drives real posts/likes/comments
through the public API against the fakes: exact counts + denormalized
dimensions with views/shares null; same-hour upsert vs next-hour new row;
latest-per-post after further engagement; exact average/median math
(e.g. engagements 6/4/0 → avg 3.33, median 4) and low-sample flags;
DB-failure collect → 500 with nothing stored; admin auth 401/403 + 404;
guidance threshold/framing unit checks; prompt inclusion only when
guidance present; ideation-node forwarding + failure degradation.

**Live execution (2026-12-17T22:02Z):** collection against the one real
published AI post (`356baf0a`, Phase 5) twice in the same hour →
`collected=1` both times, exactly one snapshot row
(`windowStart 21:30Z`, likes=0, comments=0 — the post genuinely has no
engagement yet — views/shares=null, format=`tweet thread`,
language=`hinglish`, humorStyle=`tech satire`, category=`Global`).
Dashboard: `publishedMemes=1, snapshots=1`, all dimension groups flagged
`lowSample`, and `getGuidance()` correctly returned **null** (n=1 < 3)
so ideation prompts are unchanged until real data accumulates.

**Known limitations / remaining work:**
- Real sample size is 1 published meme with 0 engagement — every
  aggregate is low-sample by design; the loop activates automatically as
  published count grows, but no performance conclusion can be drawn yet.
- Collection is manual/admin-triggered (no scheduler change per scope);
  hourly windows only become multiple snapshots if an admin collects in
  different hours.
- Views/shares stay unavailable until BAKAITI instruments them in the
  Post model/API (separate feature, not invented here).
- Engagement counts all post likes/comments (like any reader), not
  AI-attributed subsets — correct per platform data, but conflates
  bot-post quality with audience growth over time.
- Phase 7 (autonomous publishing) prerequisites from Phase 5 remain:
  stuck-PUBLISHING reconciler, measured false-approve data. Not started.

---

## Phase 7 addendum — Production-readiness audit (2026-12-18)

Read-only audit of code + live DB (previous findings re-verified, not
assumed), with only essential safeguards implemented. Phase 6 was
checkpoint-committed first (api `b6ce780`, web `8d34c11`). No auto-publish
enabled, approval rules unchanged, no new infrastructure.

### Readiness scores by subsystem (10 = production-solid)

| Subsystem | Score | Basis |
|---|---|---|
| Trend discovery | 7 | Bounded/timeout fetches, dedupe+expiry; Reddit token fetch still lacks a timeout (low) |
| Research / verification / scoring | 8 | Budgeted Tavily, citation allowlist, deterministic gates; research rows are mutable upserts (see findings) |
| Ideation quality | 8 | Phase 3.1 language/humour/dedupe gates + 26-case benchmark |
| Image generation + asset validation | 8 | Rights gate, deterministic validation, idempotent upsert; template pick is category+score only |
| Admin review + publishing | 9 | Claim-based publish, audit events, compensation; stale-claim reclaim added this phase |
| Performance + feedback loop | 6 | Correct but manual collection and n=1 real sample |
| Scheduling / recovery | 8 | DB claim lock + heartbeat + checkpoint resume proven live (stuck RUNNING job below) |
| Security / rights | 7 | Admin guard, CSRF origin check, bot lockout sound; no server-side UGC moderation; pending assets public by URL |
| Cost / quota controls | 6 | Per-run budgets solid; daily cap added (opt-in), `estCostUsd` still unwritten |
| Observability | 7 | Structured logs + job counters + now research tokens and persisted node errors |
| Data integrity | 8 | All uniqueness/idempotency anchors verified live; loose-uuid convention means app-level FK checks |

**No Critical findings remain open.** High findings were fixed this phase
(see Fixes); the rest are documented with owners/recommendations below.

### End-to-end pipeline verification

Discovery (trends scheduler + AI graph node, same `runDiscovery`) →
research (Tavily ≤3 calls/trend, budget 15/run, extract degrades to
snippets) → verification (deterministic: fabricated refs, ≥2 facts,
≥2 domains, ≤14d, confidence) → scoring (≥50 opportunity) → ideation
(Groq primary/Gemini fallback, one call/trend + one bounded language
regen) → quality validation (deterministic v2 rubric) → generation
(Method A cleared templates → Method C fallback) → asset validation
(decode/dims/blank/clip/caption/contrast/duplicate) → admin review
(PENDING_REVIEW queue) → publishing (explicit, claim-based) →
performance collection (hourly snapshots, admin-triggered) → feedback
loop (≥3-sample prompt guidance). Every link is wired in code and
exercised by tests; live DB rows exist at every stage. Inconsistent
states found: (a) research rows for the 3 live ideas flipped back to
REJECTED by a later same-thread rerun (mutable upsert per candidate —
ideas remain ACCEPTED and linked, provenance caveat); (b) one RUNNING
job (`008de7ce`, SCHEDULED) with expired lock from a stopped dev server —
recoverable by design via claimNext reclaim + checkpoint resume.

### Scheduling & recovery — exact effective configuration (local `.env` + code defaults)

| Knob | Effective value | Source |
|---|---|---|
| Trend discovery enabled / interval / initial delay / fetch timeout | true / **4h** (14400000ms) / 15s / 15s | `.env` + defaults |
| AI engine enabled / interval / initial delay | true / **2h** (7200000ms) / 15s | `.env` + defaults |
| Queue bound / search budget / concepts / memes per cycle | 5 trends / 15 searches / 3 concepts / 3 memes | defaults |
| Job lock TTL / heartbeat | 10 min / 2 min | code constants |
| Opportunity / idea-quality thresholds | 50 / 0.55 | defaults |
| Providers | groq `openai/gpt-oss-120b` (research+ideation, auto) / gemini `gemini-flash-latest` fallback | `.env` keys present |
| Global / auth rate limits | 300 / 20 per 15 min | `.env` |

Concurrency: in-process single-flight flag **plus** Postgres atomic claim
(global: never claim while another instance holds a live RUNNING lock);
scheduler ticks reuse an active job instead of stacking. Missed runs:
ticks are stateless — next tick claims QUEUED/expired work; no catch-up
backfill (acceptable for trend discovery). Restart: checkpoint resume via
`invoke(null)` when `next` non-empty, else fresh invoke on same thread
(all writes are upserts). Graceful shutdown: SIGTERM/SIGINT → stop both
schedulers → `server.close` → Prisma disconnect, 10s force-exit (in-flight
run is checkpointed and its lock expires for reclaim).

### Security & rights

Admin endpoints: cookie auth + `ADMIN_EMAILS` re-check per request
(401 anon / 403 non-admin, test-proven on every AI route). CSRF: origin
allowlist middleware on mutating cookie requests. Bot author: random hex
password material (bcrypt compare can never succeed), system-only writes
via the publishing service. Cloudinary: assets are public-by-URL
(`secure_url`); pending-review generated images rely on unguessable
public IDs — acceptable v1, flagged below. Templates: publish-time rights
re-validation (provenance + basis + templateId for Method A); attribution
persisted on GeneratedMeme and post content; approval recorded as a human
decision, never as copyright proof. Audit events are server-written,
append-only (no update/delete paths in code). Prompt injection: web
evidence is framed untrusted in both prompts, citations allowlisted,
deterministic verification re-checks claims; idea output is schema-bound
and deterministically gated. UGC safety: AI content is human-approved;
user posts/comments have **no server-side moderation** (length/schema
only; the web content filter is client-side display logic) — platform
gap, documented not silently fixed.

### Cost & quota

Per-run bounds: discovery adapter retries (3×), Tavily ≤3/trend with
run budget 15, ≤5 trends, 1 LLM research + 1 ideation call per trend
(+1 bounded regen), ≤3 generated memes, Sharp/Cloudinary local (no
per-image provider cost). Retry amplification: Groq 429 honours
retry-after once (≤35s); Gemini timeouts fall back to heuristic without
discarding search spend; node failures are per-candidate, never
whole-run retries. Live job ledger: 51 search calls, 17 LLM calls across
10 jobs; **job-row token totals read 0** — same-thread reruns overwrite
counter channels, and research tokens were not captured at all (both
addressed/documented below). Image storage doubles per published meme
(provenance copy + post copy). `estCostUsd` is still never written
(pricing not invented). No daily caps existed before this phase.

### Data integrity (live DB evidence, 2026-12-17T22:0xZ)

- Migrations: 8 applied, schema up to date. Checkpoint tables:
  140 checkpoints / 627 blobs / 487 writes (growing; no pruner yet).
- Ideas: 3 ACCEPTED, dedupe-key duplicates 0, orphan research links 0.
  Research statuses: 6 REJECTED + 1 RESEARCHED (the 3 ideas' research row
  flipped to REJECTED by a later rerun — known mutable-upsert caveat).
- GeneratedMeme: 2×A_TEMPLATE PENDING_REVIEW + 1×C_TYPOGRAPHY PUBLISHED;
  orphan ideas 0; generated-from-rejected-idea 0; A_TEMPLATE without
  provenance 0; PUBLISHED without valid post link 0; stuck PUBLISHING 0.
- Events: NOTE/APPROVED/PUBLISHED ×1 each, orphan events 0. Snapshots:
  1 row / 1 post, duplicate `(postId, window)` groups 0, views NULL 1/1.
- Templates: 22 total, 21 promoted-with-provenance, 1 uncleared seeded.
- Bot: `@bakaiti` exists, owns exactly the 1 published post. Platform:
  2 users, 1 post, 0 likes, 0 comments (pre-audience).

### Fixes implemented this phase (essential safeguards only)

1. **Stale PUBLISHING reclaim** — `claimForPublish(id, staleBefore)`
   reclaims claims untouched >10 min (`PUBLISH_CLAIM_TTL_MS`); publishing
   service logs the reclaim. Removes the Phase 5 manual-DB-surgery gap.
2. **Research token capture** — Groq/Gemini return synthesis usage
   (Gemini now `includeRaw`), `ResearchOutcome` carries
   `inputTokens/outputTokens`, research node folds them into job counters.
3. **Env numeric validation** — intervals/budgets/limits/positions are
   parsed via `intEnv`/`positiveNumberEnv` and fail fast at startup on
   NaN/negative values instead of becoming broken timers.
4. **Daily run cap** — `AI_MEME_MAX_RUNS_PER_DAY` (default 0 = unlimited,
   documented in `.env.example`/`render.yaml`) enforced in
   `AiMemeCoordinator.kick` via `countCreatedSince` (UTC day), covering
   manual + scheduled creation; HTTP surfaces 429.
5. **Job error persistence** — runner returns last-5 node `errors`;
   coordinator persists them truncated into `job.error` even on
   COMPLETED, so `/admin/ai-memes/jobs` shows actionable reasons.

### Findings register

**High (fixed):** H1 stuck-PUBLISHING required manual DB surgery → fixed
(1). H2 research token spend invisible in job ledger → fixed (2). H3
malformed numeric env → NaN schedulers/budgets → fixed (3). H4 no daily
cost bound on job creation → fixed as opt-in cap (4); **recommend setting
a finite value in production**. H5 per-node failure reasons lost on
successful jobs → fixed (5).

**Medium (open, documented):** M1 job token counters can be overwritten
to 0 by same-thread reruns (fresh invoke resets last-write channels) —
per-idea/per-research rows retain truth; job-row totals are advisory.
M2 research-row mutability flipped the 3 live ideas' research to
REJECTED (provenance caveat; consider versioning if Phase 8 reopens
research). M3 no server-side UGC moderation for posts/comments. M4
pending-review Cloudinary assets are public-by-unguessable-URL. M5
`estCostUsd` never populated (needs a pricing decision, not invented
numbers). M6 no finite daily cap by default (see H4). M7 checkpoint
tables grow unbounded (140 checkpoints today; prune/retention job
recommended before autonomous operation).

**Low:** L1 Reddit OAuth token fetch has no timeout (unused while
unconfigured). L2 `AI_MEME_QUALITY_THRESHOLD` (70) and
`AI_MEME_MAX_IMAGE_CONCURRENCY` are parsed but unused (graph uses
ideaQualityThreshold; generation is sequential). L3 `AUTH_COOKIE_NAME`
undocumented in `.env.example`. L4 duplicate Cloudinary storage per
publishing (provenance + post copies). L5 template table still has no
licence field — provenance-based clearance remains the control.

### Tests & runtime evidence

Full suite: **191 passed / 1 skipped** (PG-checkpoint gated; previously
proven live with `AI_MEME_PG_URL`), typecheck clean (api + web), web lint
+ production build clean. New `tests/ai-hardening.test.ts` (8): env
fail-fast/parsing, daily-cap 429 + job-count invariance, error
persistence on COMPLETED, research-token flow into node counters,
fresh-vs-stale PUBLISHING reclaim end-to-end (409 then 201 + exactly one
post), fake/Prisma claim parity. Live DB probes above (integrity
queries, job ledger, checkpoint counts) were executed read-only against
the real database for this audit.

### Deployment checklist (before autonomous operation)

1. Set `AI_MEME_MAX_RUNS_PER_DAY` to a finite budget; keep
   `AI_MEME_AUTO_PUBLISH=false` until Phase 8 criteria are met.
2. Verify all secrets present (`DATABASE_URL`, `JWT_SECRET` ≥32 chars in
   prod, `CLOUDINARY_*`, `TAVILY_API_KEY`, `GROQ_API_KEY`,
   `ADMIN_EMAILS`); confirm `FRONTEND_URL` exact origins (cookie `none`/
   `secure` posture) and `NODE_ENV=production`.
3. Run `prisma migrate deploy` on deploy (Render blueprint already does);
   confirm `assets/fonts/` ships with the build (fontconfig registration
   verified locally — re-verify Devanagari on first Linux deploy).
4. Single API replica (or accept DB-claim single-flight) on the free
   tier; scheduler is in-process — multi-replica is safe for jobs via
   the claim lock but doubles discovery fetches.
5. Alarm on: FAILED jobs (`job.error` now populated), checkpoint-table
   growth, Cloudinary allowance, Groq TPM 429 rate in logs.
6. Decide: checkpoint pruning (M7), server-side UGC moderation (M3),
   signed asset delivery for pending memes (M4), cost-USD pricing (M5),
   research versioning (M2) — none block human-controlled operation.
7. Restart note: a RUNNING job with expired lock from a stopped process
   is expected/harmless — the next tick reclaims and resumes it.

**Verdict:** the pipeline is production-ready for continued
**human-controlled** operation. Autonomous publishing remains gated on
M6/M7 decisions plus measured approval/false-positive data that does not
exist yet (1 published meme). Recommended fixes above are presented for
review; no Phase 8 feature work started.
