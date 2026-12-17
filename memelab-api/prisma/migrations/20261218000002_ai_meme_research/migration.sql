-- AI meme engine (Phase 2): per-candidate web research results.
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- trend_discovery migration style.

-- CreateTable
CREATE TABLE IF NOT EXISTS "trend_research" (
    "id" UUID NOT NULL,
    "candidate_id" UUID NOT NULL,
    "job_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'RESEARCHED',
    "summary" VARCHAR(1000) NOT NULL,
    "verified_facts" JSONB NOT NULL,
    "sources" JSONB NOT NULL DEFAULT '[]',
    "evidence_urls" JSONB NOT NULL DEFAULT '[]',
    "fabricated_refs" BOOLEAN NOT NULL DEFAULT false,
    "region" VARCHAR(10),
    "language" VARCHAR(20),
    "category" VARCHAR(80),
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "meme_potential" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "is_meme_worthy" BOOLEAN NOT NULL DEFAULT false,
    "opportunity_score" DOUBLE PRECISION,
    "rejection_reasons" JSONB,
    "provider" VARCHAR(40),
    "model" VARCHAR(80),
    "search_calls" INTEGER NOT NULL DEFAULT 0,
    "llm_calls" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "trend_research_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_research_status_idx" ON "trend_research"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_research_job_id_idx" ON "trend_research"("job_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "trend_research_candidate_id_key" ON "trend_research"("candidate_id");
