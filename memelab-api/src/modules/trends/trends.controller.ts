import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Logger } from 'pino';
import { body, params, query } from '../../middlewares/validate';
import { sendSuccess } from '../../utils/response';
import type { ApproveTrendInput, ListCandidatesInput } from './trends.schema';
import type { TrendsService } from './trends.service';

export class TrendsController {
  private discoverInFlight: Promise<unknown> | null = null;

  constructor(
    private readonly service: TrendsService,
    private readonly logger?: Logger,
  ) {}

  listCandidates: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await this.service.listCandidates(query<ListCandidatesInput>(req));
      return sendSuccess(res, 200, 'Trend candidates retrieved successfully', result);
    } catch (err) {
      return next(err);
    }
  };

  getCandidate: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { trendId } = params<{ trendId: string }>(req);
      const candidate = await this.service.getCandidate(trendId);
      return sendSuccess(res, 200, 'Trend candidate retrieved successfully', { candidate });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Async manual trigger: a full discovery pass can take minutes (source
   * retries), so it must not hold the HTTP request open (the web client's
   * 30s timeout would fire long before completion). Returns 202; results
   * land in TrendCandidate and appear on the next list fetch. Concurrent
   * manual triggers collapse into the in-flight run.
   */
  discover: RequestHandler = async (_req: Request, res: Response, _next: NextFunction) => {
    const startedAt = new Date().toISOString();
    if (this.discoverInFlight) {
      return sendSuccess(res, 202, 'Trend discovery already running', {
        startedAt,
        status: 'already_running',
      });
    }
    const run = this.service
      .runDiscovery()
      .then((summary) => {
        this.logger?.info(
          { sources: summary.sources.map((s) => `${s.source}:${s.ok ? 'ok' : 'failed'}+${s.created}~${s.updated}`), expired: summary.expired },
          'Manual trend discovery complete',
        );
        return summary;
      })
      .catch((err) => {
        this.logger?.error({ err }, 'Manual trend discovery failed');
        throw err;
      })
      .finally(() => {
        this.discoverInFlight = null;
      });
    this.discoverInFlight = run;
    // Errors are logged above; swallow the floating rejection here.
    void run.catch(() => undefined);
    return sendSuccess(res, 202, 'Trend discovery started', { startedAt, status: 'started' });
  };

  approve: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { trendId } = params<{ trendId: string }>(req);
      const template = await this.service.approve(trendId, body<ApproveTrendInput>(req) ?? {});
      return sendSuccess(res, 201, 'Trend approved and template published', { template });
    } catch (err) {
      return next(err);
    }
  };

  reject: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { trendId } = params<{ trendId: string }>(req);
      const candidate = await this.service.reject(trendId);
      return sendSuccess(res, 200, 'Trend candidate rejected', { candidate });
    } catch (err) {
      return next(err);
    }
  };

  listTopics: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { limit } = query<{ limit: number }>(req);
      const topics = await this.service.listPublicTopics(limit ?? 10);
      return sendSuccess(res, 200, 'Trending topics retrieved successfully', { topics });
    } catch (err) {
      return next(err);
    }
  };
}
