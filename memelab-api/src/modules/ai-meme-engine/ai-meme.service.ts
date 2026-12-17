import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { CloudinaryService } from '../../services/cloudinary.service';
import type {
  GeneratedMemeRepository,
  MemeGenerationJobRecord,
  MemeGenerationJobRepository,
  MemeIdeaRepository,
  MemePerformanceRepository,
  TemplateRepository,
  TrendResearchRepository,
} from '../../types/domain';
import { GeminiResearchProvider } from './providers/llm/gemini.provider';
import { GroqProvider } from './providers/llm/groq.provider';
import type { IdeationProvider, LlmProvider } from './providers/llm/llm.interface';
import { MemeGenerationService } from './services/generation.service';
import { MemePerformanceService } from './services/performance.service';
import { MemeIdeationService } from './services/ideation.service';
import { TrendResearchService } from './services/research.service';
import { TavilyWebExtractClient } from './tools/web-extract.tool';
import { NewsSearch } from './tools/news-search.tool';
import { TavilyWebSearchClient } from './tools/web-search.tool';
import { buildAiMemeGraph } from './graph/meme-graph';
import type { QueueCandidateInput } from './graph/nodes';
import { AppError } from '../../utils/errors';
import type { TrendsService } from '../trends/trends.service';

/** Counters a runner reports back for persistence on the job row. */
export interface AiMemeRunResult {
  discovered: number;
  created: number;
  updated: number;
  expired: number;
  candidates: number;
  duplicates: number;
  researched: number;
  ideasGenerated: number;
  ideasAccepted: number;
  ideasRejected: number;
  inputTokens: number;
  outputTokens: number;
  generated: number;
  published: number;
  rejected: number;
  searchCalls: number;
  llmCalls: number;
  imageCalls: number;
  estCostUsd: number;
  /** Actionable per-node failure reasons (persisted truncated on the job row). */
  errors?: string[];
}

export type AiMemeRunner = (
  job: MemeGenerationJobRecord,
) => Promise<Partial<AiMemeRunResult>>;

const LOCK_TTL_MS = 10 * 60 * 1000;
/** Extend the claim lock while a run is in flight so long research runs
 *  (discovery + per-candidate LLM calls can exceed the TTL) are never
 *  mistaken for abandoned work by another tick/replica. */
const LOCK_HEARTBEAT_MS = 120_000;

/**
 * Single-flight coordinator: jobs are claimed in Postgres (atomic
 * conditional update on the lock columns), so overlapping scheduler
 * ticks, manual triggers, or even a second replica can never run the
 * same job twice. Within one process an in-memory flag additionally
 * serializes processing; the DB claim is the real lock.
 */
export class AiMemeCoordinator {
  private runningInProcess = false;

  constructor(
    private readonly jobs: MemeGenerationJobRepository,
    private readonly logger: Logger,
    private readonly runner: AiMemeRunner,
    private readonly instanceId: string = `api-${process.pid}`,
    private readonly heartbeatMs: number = LOCK_HEARTBEAT_MS,
    /** Daily job-creation cap (0 = unlimited); gates manual + scheduled kicks. */
    private readonly maxRunsPerDay: number = 0,
  ) {}

  private async enforceDailyCap(): Promise<void> {
    if (this.maxRunsPerDay <= 0) return;
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const createdToday = await this.jobs.countCreatedSince(dayStart);
    if (createdToday >= this.maxRunsPerDay) {
      throw new AppError(
        429,
        `Daily AI meme run cap reached (${createdToday}/${this.maxRunsPerDay}); try again tomorrow (UTC)`,
      );
    }
  }

  isRunning(): boolean {
    return this.runningInProcess;
  }

  /** Queue a new job and start draining (fire-and-forget for HTTP). */
  async kick(trigger: string): Promise<MemeGenerationJobRecord> {
    await this.enforceDailyCap();
    const job = await this.jobs.create({ trigger });
    void this.processNext();
    return job;
  }

  /** Scheduler tick: reuse an active job if one exists, else queue a run. */
  async tickScheduled(): Promise<MemeGenerationJobRecord | null> {
    const active = await this.jobs.findActive();
    if (active) {
      void this.processNext();
      return active;
    }
    return this.kick('SCHEDULED');
  }

  async processNext(): Promise<void> {
    if (this.runningInProcess) return;
    const job = await this.jobs.claimNext(
      this.instanceId,
      new Date(Date.now() + LOCK_TTL_MS),
      new Date(),
    );
    if (!job) return;

    this.runningInProcess = true;
    // A claimed job whose startedAt predates this claim is a reclaim of an
    // abandoned (expired-lock) run, e.g. after a process restart.
    const recovered = job.startedAt !== null && job.startedAt.getTime() < Date.now() - 1000;
    this.logger.info(
      { jobId: job.id, trigger: job.trigger, recovered, startedAt: job.startedAt },
      recovered ? 'AI meme job recovered from expired lock' : 'AI meme job claimed',
    );
    const heartbeat = setInterval(() => {
      void this.jobs
        .update(job.id, {
          lockedBy: this.instanceId,
          lockExpiresAt: new Date(Date.now() + LOCK_TTL_MS),
        })
        .catch((err) => this.logger.warn({ err, jobId: job.id }, 'AI meme job lock heartbeat failed'));
    }, this.heartbeatMs);
    heartbeat.unref();
    try {
      const result = await this.runner(job);
      clearInterval(heartbeat);
      const { errors, ...counters } = result;
      this.logger.info({ jobId: job.id, trigger: job.trigger, recovered, ...counters }, 'AI meme job completed');
      await this.jobs.update(job.id, {
        status: 'COMPLETED',
        ...counters,
        // Persist actionable per-node failure reasons even on success.
        error: errors && errors.length > 0 ? errors.slice(-5).join(' | ').slice(0, 1000) : null,
        lockedBy: null,
        lockExpiresAt: null,
        finishedAt: new Date(),
      });
    } catch (err) {
      clearInterval(heartbeat);
      const message =
        err instanceof Error ? err.message : 'AI meme generation job failed';
      this.logger.error({ err, jobId: job.id }, 'AI meme generation job failed');
      await this.jobs
        .update(job.id, {
          status: 'FAILED',
          error: message.slice(0, 1000),
          lockedBy: null,
          lockExpiresAt: null,
          finishedAt: new Date(),
        })
        .catch(() => undefined);
    } finally {
      this.runningInProcess = false;
      // Drain anything queued while this run was in flight.
      void this.processNext();
    }
  }
}

export interface ProviderInstances {
  groq: LlmProvider | null;
  gemini: LlmProvider | null;
}

/**
 * Provider selection for research synthesis and ideation (Phase 3 primary =
 * Groq for both when keyed):
 * - pref=groq   → Groq only (null + warn if unkeyed)
 * - pref=gemini → Gemini only
 * - auto (default) → Groq when GROQ_API_KEY is set, else Gemini, else null
 * Research uses AI_LLM_PROVIDER; ideation uses AI_IDEATION_PROVIDER.
 */
export function resolveIdeationProvider(
  config: AppConfig,
  providers: ProviderInstances,
  logger: Logger,
): IdeationProvider | null {
  const pref = config.aiMeme.ideationProvider;
  if (pref === 'groq' || pref === 'auto') {
    if (providers.groq) {
      logger.info({ provider: providers.groq.id, model: providers.groq.model }, 'AI meme ideation provider selected');
      return providers.groq;
    }
    if (pref === 'groq') {
      logger.warn('AI_IDEATION_PROVIDER=groq but GROQ_API_KEY is not set; ideation disabled');
      return null;
    }
  }
  if (providers.gemini) {
    logger.info({ provider: providers.gemini.id, model: providers.gemini.model }, 'AI meme ideation provider selected');
  } else {
    logger.warn('No ideation provider configured (no GROQ_API_KEY/GEMINI_API_KEY); ideation disabled');
  }
  return providers.gemini;
}

export function resolveResearchProvider(
  config: AppConfig,
  providers: ProviderInstances,
  logger: Logger,
): LlmProvider | null {
  const pref = config.aiMeme.llmProvider;
  if (pref === 'groq' || pref === 'auto') {
    if (providers.groq) {
      logger.info({ provider: providers.groq.id, model: providers.groq.model }, 'AI meme research provider selected');
      return providers.groq;
    }
    if (pref === 'groq') {
      logger.warn('AI_LLM_PROVIDER=groq but GROQ_API_KEY is not set; research synthesis disabled (heuristic fallback)');
      return null;
    }
  }
  if (providers.gemini) {
    logger.info({ provider: providers.gemini.id, model: providers.gemini.model }, 'AI meme research provider selected');
  } else {
    logger.warn('No research provider configured (no GROQ_API_KEY/GEMINI_API_KEY); heuristic fallback only');
  }
  return providers.gemini;
}

export interface DefaultRunnerDeps {
  trends: Pick<TrendsService, 'runDiscovery' | 'listCandidates'>;
  researchRepo: TrendResearchRepository;
  ideaRepo: MemeIdeaRepository;
  generatedRepo: GeneratedMemeRepository;
  templates: Pick<TemplateRepository, 'list'>;
  cloudinary: CloudinaryService;
  /** Phase 6: snapshot repo used only to read aggregates for prompt guidance. */
  memePerformance?: MemePerformanceRepository;
  config: AppConfig;
  logger: Logger;
}

/**
 * Production runner: lazily builds the LangGraph graph backed by the
 * PostgreSQL checkpointer (tables created by saver.setup() on first run)
 * and invokes it with thread_id = job id, so an interrupted run can be
 * resumed from its last checkpoint.
 */
export function createDefaultAiMemeRunner(deps: DefaultRunnerDeps): AiMemeRunner {
  let graphPromise: Promise<ReturnType<typeof buildAiMemeGraph>> | null = null;

  const listQueueCandidates = async (limit: number): Promise<QueueCandidateInput[]> => {
    const awaiting = await deps.trends.listCandidates({
      status: 'AWAITING_REVIEW',
      page: 1,
      limit,
    });
    let items = awaiting.candidates;
    if (items.length < limit) {
      const discovered = await deps.trends.listCandidates({
        status: 'DISCOVERED',
        page: 1,
        limit: limit - items.length,
      });
      items = [...items, ...discovered.candidates];
    }
    return items.map((c) => ({
      id: c.id,
      name: c.name,
      category: c.category,
      region: c.region,
      source: c.source,
      trendScore: c.trendScore,
      status: c.status,
      description: c.description,
      confidence: c.confidence,
      sourceUrl: c.sourceUrl,
    }));
  };

  const getGraph = () => {
    graphPromise ??= (async () => {
      const saver = PostgresSaver.fromConnString(deps.config.databaseUrl);
      await saver.setup();

      const tavilyKey = deps.config.aiMeme.tavilyApiKey;
      const searchClient = tavilyKey ? new TavilyWebSearchClient(tavilyKey) : null;
      // Provider instances shared by research + ideation selection.
      const providers: ProviderInstances = {
        groq: deps.config.aiMeme.groqApiKey
          ? new GroqProvider(deps.config.aiMeme.groqApiKey, deps.config.aiMeme.groqModel)
          : null,
        gemini: deps.config.aiMeme.geminiApiKey
          ? new GeminiResearchProvider(deps.config.aiMeme.geminiApiKey, deps.config.aiMeme.llmModel)
          : null,
      };
      const research = new TrendResearchService({
        search: searchClient,
        extract: tavilyKey ? new TavilyWebExtractClient(tavilyKey) : null,
        news: searchClient ? new NewsSearch(searchClient) : null,
        llm: resolveResearchProvider(deps.config, providers, deps.logger),
        logger: deps.logger,
      });
      const ideation = new MemeIdeationService({
        llm: resolveIdeationProvider(deps.config, providers, deps.logger),
        logger: deps.logger,
      });
      const generation = new MemeGenerationService({
        templates: deps.templates,
        logger: deps.logger,
      });
      // Phase 6 feedback loop (read-only): aggregates over published-meme
      // snapshots inform ideation prompts. Acceptance scoring unchanged.
      const performanceGuidance = deps.memePerformance
        ? () =>
            new MemePerformanceService({ snapshots: deps.memePerformance!, logger: deps.logger }).getGuidance()
        : undefined;

      return buildAiMemeGraph(
        {
          runDiscovery: () => deps.trends.runDiscovery(),
          listQueueCandidates,
          maxTrendsPerCycle: deps.config.aiMeme.maxTrendsPerCycle,
          research,
          researchRepo: deps.researchRepo,
          searchBudgetPerRun: deps.config.aiMeme.searchBudgetPerRun,
          opportunityThreshold: deps.config.aiMeme.opportunityThreshold,
          ideation,
          ideaRepo: deps.ideaRepo,
          conceptsPerTrend: deps.config.aiMeme.conceptsPerTrend,
          ideaQualityThreshold: deps.config.aiMeme.ideaQualityThreshold,
          generation,
          generatedRepo: deps.generatedRepo,
          cloudinary: deps.cloudinary,
          maxMemesPerCycle: deps.config.aiMeme.maxMemesPerCycle,
          performanceGuidance,
          logger: deps.logger,
        },
        { checkpointer: saver },
      );
    })();
    return graphPromise;
  };

  return async (job) => {
    const graph = await getGraph();
    const cfg = { configurable: { thread_id: job.id } };
    // Recovery: a reclaimed job may have a mid-graph checkpoint (process
    // died between nodes). Resume it instead of re-running completed
    // nodes; finished nodes' DB writes are upserts, so even a fresh
    // restart on the same thread cannot create duplicates. A thread
    // with no pending node (or a checkpoint from an older topology)
    // falls back to a fresh invoke.
    let final: Awaited<ReturnType<typeof graph.invoke>> | null = null;
    try {
      const snapshot = await graph.getState(cfg);
      if (snapshot && Array.isArray(snapshot.next) && snapshot.next.length > 0) {
        deps.logger.info({ jobId: job.id, next: snapshot.next }, 'AI meme job resuming from checkpoint');
        final = await graph.invoke(null, cfg);
      }
    } catch (err) {
      deps.logger.warn({ err, jobId: job.id }, 'AI meme checkpoint resume failed; restarting job fresh');
    }
    final ??= await graph.invoke({ jobId: job.id, trigger: job.trigger, errors: [] }, cfg);
    return {
      discovered: final.discovered,
      created: final.created,
      updated: final.updated,
      expired: final.expired,
      candidates: final.queue.length,
      duplicates: final.duplicates,
      researched: final.researched,
      ideasGenerated: final.ideasGenerated,
      ideasAccepted: final.ideasAccepted,
      ideasRejected: final.ideasRejected,
      inputTokens: final.inputTokens,
      outputTokens: final.outputTokens,
      generated: final.generated,
      imageCalls: final.imageCalls,
      rejected: final.rejected,
      searchCalls: final.searchCalls,
      llmCalls: final.llmCalls + final.ideationCalls,
      errors: final.errors.slice(-5),
    };
  };
}
