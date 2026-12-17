import type { Logger } from 'pino';
import type {
  CommentRepository,
  GeneratedMemeRepository,
  LikeRepository,
  MemeIdeaRepository,
  MemePerformanceRepository,
  MemePerformanceSnapshotRecord,
  TrendResearchRepository,
} from '../../../types/domain';

/**
 * Phase 6 performance tracking for AI-published memes.
 *
 * Metrics honesty: BAKAITI tracks likes (Like rows) and comments (Comment
 * rows) only. There is no view counter and no share endpoint, so
 * views/shares are always recorded as null (unavailable) — never invented,
 * never zero. "Engagement" here always means likes + comments.
 *
 * Snapshots are hourly-windowed: collecting twice within the same hour
 * upserts the same row. Aggregates use the LATEST snapshot per post.
 * Dimension groups below MIN_SAMPLE_POSTS are flagged lowSample and are
 * excluded from the ideation-prompt guidance (anti-overfitting); guidance
 * is framed as correlation, not causation.
 */

export const MIN_SAMPLE_POSTS = 3;
const COLLECT_LIMIT = 200;
const RECENT_SNAPSHOTS_LIMIT = 5000;

export type PerformanceDimension = 'format' | 'language' | 'humorStyle' | 'category';

export interface DimensionAggregate {
  key: string;
  posts: number;
  avgLikes: number;
  avgComments: number;
  avgEngagement: number;
  medianEngagement: number;
  lowSample: boolean;
}

export interface PerformanceDashboard {
  publishedMemes: number;
  snapshots: number;
  totalLikes: number;
  totalComments: number;
  avgEngagement: number;
  /** BAKAITI does not track these; surfaced explicitly instead of as 0. */
  metricsAvailable: { likes: true; comments: true; views: false; shares: false };
  byFormat: DimensionAggregate[];
  byLanguage: DimensionAggregate[];
  byHumorStyle: DimensionAggregate[];
  byCategory: DimensionAggregate[];
  latestByPost: MemePerformanceSnapshotRecord[];
}

export interface PerformanceServiceDeps {
  snapshots: MemePerformanceRepository;
  generated?: Pick<GeneratedMemeRepository, 'listRecent'>;
  ideas?: Pick<MemeIdeaRepository, 'findById'>;
  research?: Pick<TrendResearchRepository, 'findByCandidateId'>;
  likes?: Pick<LikeRepository, 'countByPost'>;
  comments?: Pick<CommentRepository, 'countByPost'>;
  logger: Logger;
}

export function hourWindowStart(date: Date): Date {
  const d = new Date(date);
  d.setMinutes(0, 0, 0);
  return d;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function median(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  return sortedAsc.length % 2 === 1
    ? sortedAsc[mid]!
    : round2(((sortedAsc[mid - 1] ?? 0) + (sortedAsc[mid] ?? 0)) / 2);
}

function aggregateDimension(
  snapshots: MemePerformanceSnapshotRecord[],
  dimension: PerformanceDimension,
): DimensionAggregate[] {
  const groups = new Map<string, MemePerformanceSnapshotRecord[]>();
  for (const s of snapshots) {
    const key = s[dimension];
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, rows]) => {
      const engagements = rows.map((r) => r.likes + r.comments).sort((a, b) => a - b);
      const total = (pick: (r: MemePerformanceSnapshotRecord) => number) =>
        rows.reduce((sum, r) => sum + pick(r), 0);
      return {
        key,
        posts: rows.length,
        avgLikes: round2(total((r) => r.likes) / rows.length),
        avgComments: round2(total((r) => r.comments) / rows.length),
        avgEngagement: round2(total((r) => r.likes + r.comments) / rows.length),
        medianEngagement: median(engagements),
        lowSample: rows.length < MIN_SAMPLE_POSTS,
      };
    })
    .sort((a, b) => b.avgEngagement - a.avgEngagement);
}

/**
 * Short, honest prompt block summarising observed performance. Only
 * dimension values with >= MIN_SAMPLE_POSTS published memes are cited, and
 * the framing explicitly denies causation. Returns null when there is not
 * enough data — the prompt then stays exactly as before.
 */
export function buildPerformanceGuidance(dashboard: PerformanceDashboard): string | null {
  const sections: Array<[string, DimensionAggregate[]]> = [
    ['formats', dashboard.byFormat],
    ['languages', dashboard.byLanguage],
    ['humor styles', dashboard.byHumorStyle],
    ['categories', dashboard.byCategory],
  ];
  const lines: string[] = [];
  for (const [label, rows] of sections) {
    const reliable = rows.filter((r) => !r.lowSample);
    if (reliable.length === 0) continue;
    const fmt = (r: DimensionAggregate) => `${r.key} (n=${r.posts}, avg likes+comments ${r.avgEngagement})`;
    const top = reliable.slice(0, 2).map(fmt).join('; ');
    const bottom = reliable.length > 2 ? reliable.slice(-2).map(fmt).join('; ') : '';
    lines.push(`- ${label} that engaged more: ${top}${bottom ? `; less: ${bottom}` : ''}`);
  }
  if (lines.length === 0) return null;
  return [
    'Historical BAKAITI performance of published AI memes (likes+comments; correlation only, NOT causation; small samples):',
    ...lines,
    'When a concept genuinely fits the trend, prefer patterns from the stronger side; never force a format/language just for this.',
  ].join('\n');
}

export class MemePerformanceService {
  constructor(private readonly deps: PerformanceServiceDeps) {}

  /**
   * Capture one snapshot per PUBLISHED meme (hourly window, idempotent).
   * Persistence failures abort the collection (thrown) after earlier posts
   * in the batch have been stored — each upsert is independent.
   */
  async collect(now: Date = new Date()): Promise<{ collected: number; posts: number; windowStart: Date }> {
    const { generated, ideas, research, likes, comments } = this.deps;
    if (!generated || !ideas || !research || !likes || !comments) {
      throw new Error('MemePerformanceService.collect requires generated/ideas/research/likes/comments deps');
    }
    const windowStart = hourWindowStart(now);
    const published = await generated.listRecent({ limit: COLLECT_LIMIT, status: 'PUBLISHED' });
    const withPosts = published.filter((m) => m.postId);

    let collected = 0;
    for (const meme of withPosts) {
      const [idea, researchRow, likeCount, commentCount] = await Promise.all([
        ideas.findById(meme.ideaId),
        research.findByCandidateId(meme.sourceTrendId),
        likes.countByPost(meme.postId!),
        comments.countByPost(meme.postId!),
      ]);
      await this.deps.snapshots.upsertSnapshot({
        generatedMemeId: meme.id,
        ideaId: meme.ideaId,
        postId: meme.postId!,
        researchId: researchRow?.id ?? meme.researchId,
        sourceTrendId: meme.sourceTrendId,
        category: researchRow?.category ?? null,
        format: idea?.format ?? null,
        language: idea?.language ?? null,
        humorStyle: idea?.humorStyle ?? null,
        likes: likeCount,
        comments: commentCount,
        views: null,
        shares: null,
        windowStart,
        capturedAt: now,
      });
      collected += 1;
    }
    this.deps.logger.info({ collected, windowStart }, 'AI meme performance snapshots collected');
    return { collected, posts: withPosts.length, windowStart };
  }

  /** Latest snapshot per post across all published AI memes. */
  async latestSnapshots(): Promise<MemePerformanceSnapshotRecord[]> {
    const recent = await this.deps.snapshots.listRecent({ limit: RECENT_SNAPSHOTS_LIMIT });
    const byPost = new Map<string, MemePerformanceSnapshotRecord>();
    for (const row of recent) {
      if (!byPost.has(row.postId)) byPost.set(row.postId, row);
    }
    return [...byPost.values()];
  }

  async getDashboard(): Promise<PerformanceDashboard> {
    const [latest, recentCount] = await Promise.all([
      this.latestSnapshots(),
      this.deps.snapshots.listRecent({ limit: RECENT_SNAPSHOTS_LIMIT }),
    ]);
    const totalLikes = latest.reduce((s, r) => s + r.likes, 0);
    const totalComments = latest.reduce((s, r) => s + r.comments, 0);
    return {
      publishedMemes: latest.length,
      snapshots: recentCount.length,
      totalLikes,
      totalComments,
      avgEngagement: latest.length > 0 ? round2((totalLikes + totalComments) / latest.length) : 0,
      metricsAvailable: { likes: true, comments: true, views: false, shares: false },
      byFormat: aggregateDimension(latest, 'format'),
      byLanguage: aggregateDimension(latest, 'language'),
      byHumorStyle: aggregateDimension(latest, 'humorStyle'),
      byCategory: aggregateDimension(latest, 'category'),
      latestByPost: latest,
    };
  }

  async getGuidance(): Promise<string | null> {
    const dashboard = await this.getDashboard();
    return buildPerformanceGuidance(dashboard);
  }

  async listForGeneratedMeme(generatedMemeId: string): Promise<MemePerformanceSnapshotRecord[]> {
    return this.deps.snapshots.listByGeneratedMemeId(generatedMemeId);
  }
}
