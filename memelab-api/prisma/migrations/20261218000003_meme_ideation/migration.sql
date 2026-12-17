-- AI meme engine (Phase 3): meme ideas + ideation/token counters on jobs.
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- ai_meme_engine / ai_meme_research migration style. Additive only.

-- CreateTable
CREATE TABLE IF NOT EXISTS "meme_ideas" (
    "id" UUID NOT NULL,
    "source_trend_id" UUID NOT NULL,
    "research_id" UUID NOT NULL,
    "job_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "caption" VARCHAR(500) NOT NULL,
    "setup" VARCHAR(500) NOT NULL,
    "punchline" VARCHAR(500) NOT NULL,
    "format" VARCHAR(80) NOT NULL,
    "target_audience" VARCHAR(120) NOT NULL,
    "language" VARCHAR(20) NOT NULL,
    "humor_style" VARCHAR(80) NOT NULL,
    "context_summary" VARCHAR(1000) NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACCEPTED',
    "quality_scores" JSONB NOT NULL,
    "rejection_reasons" JSONB,
    "dedupe_key" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(40),
    "model" VARCHAR(80),
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "meme_ideas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "meme_ideas_research_id_dedupe_key_key" ON "meme_ideas"("research_id", "dedupe_key");
CREATE INDEX IF NOT EXISTS "meme_ideas_source_trend_id_idx" ON "meme_ideas"("source_trend_id");
CREATE INDEX IF NOT EXISTS "meme_ideas_research_id_idx" ON "meme_ideas"("research_id");
CREATE INDEX IF NOT EXISTS "meme_ideas_status_idx" ON "meme_ideas"("status");
CREATE INDEX IF NOT EXISTS "meme_ideas_job_id_idx" ON "meme_ideas"("job_id");

-- Job counters for ideation outcomes and LLM token usage.
ALTER TABLE "meme_generation_jobs" ADD COLUMN IF NOT EXISTS "ideas_generated" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "meme_generation_jobs" ADD COLUMN IF NOT EXISTS "ideas_accepted" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "meme_generation_jobs" ADD COLUMN IF NOT EXISTS "ideas_rejected" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "meme_generation_jobs" ADD COLUMN IF NOT EXISTS "input_tokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "meme_generation_jobs" ADD COLUMN IF NOT EXISTS "output_tokens" INTEGER NOT NULL DEFAULT 0;
