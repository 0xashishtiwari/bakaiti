import type { Logger } from 'pino';
import type { TrendResearchRepository } from '../../../../types/domain';
import type { ResearchCandidateContext } from '../../providers/llm/llm.interface';
import type { TrendResearchService } from '../../services/research.service';
import type { MemeGraphStateValue, QueueCandidate } from '../meme-state';

export interface ResearchNodeDeps {
  research: TrendResearchService;
  repo: TrendResearchRepository;
  searchBudgetPerRun: number;
  logger: Logger;
}

function toContext(candidate: QueueCandidate): ResearchCandidateContext {
  return {
    id: candidate.id,
    name: candidate.name,
    description: candidate.description,
    category: candidate.category,
    region: candidate.region,
    source: candidate.source,
    sourceUrl: candidate.sourceUrl,
  };
}

/**
 * Research node: processes the bounded queue sequentially (≤5 candidates),
 * spending from the per-run search budget. Per-candidate failures are
 * recorded in state.errors and never abort the whole node.
 */
export function createResearchNode(deps: ResearchNodeDeps) {
  return async (state: MemeGraphStateValue) => {
    const budget = { remaining: deps.searchBudgetPerRun };
    let researched = 0;
    let searchCalls = 0;
    let llmCalls = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    const errors: string[] = [];

    for (const candidate of state.queue) {
      if (budget.remaining <= 0) {
        deps.logger.warn(
          { jobId: state.jobId },
          'AI meme research budget exhausted; remaining candidates skipped',
        );
        break;
      }
      try {
        const outcome = await deps.research.researchCandidate(toContext(candidate), budget);
        // Count provider spend before persistence so a DB failure cannot
        // erase it from the job ledger (the Dec-2026 live runs lost exactly
        // this accounting when synthesis/upsert threw).
        searchCalls += outcome.searchCallsUsed;
        llmCalls += outcome.llmCallsUsed;
        inputTokens += outcome.inputTokens;
        outputTokens += outcome.outputTokens;
        await deps.repo.upsertByCandidate({ ...outcome.data, jobId: state.jobId });
        researched += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'research failed';
        errors.push(`research:${candidate.id}:${message}`.slice(0, 300));
        deps.logger.warn({ err, candidateId: candidate.id }, 'AI meme research failed for candidate');
      }
    }

    return { researched, searchCalls, llmCalls, inputTokens, outputTokens, errors };
  };
}
