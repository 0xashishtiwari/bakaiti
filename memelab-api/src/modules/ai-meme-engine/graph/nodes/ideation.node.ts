import type { Logger } from 'pino';
import type { MemeIdeaRepository, TrendResearchRepository } from '../../../../types/domain';
import {
  buildContextTokens,
  evaluateIdea,
  tokenize,
  type EvaluatedIdea,
  type MemeIdeationService,
} from '../../services/ideation.service';
import type { MemeGraphStateValue } from '../meme-state';

export interface IdeationNodeDeps {
  ideation: MemeIdeationService;
  researchRepo: TrendResearchRepository;
  ideaRepo: MemeIdeaRepository;
  conceptsPerTrend: number;
  qualityThreshold: number;
  logger: Logger;
  /**
   * Phase 6 feedback loop: optional historical-performance summary fed
   * into ideation prompts. Failures degrade to null (prompt unchanged);
   * acceptance scoring is intentionally NOT adjusted from performance.
   */
  performanceGuidance?: () => Promise<string | null>;
}

/**
 * Ideation node: only QUALIFIED research rows (verification + opportunity
 * scoring already passed) may produce ideas. Every draft is deterministically
 * quality/dedupe/language evaluated and persisted (accepted and rejected
 * alike) with per-idea error capture, so a partial DB failure never loses the
 * rest of the batch. All provider spend is counted even when generation or
 * persistence fails.
 *
 * Phase 3.1: if a batch contains LANGUAGE_MISMATCH drafts, the node makes
 * exactly ONE regeneration call per trend (mismatched drafts fed back via
 * existingConcepts so they are not repeated) and evaluates those drafts the
 * same way. No further retries.
 */
export function createIdeationNode(deps: IdeationNodeDeps) {
  return async (state: MemeGraphStateValue) => {
    let ideasGenerated = 0;
    let ideasAccepted = 0;
    let ideasRejected = 0;
    let ideationCalls = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    const errors: string[] = [];

    // Phase 6: resolve performance guidance once per run; any failure
    // degrades to no guidance (prompt unchanged), never blocks ideation.
    let performanceGuidance: string | null = null;
    if (deps.performanceGuidance) {
      try {
        performanceGuidance = await deps.performanceGuidance();
      } catch (err) {
        deps.logger.warn({ err }, 'AI meme ideation: performance guidance unavailable; continuing without it');
        performanceGuidance = null;
      }
    }

    for (const candidate of state.queue) {
      const research = await deps.researchRepo.findByCandidateId(candidate.id);
      if (!research || research.status !== 'QUALIFIED') continue;

      let existingAccepted: Awaited<ReturnType<MemeIdeaRepository['findAcceptedByCandidateId']>> = [];
      try {
        existingAccepted = await deps.ideaRepo.findAcceptedByCandidateId(candidate.id);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'idea lookup failed';
        errors.push(`ideation:${candidate.id}:${message}`.slice(0, 300));
        deps.logger.warn({ err, candidateId: candidate.id }, 'AI meme ideation: accepted-idea lookup failed');
        continue;
      }

      const candidateContext = {
        id: candidate.id,
        name: candidate.name,
        description: candidate.description,
        category: candidate.category,
        region: candidate.region,
        source: candidate.source,
        sourceUrl: candidate.sourceUrl,
      };
      const researchContext = {
        researchId: research.id,
        summary: research.summary,
        verifiedFacts: research.verifiedFacts,
        sources: research.sources,
        category: research.category,
        region: research.region,
        language: research.language,
        confidence: research.confidence,
        memePotential: research.memePotential,
      };
      const contextTokens = buildContextTokens([
        candidate.name,
        research.summary,
        ...research.verifiedFacts,
        research.category,
      ]);
      const batchAccepted: Array<{ dedupeKey: string; captionTokens: Set<string>; punchlineTokens: Set<string> }> = [];
      const batchAcceptedDrafts: Array<{ title: string; caption: string }> = [];

      const persistDrafts = async (
        drafts: Array<{ title: string; caption: string; setup: string; punchline: string; format: string; targetAudience: string; language: string; humorStyle: string; confidence: number }>,
        tokenUsage: { inputTokens: number | null; outputTokens: number | null },
      ): Promise<EvaluatedIdea[]> => {
        const evaluatedList: EvaluatedIdea[] = [];
        for (const draft of drafts) {
          const evaluated = evaluateIdea(draft, {
            contextTokens,
            existingAccepted,
            batchAccepted,
            qualityThreshold: deps.qualityThreshold,
          });
          evaluatedList.push(evaluated);
          try {
            await deps.ideaRepo.upsertByDedupeKey({
              sourceTrendId: candidate.id,
              researchId: research.id,
              jobId: state.jobId || null,
              title: draft.title.slice(0, 200),
              caption: draft.caption.slice(0, 500),
              setup: draft.setup.slice(0, 500),
              punchline: draft.punchline.slice(0, 500),
              format: draft.format.slice(0, 80),
              targetAudience: draft.targetAudience.slice(0, 120),
              language: evaluated.language.slice(0, 20),
              humorStyle: draft.humorStyle.slice(0, 80),
              contextSummary: research.summary.slice(0, 1000),
              confidence: Math.min(1, Math.max(0, draft.confidence)),
              status: evaluated.status,
              qualityScores: evaluated.qualityScores,
              rejectionReasons: evaluated.rejectionReasons,
              dedupeKey: evaluated.dedupeKey,
              provider: deps.ideation.providerId,
              model: deps.ideation.providerModel,
              inputTokens: tokenUsage.inputTokens,
              outputTokens: tokenUsage.outputTokens,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : 'idea persistence failed';
            errors.push(`ideation-persist:${candidate.id}:${message}`.slice(0, 300));
            deps.logger.warn({ err, candidateId: candidate.id, title: draft.title }, 'AI meme idea persistence failed');
            continue;
          }
          if (evaluated.status === 'ACCEPTED') {
            ideasAccepted += 1;
            batchAccepted.push({
              dedupeKey: evaluated.dedupeKey,
              captionTokens: new Set(tokenize(draft.caption)),
              punchlineTokens: new Set(tokenize(draft.punchline)),
            });
            batchAcceptedDrafts.push({ title: draft.title, caption: draft.caption });
          } else {
            ideasRejected += 1;
          }
        }
        return evaluatedList;
      };

      let outcome: Awaited<ReturnType<MemeIdeationService['generate']>>;
      try {
        outcome = await deps.ideation.generate({
          candidate: candidateContext,
          research: researchContext,
          count: Math.min(5, Math.max(1, deps.conceptsPerTrend)),
          existingConcepts: existingAccepted.map((r) => ({ title: r.title, caption: r.caption })),
          performanceGuidance,
        });
      } catch (err) {
        // Count the attempted call (timeout/quota/invalid output): the
        // provider was invoked, so the spend/attempt belongs in the ledger.
        ideationCalls += 1;
        const message = err instanceof Error ? err.message : 'ideation failed';
        const short = message.length > 200 ? `${message.slice(0, 200)}…` : message;
        errors.push(`ideation:${candidate.id}:${short}`.slice(0, 300));
        deps.logger.warn({ err, candidateId: candidate.id }, 'AI meme ideation generation failed');
        continue;
      }

      ideationCalls += outcome.llmCallsUsed;
      inputTokens += outcome.output.inputTokens ?? 0;
      outputTokens += outcome.output.outputTokens ?? 0;
      ideasGenerated += outcome.output.ideas.length;

      const evaluated = await persistDrafts(outcome.output.ideas, outcome.output);

      // Phase 3.1 bounded regeneration: LANGUAGE_MISMATCH drafts only,
      // exactly one extra call for this trend, no further retries.
      const mismatched = evaluated.filter(
        (e) => e.status === 'REJECTED' && e.rejectionReasons.includes('LANGUAGE_MISMATCH'),
      );
      if (mismatched.length > 0) {
        deps.logger.info(
          { jobId: state.jobId, candidateId: candidate.id, mismatched: mismatched.length },
          'AI meme ideation: regenerating language-mismatched drafts (one bounded retry)',
        );
        try {
          const regen = await deps.ideation.generate({
            candidate: candidateContext,
            research: researchContext,
            performanceGuidance,
            count: Math.min(5, mismatched.length),
            existingConcepts: [
              ...existingAccepted.map((r) => ({ title: r.title, caption: r.caption })),
              ...batchAcceptedDrafts,
              ...mismatched.map((e) => ({ title: e.draft.title, caption: e.draft.caption })),
            ],
          });
          ideationCalls += regen.llmCallsUsed;
          inputTokens += regen.output.inputTokens ?? 0;
          outputTokens += regen.output.outputTokens ?? 0;
          ideasGenerated += regen.output.ideas.length;
          await persistDrafts(regen.output.ideas, regen.output);
        } catch (err) {
          ideationCalls += 1;
          const message = err instanceof Error ? err.message : 'ideation regeneration failed';
          const short = message.length > 200 ? `${message.slice(0, 200)}…` : message;
          errors.push(`ideation-regen:${candidate.id}:${short}`.slice(0, 300));
          deps.logger.warn({ err, candidateId: candidate.id }, 'AI meme ideation regeneration failed');
        }
      }
    }

    deps.logger.info(
      { jobId: state.jobId, ideasGenerated, ideasAccepted, ideasRejected, ideationCalls },
      'AI meme ideation node complete',
    );
    return {
      ideasGenerated,
      ideasAccepted,
      ideasRejected,
      ideationCalls,
      inputTokens,
      outputTokens,
      errors,
    };
  };
}
