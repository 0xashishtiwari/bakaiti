import type { Logger } from 'pino';
import type { TrendResearchRepository } from '../../../../types/domain';
import type { MemeGraphStateValue } from '../meme-state';
import { rowToUpsertData } from './verification.node';

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Deterministic opportunity score (0-100):
 * 40% existing trendScore (neutral 50 when absent) + 35% research
 * confidence + 25% meme potential. Weights are the agreed starting
 * points from the Phase 0 audit — tune from Phase 7 performance data.
 */
export function computeOpportunityScore(input: {
  trendScore: number | null;
  confidence: number;
  memePotential: number;
}): number {
  const trend = clamp01((input.trendScore ?? 50) / 100);
  const score = 100 * (0.4 * trend + 0.35 * clamp01(input.confidence) + 0.25 * clamp01(input.memePotential));
  return Math.round(score * 10) / 10;
}

export interface ScoringNodeDeps {
  repo: TrendResearchRepository;
  opportunityThreshold: number;
  logger: Logger;
}

export function createScoringNode(deps: ScoringNodeDeps) {
  return async (state: MemeGraphStateValue) => {
    let qualified = 0;
    let rejected = 0;
    const errors: string[] = [];

    for (const candidate of state.queue) {
      const row = await deps.repo.findByCandidateId(candidate.id);
      if (!row || row.status !== 'VERIFIED') continue;

      const opportunityScore = computeOpportunityScore({
        trendScore: candidate.trendScore,
        confidence: row.confidence,
        memePotential: row.memePotential,
      });

      if (opportunityScore >= deps.opportunityThreshold) {
        await deps.repo.upsertByCandidate({
          ...rowToUpsertData(row),
          status: 'QUALIFIED',
          opportunityScore,
          rejectionReasons: [],
        });
        qualified += 1;
      } else {
        await deps.repo.upsertByCandidate({
          ...rowToUpsertData(row),
          status: 'REJECTED',
          opportunityScore,
          rejectionReasons: ['LOW_OPPORTUNITY'],
        });
        rejected += 1;
        deps.logger.info(
          { candidateId: candidate.id, opportunityScore },
          'AI meme trend below opportunity threshold',
        );
      }
    }

    return { qualified, rejected, errors };
  };
}
