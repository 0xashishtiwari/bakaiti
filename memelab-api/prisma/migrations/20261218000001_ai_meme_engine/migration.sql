-- AI meme engine (Phase 1): generation job records + scheduler lock.
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- trend_discovery migration style.

-- CreateTable
CREATE TABLE IF NOT EXISTS "meme_generation_jobs" (
    "id" UUID NOT NULL,
    "trigger" VARCHAR(20) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'QUEUED',
    "discovered" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "expired" INTEGER NOT NULL DEFAULT 0,
    "candidates" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "researched" INTEGER NOT NULL DEFAULT 0,
    "generated" INTEGER NOT NULL DEFAULT 0,
    "published" INTEGER NOT NULL DEFAULT 0,
    "rejected" INTEGER NOT NULL DEFAULT 0,
    "search_calls" INTEGER NOT NULL DEFAULT 0,
    "llm_calls" INTEGER NOT NULL DEFAULT 0,
    "image_calls" INTEGER NOT NULL DEFAULT 0,
    "est_cost_usd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "error" VARCHAR(1000),
    "locked_by" VARCHAR(120),
    "lock_expires_at" TIMESTAMPTZ(6),
    "started_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "meme_generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "meme_generation_jobs_status_idx" ON "meme_generation_jobs"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "meme_generation_jobs_created_at_idx" ON "meme_generation_jobs"("created_at" DESC);
