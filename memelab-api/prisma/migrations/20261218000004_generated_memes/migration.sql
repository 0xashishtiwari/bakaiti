-- AI meme engine (Phase 4): generated meme images (methods A + C).
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- ai_meme_engine / ai_meme_research / meme_ideation migration style.

-- CreateTable
CREATE TABLE IF NOT EXISTS "generated_memes" (
    "id" UUID NOT NULL,
    "idea_id" UUID NOT NULL,
    "research_id" UUID NOT NULL,
    "source_trend_id" UUID NOT NULL,
    "job_id" UUID,
    "method" VARCHAR(20) NOT NULL,
    "template_id" UUID,
    "template_source" VARCHAR(30),
    "template_source_url" VARCHAR(500),
    "attribution" VARCHAR(200),
    "rights_status" VARCHAR(30) NOT NULL,
    "rights_basis" VARCHAR(200),
    "image_url" VARCHAR(500),
    "image_public_id" VARCHAR(255),
    "width" INTEGER,
    "height" INTEGER,
    "format" VARCHAR(20),
    "image_hash" VARCHAR(64),
    "generation_provider" VARCHAR(40),
    "generation_model" VARCHAR(80),
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING_REVIEW',
    "quality_scores" JSONB NOT NULL,
    "rejection_reasons" JSONB,
    "review_reason" VARCHAR(500),
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "generated_memes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "generated_memes_idea_id_key" ON "generated_memes"("idea_id");
CREATE INDEX IF NOT EXISTS "generated_memes_status_idx" ON "generated_memes"("status");
CREATE INDEX IF NOT EXISTS "generated_memes_method_idx" ON "generated_memes"("method");
CREATE INDEX IF NOT EXISTS "generated_memes_template_id_idx" ON "generated_memes"("template_id");
CREATE INDEX IF NOT EXISTS "generated_memes_job_id_idx" ON "generated_memes"("job_id");
CREATE INDEX IF NOT EXISTS "generated_memes_image_hash_idx" ON "generated_memes"("image_hash");
