import { Annotation } from '@langchain/langgraph';

/**
 * LangGraph state for one AI-meme-engine run (thread id = job id).
 *
 * Channels carry ids and small structured results only — never image
 * buffers or raw web pages (see docs/ai-meme-engine-phase0-audit.md §8).
 * Phase 1 populates discovery/normalization/dedupe channels; research,
 * ideation, generation, quality, rights and publishing channels are
 * added by their phases without changing this file's conventions.
 */
export interface QueueCandidate {
  id: string;
  name: string;
  normalizedName: string;
  category: string | null;
  region: string | null;
  source: string;
  trendScore: number | null;
  status: string;
  description: string | null;
  confidence: number | null;
  sourceUrl: string | null;
}

const lastWriteNumber = Annotation<number>({
  default: () => 0,
  reducer: (_left, right) => right,
});

export const MemeGraphState = Annotation.Root({
  jobId: Annotation<string>({ default: () => '', reducer: (_left, right) => right }),
  trigger: Annotation<string>({ default: () => '', reducer: (_left, right) => right }),
  /** Totals from the underlying TrendsService.runDiscovery() pass. */
  discovered: lastWriteNumber,
  created: lastWriteNumber,
  updated: lastWriteNumber,
  expired: lastWriteNumber,
  /** Candidates selected for this run (normalized in place by the normalization node). */
  queue: Annotation<QueueCandidate[]>({
    default: () => [],
    reducer: (_left, right) => right,
  }),
  /** Normalized names appearing more than once in this run's queue. */
  duplicates: lastWriteNumber,
  /** Phase 2 counters. `rejected` sums across verification + scoring nodes. */
  researched: lastWriteNumber,
  verified: lastWriteNumber,
  qualified: lastWriteNumber,
  rejected: Annotation<number>({
    default: () => 0,
    reducer: (left, right) => left + right,
  }),
  searchCalls: lastWriteNumber,
  llmCalls: lastWriteNumber,
  /** Phase 3 ideation outcomes (llmCalls channel above stays research-only;
   *  the runner sums both into the job's llmCalls counter). */
  ideasGenerated: lastWriteNumber,
  ideasAccepted: lastWriteNumber,
  ideasRejected: lastWriteNumber,
  ideationCalls: lastWriteNumber,
  inputTokens: lastWriteNumber,
  outputTokens: lastWriteNumber,
  /** Phase 4 image generation outcomes. */
  generated: lastWriteNumber,
  imageCalls: lastWriteNumber,
  errors: Annotation<string[]>({
    default: () => [],
    reducer: (left, right) => [...left, ...right],
  }),
});

export type MemeGraphStateValue = (typeof MemeGraphState)['State'];
