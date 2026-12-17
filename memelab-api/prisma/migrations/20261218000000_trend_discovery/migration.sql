-- Trend discovery: template provenance columns + trend_candidates table.
-- Written idempotently (IF NOT EXISTS throughout): a previous `db push`
-- already created these objects on the local dev database, so this must
-- no-op there while still creating everything on a fresh database.
-- AlterTable
ALTER TABLE "templates" ADD COLUMN IF NOT EXISTS     "attribution" VARCHAR(200),
ADD COLUMN IF NOT EXISTS     "candidate_id" UUID,
ADD COLUMN IF NOT EXISTS     "region" VARCHAR(10),
ADD COLUMN IF NOT EXISTS     "source" VARCHAR(30),
ADD COLUMN IF NOT EXISTS     "source_url" VARCHAR(500),
ADD COLUMN IF NOT EXISTS     "trend_date" TIMESTAMPTZ(6),
ADD COLUMN IF NOT EXISTS     "trend_score" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE IF NOT EXISTS "trend_candidates" (
    "id" UUID NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "external_id" VARCHAR(200) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(500),
    "category" VARCHAR(80),
    "region" VARCHAR(10),
    "image_url" VARCHAR(500),
    "image_width" INTEGER,
    "image_height" INTEGER,
    "source_url" VARCHAR(500),
    "attribution" VARCHAR(200),
    "engagement" DOUBLE PRECISION,
    "engagement_label" VARCHAR(120),
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "explanation" VARCHAR(500),
    "status" VARCHAR(20) NOT NULL DEFAULT 'DISCOVERED',
    "sources_seen" INTEGER NOT NULL DEFAULT 1,
    "trend_score" DOUBLE PRECISION,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "template_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "trend_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_candidates_status_idx" ON "trend_candidates"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_candidates_category_idx" ON "trend_candidates"("category");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_candidates_region_idx" ON "trend_candidates"("region");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "trend_candidates_last_seen_at_idx" ON "trend_candidates"("last_seen_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "trend_candidates_source_external_id_key" ON "trend_candidates"("source", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "templates_candidate_id_key" ON "templates"("candidate_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "templates_region_idx" ON "templates"("region");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "templates_trend_date_idx" ON "templates"("trend_date");
