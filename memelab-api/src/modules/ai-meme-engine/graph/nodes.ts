import type { Logger } from 'pino';
import { normalizeTrendName, type DiscoverySummary } from '../../trends/trends.types';
import type { MemeGraphStateValue, QueueCandidate } from './meme-state';

/** Raw candidate row as returned by the queue-selection adapter. */
export interface QueueCandidateInput {
  id: string;
  name: string;
  category: string | null;
  region: string | null;
  source: string;
  trendScore: number | null;
  status: string;
  description: string | null;
  confidence: number | null;
  sourceUrl: string | null;
}

export interface AiMemeGraphDeps {
  /** Existing TrendsService.runDiscovery — reused, never duplicated. */
  runDiscovery(): Promise<DiscoverySummary>;
  /** Top-scored pending candidates (AWAITING_REVIEW first, then DISCOVERED). */
  listQueueCandidates(limit: number): Promise<QueueCandidateInput[]>;
  maxTrendsPerCycle: number;
  logger: Logger;
}

export function normalizeCandidate(input: QueueCandidateInput): QueueCandidate {
  return { ...input, normalizedName: normalizeTrendName(input.name) };
}

/** Normalized names occurring more than once (empty names ignored). */
export function findDuplicateNames(queue: QueueCandidate[]): string[] {
  const counts = new Map<string, number>();
  for (const item of queue) {
    if (!item.normalizedName) continue;
    counts.set(item.normalizedName, (counts.get(item.normalizedName) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => name)
    .sort();
}

/**
 * Discovery node: one pass of the existing trend pipeline, then select a
 * bounded queue for the rest of the workflow. Deterministic — no LLM.
 */
export function createDiscoveryNode(deps: AiMemeGraphDeps) {
  return async (_state: MemeGraphStateValue) => {
    const summary = await deps.runDiscovery();
    const discovered = summary.sources.reduce((sum, s) => sum + s.fetched, 0);
    const created = summary.sources.reduce((sum, s) => sum + s.created, 0);
    const updated = summary.sources.reduce((sum, s) => sum + s.updated, 0);
    const selected = await deps.listQueueCandidates(deps.maxTrendsPerCycle);
    const queue = selected.map(normalizeCandidate);

    deps.logger.info(
      {
        discovered,
        created,
        updated,
        expired: summary.expired,
        queued: queue.length,
        sources: summary.sources.map(
          (s) => `${s.source}:${s.ok ? 'ok' : 'failed'}+${s.created}~${s.updated}`,
        ),
      },
      'AI meme discovery node complete',
    );

    return {
      discovered,
      created,
      updated,
      expired: summary.expired,
      queue,
    };
  };
}

/** Normalization node: re-derive normalized names deterministically. */
export async function normalizationNode(state: MemeGraphStateValue) {
  return {
    queue: state.queue.map((item) => ({
      ...item,
      normalizedName: normalizeTrendName(item.name),
    })),
  };
}

/** Dedupe node (Phase 1 skeleton): count within-queue normalized-name duplicates. */
export async function dedupeNode(state: MemeGraphStateValue) {
  const duplicates = findDuplicateNames(state.queue).length;
  return { duplicates };
}
