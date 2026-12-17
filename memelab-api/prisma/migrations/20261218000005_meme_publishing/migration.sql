-- AI meme engine (Phase 5): controlled publishing + admin audit trail.
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- generated_memes migration style.

-- Publish anchor columns on generated_memes (post_id unique = idempotency).
ALTER TABLE "generated_memes" ADD COLUMN IF NOT EXISTS "post_id" UUID;
ALTER TABLE "generated_memes" ADD COLUMN IF NOT EXISTS "published_by" UUID;
ALTER TABLE "generated_memes" ADD COLUMN IF NOT EXISTS "published_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE IF NOT EXISTS "generated_meme_events" (
    "id" UUID NOT NULL,
    "generated_meme_id" UUID NOT NULL,
    "actor_id" UUID,
    "action" VARCHAR(30) NOT NULL,
    "reason" VARCHAR(500),
    "post_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_meme_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "generated_memes_post_id_key" ON "generated_memes"("post_id");
CREATE INDEX IF NOT EXISTS "generated_meme_events_generated_meme_id_idx" ON "generated_meme_events"("generated_meme_id");
CREATE INDEX IF NOT EXISTS "generated_meme_events_created_at_idx" ON "generated_meme_events"("created_at");
