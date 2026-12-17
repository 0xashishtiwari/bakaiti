/**
 * Trend ranking formula (documented, deterministic — no ML):
 *
 *   score = 100 * (
 *       0.35 * recency          // exp(-ageDays / 3): boosted in the first days,
 *                               //   ~half-weight by day 2, small after a week
 *     + 0.25 * engagement       // source engagement, log-normalised 0..1
 *                               //   against the best item in the same run
 *     + 0.15 * crossPlatform    // (sourcesSeen - 1) / 2 capped at 1:
 *                               //   seen on 3+ sources = full weight
 *     + 0.15 * regional         // IN = 1.0, GLOBAL = 0.6 (BAKAITI's audience)
 *     + 0.10 * persistence      // days between firstSeenAt and lastSeenAt,
 *                               //   capped at 14 days
 *   )
 *
 * Recency dominating keeps new trends surfacing ahead of old staples;
 * persistence rewards formats that survive beyond a single spike.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrendScoreInput {
  firstSeenAt: Date;
  lastSeenAt: Date;
  /** 0..1 — already normalised by the caller against the run's maximum. */
  engagementNormalized: number;
  sourcesSeen: number;
  region: string | null;
}

export function computeTrendScore(input: TrendScoreInput, now: Date = new Date()): number {
  const ageDays = Math.max(0, (now.getTime() - input.lastSeenAt.getTime()) / DAY_MS);
  const recency = Math.exp(-ageDays / 3);
  const engagement = Math.min(1, Math.max(0, input.engagementNormalized));
  const crossPlatform = Math.min(1, Math.max(0, (input.sourcesSeen - 1) / 2));
  const regional = input.region === 'IN' ? 1 : 0.6;
  const persistenceDays = Math.max(
    0,
    (input.lastSeenAt.getTime() - input.firstSeenAt.getTime()) / DAY_MS,
  );
  const persistence = Math.min(1, persistenceDays / 14);
  const score =
    100 * (0.35 * recency + 0.25 * engagement + 0.15 * crossPlatform + 0.15 * regional + 0.1 * persistence);
  return Math.round(score * 100) / 100;
}

/** Log-scale normalisation of raw engagement against a run maximum. */
export function normalizeEngagement(value: number | null | undefined, max: number): number {
  if (value === null || value === undefined || value <= 0 || max <= 0) return 0;
  return Math.log1p(value) / Math.log1p(max);
}
