import type { Logger } from 'pino';
import type {
  TrendResearchRecord,
  TrendResearchRepository,
  UpsertTrendResearchData,
} from '../../../../types/domain';
import type { MemeGraphStateValue } from '../meme-state';

export interface VerificationResult {
  ok: boolean;
  reasons: string[];
}

const MAX_EVIDENCE_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/**
 * Deterministic verification — no LLM. A research row passes only with:
 * no fabricated citations, ≥2 verified facts, ≥2 independent source
 * domains, at least one dated source within 14 days, confidence ≥ 0.3.
 */
export function verifyResearch(
  row: TrendResearchRecord,
  now: Date = new Date(),
): VerificationResult {
  const reasons: string[] = [];

  if (row.fabricatedRefs) reasons.push('FABRICATED_REFERENCES');
  if (!row.verifiedFacts || row.verifiedFacts.length < 2) reasons.push('UNVERIFIED_FACTS');

  const domains = new Set<string>();
  for (const source of row.sources) {
    const domain = domainOf(source.url);
    if (domain) domains.add(domain);
  }
  if (domains.size < 2) reasons.push('INSUFFICIENT_SOURCES');

  const timestamps = row.sources
    .map((s) => (s.publishedAt ? Date.parse(s.publishedAt) : Number.NaN))
    .filter((t) => Number.isFinite(t));
  if (timestamps.length === 0) {
    reasons.push('NO_DATED_EVIDENCE');
  } else if (Math.max(...timestamps) < now.getTime() - MAX_EVIDENCE_AGE_MS) {
    reasons.push('STALE_EVIDENCE');
  }

  if (row.confidence < 0.3) reasons.push('LOW_CONFIDENCE');

  return { ok: reasons.length === 0, reasons };
}

/** Map a stored record back to upsert data (status/reasons overridden by caller). */
export function rowToUpsertData(row: TrendResearchRecord): UpsertTrendResearchData {
  return {
    candidateId: row.candidateId,
    jobId: row.jobId,
    summary: row.summary,
    verifiedFacts: row.verifiedFacts,
    sources: row.sources,
    evidenceUrls: row.evidenceUrls,
    fabricatedRefs: row.fabricatedRefs,
    region: row.region,
    language: row.language,
    category: row.category,
    confidence: row.confidence,
    memePotential: row.memePotential,
    isMemeWorthy: row.isMemeWorthy,
    opportunityScore: row.opportunityScore,
    provider: row.provider,
    model: row.model,
    searchCalls: row.searchCalls,
    llmCalls: row.llmCalls,
  };
}

export interface VerificationNodeDeps {
  repo: TrendResearchRepository;
  logger: Logger;
}

export function createVerificationNode(deps: VerificationNodeDeps) {
  return async (state: MemeGraphStateValue) => {
    let verified = 0;
    let rejected = 0;
    const errors: string[] = [];

    for (const candidate of state.queue) {
      const row = await deps.repo.findByCandidateId(candidate.id);
      if (!row) continue;
      const result = verifyResearch(row);
      await deps.repo.upsertByCandidate({
        ...rowToUpsertData(row),
        status: result.ok ? 'VERIFIED' : 'REJECTED',
        rejectionReasons: result.ok ? [] : result.reasons,
      });
      if (result.ok) {
        verified += 1;
      } else {
        rejected += 1;
        deps.logger.info(
          { candidateId: candidate.id, reasons: result.reasons },
          'AI meme research rejected at verification',
        );
      }
    }

    return { verified, rejected, errors };
  };
}
