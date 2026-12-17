export const TREND_SOURCES = ['IMGFLIP', 'REDDIT', 'GOOGLE_TRENDS', 'X'] as const;
export type TrendSourceName = (typeof TREND_SOURCES)[number];

export const TREND_STATUSES = [
  'DISCOVERED',
  'AWAITING_REVIEW',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
] as const;
export type TrendStatus = (typeof TREND_STATUSES)[number];

/** Normalised item produced by a source adapter, before classification. */
export interface DiscoveredTrend {
  source: TrendSourceName;
  externalId: string;
  name: string;
  description?: string | null;
  imageUrl?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  sourceUrl?: string | null;
  attribution?: string | null;
  /** Raw engagement metric from the source (captions, upvotes, traffic…). */
  engagement?: number | null;
  engagementLabel?: string | null;
  regionHint?: 'IN' | 'GLOBAL' | null;
}

export interface SourceRunResult {
  source: TrendSourceName;
  configured: boolean;
  ok: boolean;
  fetched: number;
  created: number;
  updated: number;
  error?: string;
}

export interface DiscoverySummary {
  startedAt: string;
  finishedAt: string;
  sources: SourceRunResult[];
  expired: number;
}

export function normalizeTrendName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatCompactCount(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(value);
}
