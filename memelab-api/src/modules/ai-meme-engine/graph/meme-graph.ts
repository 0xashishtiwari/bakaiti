import { END, START, StateGraph } from '@langchain/langgraph';
import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import type { CloudinaryService } from '../../../services/cloudinary.service';
import type { GeneratedMemeRepository, MemeIdeaRepository, TrendResearchRepository } from '../../../types/domain';
import type { MemeGenerationService } from '../services/generation.service';
import type { MemeIdeationService } from '../services/ideation.service';
import type { TrendResearchService } from '../services/research.service';
import { MemeGraphState } from './meme-state';
import {
  createDiscoveryNode,
  dedupeNode,
  normalizationNode,
  type AiMemeGraphDeps,
} from './nodes';
import { createGenerationNode } from './nodes/generation.node';
import { createIdeationNode } from './nodes/ideation.node';
import { createResearchNode } from './nodes/research.node';
import { createScoringNode } from './nodes/scoring.node';
import { createVerificationNode } from './nodes/verification.node';

export type AiMemeGraphDepsFull = AiMemeGraphDeps & {
  research: TrendResearchService;
  researchRepo: TrendResearchRepository;
  searchBudgetPerRun: number;
  opportunityThreshold: number;
  ideation: MemeIdeationService;
  ideaRepo: MemeIdeaRepository;
  conceptsPerTrend: number;
  ideaQualityThreshold: number;
  generation: MemeGenerationService;
  generatedRepo: GeneratedMemeRepository;
  cloudinary: CloudinaryService;
  maxMemesPerCycle: number;
  /** Phase 6: optional performance-informed ideation guidance. */
  performanceGuidance?: () => Promise<string | null>;
};

export type AiMemeNodeName =
  | 'discovery'
  | 'normalization'
  | 'dedupe'
  | 'research'
  | 'verification'
  | 'scoring'
  | 'ideation'
  | 'generation';

export interface BuildAiMemeGraphOptions {
  checkpointer?: BaseCheckpointSaver;
  /** Test-only: pause before named nodes to prove checkpoint resume. */
  interruptBefore?: AiMemeNodeName[];
}

/**
 * Phase 1–4 graph:
 * discovery → normalization → dedupe → research → verification → scoring →
 * ideation → generation → END. Generation persists PENDING_REVIEW memes only;
 * admin approval and publishing are Phase 5 routes, not graph nodes yet.
 */
export function buildAiMemeGraph(
  deps: AiMemeGraphDepsFull,
  options: BuildAiMemeGraphOptions = {},
) {
  const graph = new StateGraph(MemeGraphState)
    .addNode('discovery', createDiscoveryNode(deps))
    .addNode('normalization', normalizationNode)
    .addNode('dedupe', dedupeNode)
    .addNode(
      'research',
      createResearchNode({
        research: deps.research,
        repo: deps.researchRepo,
        searchBudgetPerRun: deps.searchBudgetPerRun,
        logger: deps.logger,
      }),
    )
    .addNode(
      'verification',
      createVerificationNode({ repo: deps.researchRepo, logger: deps.logger }),
    )
    .addNode(
      'scoring',
      createScoringNode({
        repo: deps.researchRepo,
        opportunityThreshold: deps.opportunityThreshold,
        logger: deps.logger,
      }),
    )
    .addNode(
      'ideation',
      createIdeationNode({
        ideation: deps.ideation,
        researchRepo: deps.researchRepo,
        ideaRepo: deps.ideaRepo,
        conceptsPerTrend: deps.conceptsPerTrend,
        qualityThreshold: deps.ideaQualityThreshold,
        logger: deps.logger,
        performanceGuidance: deps.performanceGuidance,
      }),
    )
    .addNode(
      'generation',
      createGenerationNode({
        generation: deps.generation,
        generatedRepo: deps.generatedRepo,
        ideaRepo: deps.ideaRepo,
        researchRepo: deps.researchRepo,
        cloudinary: deps.cloudinary,
        maxMemesPerCycle: deps.maxMemesPerCycle,
        logger: deps.logger,
      }),
    )
    .addEdge(START, 'discovery')
    .addEdge('discovery', 'normalization')
    .addEdge('normalization', 'dedupe')
    .addEdge('dedupe', 'research')
    .addEdge('research', 'verification')
    .addEdge('verification', 'scoring')
    .addEdge('scoring', 'ideation')
    .addEdge('ideation', 'generation')
    .addEdge('generation', END);

  return graph.compile({
    checkpointer: options.checkpointer,
    interruptBefore: options.interruptBefore,
  });
}
