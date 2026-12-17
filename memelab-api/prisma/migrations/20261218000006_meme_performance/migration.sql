-- AI meme engine (Phase 6): performance snapshots for published memes.
-- Written idempotently (IF NOT EXISTS throughout), matching the
-- generated_memes / meme_publishing migration style.

-- CreateTable
CREATE TABLE IF NOT EXISTS "meme_performance_snapshots" (
    "id" UUID NOT NULL,
    "generated_meme_id" UUID NOT NULL,
    "idea_id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "research_id" UUID,
    "source_trend_id" UUID,
    "category" VARCHAR(80),
    "format" VARCHAR(80),
    "language" VARCHAR(20),
    "humor_style" VARCHAR(80),
    "likes" INTEGER NOT NULL DEFAULT 0,
    "comments" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER,
    "shares" INTEGER,
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "meme_performance_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "meme_performance_snapshots_post_id_window_start_key" ON "meme_performance_snapshots"("post_id", "window_start");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_generated_meme_id_idx" ON "meme_performance_snapshots"("generated_meme_id");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_idea_id_idx" ON "meme_performance_snapshots"("idea_id");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_captured_at_idx" ON "meme_performance_snapshots"("captured_at");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_category_idx" ON "meme_performance_snapshots"("category");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_format_idx" ON "meme_performance_snapshots"("format");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_language_idx" ON "meme_performance_snapshots"("language");
CREATE INDEX IF NOT EXISTS "meme_performance_snapshots_humor_style_idx" ON "meme_performance_snapshots"("humor_style");
