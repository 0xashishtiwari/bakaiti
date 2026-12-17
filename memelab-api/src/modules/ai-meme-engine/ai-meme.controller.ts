import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppConfig } from '../../config/env';
import { body, params, query } from '../../middlewares/validate';
import type {
  GeneratedMemeRepository,
  MemeGenerationJobRepository,
  MemeIdeaRepository,
  TrendResearchRepository,
} from '../../types/domain';
import { AppError, NotFoundError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';
import type { AiMemeCoordinator } from './ai-meme.service';
import type {
  GeneratedIdInput,
  IdeaIdInput,
  JobIdInput,
  ListGeneratedInput,
  ListIdeasInput,
  ListJobsInput,
  NoteGeneratedInput,
  ReviewGeneratedInput,
} from './ai-meme.schema';
import type { MemePerformanceService } from './services/performance.service';
import type { MemePublishingService } from './services/publishing.service';
import type { TrendsService } from '../trends/trends.service';

export class AiMemeController {
  constructor(
    private readonly coordinator: AiMemeCoordinator,
    private readonly jobs: MemeGenerationJobRepository,
    private readonly config: AppConfig,
    private readonly ideas?: MemeIdeaRepository,
    private readonly research?: TrendResearchRepository,
    private readonly trends?: Pick<TrendsService, 'getCandidate'>,
    private readonly generated?: GeneratedMemeRepository,
    private readonly publisher?: MemePublishingService,
    private readonly performance?: MemePerformanceService,
  ) {}

  /** Queue a discovery run; execution is async (202 + job), never inline. */
  runDiscovery: RequestHandler = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const job = await this.coordinator.kick('MANUAL');
      return sendSuccess(res, 202, 'AI meme discovery run queued', { job });
    } catch (err) {
      return next(err);
    }
  };

  listJobs: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit } = query<ListJobsInput>(req);
      const jobs = await this.jobs.listRecent(limit ?? 20);
      return sendSuccess(res, 200, 'AI meme generation jobs retrieved successfully', { jobs });
    } catch (err) {
      return next(err);
    }
  };

  getJob: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = params<JobIdInput>(req);
      const job = await this.jobs.findById(id);
      if (!job) throw new NotFoundError('AI meme generation job not found');
      return sendSuccess(res, 200, 'AI meme generation job retrieved successfully', { job });
    } catch (err) {
      return next(err);
    }
  };

  getStatus: RequestHandler = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [countsByStatus, latest] = await Promise.all([
        this.jobs.countByStatus(),
        this.jobs.listRecent(1),
      ]);
      return sendSuccess(res, 200, 'AI meme engine status retrieved successfully', {
        enabled: this.config.aiMeme.enabled,
        autoPublish: this.config.aiMeme.autoPublish,
        running: this.coordinator.isRunning(),
        intervalMs: this.config.aiMeme.intervalMs,
        maxTrendsPerCycle: this.config.aiMeme.maxTrendsPerCycle,
        maxMemesPerCycle: this.config.aiMeme.maxMemesPerCycle,
        countsByStatus,
        latestJob: latest[0] ?? null,
      });
    } catch (err) {
      return next(err);
    }
  };

  /** Recent meme ideas (accepted + quality-rejected), newest first. */
  listIdeas: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.ideas) throw new NotFoundError('Meme ideas are not available');
      const { limit, status } = query<ListIdeasInput>(req);
      const ideas = await this.ideas.listRecent({ limit: limit ?? 20, status });
      return sendSuccess(res, 200, 'AI meme ideas retrieved successfully', { ideas });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * One idea with its full provenance chain: source trend + the verified
   * research record (evidence sources, qualification status, scores) that
   * produced it, so an admin can see why it exists and how it scored.
   */
  getIdea: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.ideas) throw new NotFoundError('Meme ideas are not available');
      const { id } = params<IdeaIdInput>(req);
      const idea = await this.ideas.findById(id);
      if (!idea) throw new NotFoundError('AI meme idea not found');
      const [trend, research] = await Promise.all([
        this.trends ? this.trends.getCandidate(idea.sourceTrendId).catch(() => null) : Promise.resolve(null),
        this.research ? this.research.findByCandidateId(idea.sourceTrendId) : Promise.resolve(null),
      ]);
      return sendSuccess(res, 200, 'AI meme idea retrieved successfully', { idea, trend, research });
    } catch (err) {
      return next(err);
    }
  };

  /** Recent generated memes (all statuses), newest first. */
  listGenerated: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated) throw new NotFoundError('Generated memes are not available');
      const { limit, status } = query<ListGeneratedInput>(req);
      const memes = await this.generated.listRecent({ limit: limit ?? 20, status });
      return sendSuccess(res, 200, 'AI generated memes retrieved successfully', { memes });
    } catch (err) {
      return next(err);
    }
  };

  /** One generated meme with its source idea, trend, and research record. */
  getGenerated: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated) throw new NotFoundError('Generated memes are not available');
      const { id } = params<GeneratedIdInput>(req);
      const meme = await this.generated.findById(id);
      if (!meme) throw new NotFoundError('AI generated meme not found');
      const [idea, trend, research, events] = await Promise.all([
        this.ideas ? this.ideas.findById(meme.ideaId) : Promise.resolve(null),
        this.trends ? this.trends.getCandidate(meme.sourceTrendId).catch(() => null) : Promise.resolve(null),
        this.research ? this.research.findByCandidateId(meme.sourceTrendId) : Promise.resolve(null),
        this.generated.listEvents(meme.id).catch(() => []),
      ]);
      return sendSuccess(res, 200, 'AI generated meme retrieved successfully', { meme, idea, trend, research, events });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Admin approval (Phase 5 lifecycle: PENDING_REVIEW → APPROVED).
   * Approval alone never publishes — publishing is a separate explicit
   * action. Idempotent: re-approving APPROVED/PUBLISHED returns unchanged;
   * REJECTED cannot be approved (409), FAILED cannot (409), PUBLISHING
   * is in flight (409). Every real transition writes an audit event.
   */
  approveGenerated: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated) throw new NotFoundError('Generated memes are not available');
      const { id } = params<GeneratedIdInput>(req);
      const meme = await this.generated.findById(id);
      if (!meme) throw new NotFoundError('AI generated meme not found');
      if (meme.status === 'APPROVED' || meme.status === 'PUBLISHED') {
        return sendSuccess(res, 200, 'AI generated meme already approved', { meme });
      }
      if (meme.status === 'REJECTED') {
        throw new AppError(409, 'A rejected generated meme cannot be approved');
      }
      if (meme.status === 'FAILED') {
        throw new AppError(409, 'A failed generated meme cannot be approved; regenerate via a new run');
      }
      if (meme.status === 'PUBLISHING') {
        throw new AppError(409, 'Publication already in progress for this meme');
      }
      const reason = body<ReviewGeneratedInput>(req)?.reason;
      const updated = await this.generated.updateReview(id, {
        status: 'APPROVED',
        reviewedBy: req.user?.id ?? null,
        reviewedAt: new Date(),
        reviewReason: reason ?? null,
      });
      await this.generated.recordEvent({
        generatedMemeId: id,
        actorId: req.user?.id ?? null,
        action: 'APPROVED',
        reason: reason ?? null,
      });
      return sendSuccess(res, 200, 'AI generated meme approved', { meme: updated });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Admin rejection (PENDING_REVIEW/APPROVED/FAILED → REJECTED; records
   * reviewer + reason + audit event; idempotent). A PUBLISHED meme is a
   * live post and cannot be rejected here (409); PUBLISHING is in flight.
   */
  rejectGenerated: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated) throw new NotFoundError('Generated memes are not available');
      const { id } = params<GeneratedIdInput>(req);
      const meme = await this.generated.findById(id);
      if (!meme) throw new NotFoundError('AI generated meme not found');
      if (meme.status === 'REJECTED') {
        return sendSuccess(res, 200, 'AI generated meme already rejected', { meme });
      }
      if (meme.status === 'PUBLISHED') {
        throw new AppError(409, 'A published meme cannot be rejected; remove the post instead');
      }
      if (meme.status === 'PUBLISHING') {
        throw new AppError(409, 'Publication already in progress for this meme');
      }
      const reason = body<ReviewGeneratedInput>(req)?.reason;
      const updated = await this.generated.updateReview(id, {
        status: 'REJECTED',
        reviewedBy: req.user?.id ?? null,
        reviewedAt: new Date(),
        reviewReason: reason ?? null,
      });
      await this.generated.recordEvent({
        generatedMemeId: id,
        actorId: req.user?.id ?? null,
        action: 'REJECTED',
        reason: reason ?? null,
      });
      return sendSuccess(res, 200, 'AI generated meme rejected', { meme: updated });
    } catch (err) {
      return next(err);
    }
  };

  /** Internal reviewer note (audit event only; never changes status). */
  addGeneratedNote: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated) throw new NotFoundError('Generated memes are not available');
      const { id } = params<GeneratedIdInput>(req);
      const meme = await this.generated.findById(id);
      if (!meme) throw new NotFoundError('AI generated meme not found');
      const { note } = body<NoteGeneratedInput>(req);
      const event = await this.generated.recordEvent({
        generatedMemeId: id,
        actorId: req.user?.id ?? null,
        action: 'NOTE',
        reason: note,
      });
      return sendSuccess(res, 201, 'Reviewer note added', { event });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Explicit publish action (Phase 5): APPROVED → PUBLISHED via the
   * canonical PostsService sequence. Idempotent — re-publishing returns
   * the existing post. The publishing service owns rights re-validation,
   * the atomic claim, and compensation on failure.
   */
  publishGenerated: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated || !this.publisher) {
        throw new NotFoundError('Publishing is not available');
      }
      const { id } = params<GeneratedIdInput>(req);
      const result = await this.publisher.publish(id, req.user?.id ?? null);
      return sendSuccess(
        res,
        result.alreadyPublished ? 200 : 201,
        result.alreadyPublished ? 'AI generated meme already published' : 'AI generated meme published',
        { meme: result.meme, post: result.post },
      );
    } catch (err) {
      return next(err);
    }
  };

  /** Capture fresh hourly performance snapshots for all published AI memes. */
  collectPerformance: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.performance) throw new NotFoundError('Performance tracking is not available');
      const result = await this.performance.collect(new Date());
      return sendSuccess(res, 201, 'Performance snapshots collected', { ...result, windowStart: result.windowStart.toISOString() });
    } catch (err) {
      return next(err);
    }
  };

  /** Aggregated dashboard: latest snapshot per post, grouped by dimension. */
  getPerformanceDashboard: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.performance) throw new NotFoundError('Performance tracking is not available');
      const dashboard = await this.performance.getDashboard();
      return sendSuccess(res, 200, 'AI meme performance retrieved successfully', { dashboard });
    } catch (err) {
      return next(err);
    }
  };

  /** Snapshot history for one generated meme (empty until first collection). */
  getGeneratedPerformance: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!this.generated || !this.performance) throw new NotFoundError('Performance tracking is not available');
      const { id } = params<GeneratedIdInput>(req);
      const meme = await this.generated.findById(id);
      if (!meme) throw new NotFoundError('AI generated meme not found');
      const snapshots = await this.performance.listForGeneratedMeme(id);
      return sendSuccess(res, 200, 'AI meme performance history retrieved successfully', { meme, snapshots });
    } catch (err) {
      return next(err);
    }
  };
}
