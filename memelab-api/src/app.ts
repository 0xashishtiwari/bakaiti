import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import type { Logger } from 'pino';
import swaggerUi from 'swagger-ui-express';
import { createCorsOptions } from './config/cors';
import { config as defaultConfig, loadConfig, type AppConfig } from './config/env';
import { getSwaggerSpec } from './config/swagger';
import { prisma } from './database/prisma';
import { createCsrfProtection } from './middlewares/csrf';
import { createErrorHandler } from './middlewares/error-handler';
import { notFoundHandler } from './middlewares/not-found';
import { createAuthRateLimiter, createGlobalRateLimiter } from './middlewares/rate-limiter';
import { AuthController } from './modules/auth/auth.controller';
import { createAuthRouter } from './modules/auth/auth.routes';
import { AuthService } from './modules/auth/auth.service';
import { CommentsController } from './modules/comments/comments.controller';
import { PrismaCommentRepository } from './modules/comments/comments.repository';
import { createCommentsRouter } from './modules/comments/comments.routes';
import { CommentsService } from './modules/comments/comments.service';
import { LikesController } from './modules/likes/likes.controller';
import { PrismaLikeRepository } from './modules/likes/likes.repository';
import { createLikesRouter } from './modules/likes/likes.routes';
import { LikesService } from './modules/likes/likes.service';
import { PostsController } from './modules/posts/posts.controller';
import { PrismaPostRepository } from './modules/posts/posts.repository';
import { createPostsRouter } from './modules/posts/posts.routes';
import { PostsService } from './modules/posts/posts.service';
import { TemplatesController } from './modules/templates/templates.controller';
import { PrismaTemplateRepository } from './modules/templates/templates.repository';
import { createTemplatesRouter } from './modules/templates/templates.routes';
import { TemplatesService } from './modules/templates/templates.service';
import { TrendingController } from './modules/trending/trending.controller';
import { createTrendingRouter } from './modules/trending/trending.routes';
import { TrendingService } from './modules/trending/trending.service';
import { startTrendScheduler } from './modules/trends/scheduler';
import { TrendsController } from './modules/trends/trends.controller';
import { PrismaTrendRepository } from './modules/trends/trends.repository';
import { createAdminTrendsRouter, createPublicTrendsRouter } from './modules/trends/trends.routes';
import { TrendsService } from './modules/trends/trends.service';
import { UsersController } from './modules/users/users.controller';
import { PrismaUserRepository } from './modules/users/users.repository';
import { createUsersRouter } from './modules/users/users.routes';
import { UsersService } from './modules/users/users.service';
import {
  CloudinaryStorageService,
  type CloudinaryService,
} from './services/cloudinary.service';
import type {
  CommentRepository,
  LikeRepository,
  PostRepository,
  TemplateRepository,
  UserRepository,
} from './types/domain';
import { createLogger } from './utils/logger';
import { AiMemeController } from './modules/ai-meme-engine/ai-meme.controller';
import {
  PrismaGeneratedMemeRepository,
  PrismaMemeGenerationJobRepository,
  PrismaMemeIdeaRepository,
  PrismaMemePerformanceRepository,
  PrismaTrendResearchRepository,
} from './modules/ai-meme-engine/ai-meme.repository';
import { createAiMemeRouter } from './modules/ai-meme-engine/ai-meme.routes';
import { startAiMemeScheduler } from './modules/ai-meme-engine/ai-meme.scheduler';
import {
  AiMemeCoordinator,
  createDefaultAiMemeRunner,
  type AiMemeRunner,
} from './modules/ai-meme-engine/ai-meme.service';
import { MemePerformanceService } from './modules/ai-meme-engine/services/performance.service';
import { MemePublishingService } from './modules/ai-meme-engine/services/publishing.service';
import type {
  GeneratedMemeRepository,
  MemeGenerationJobRepository,
  MemeIdeaRepository,
  MemePerformanceRepository,
  TrendResearchRepository,
} from './types/domain';

export interface AppDependencies {
  users: UserRepository;
  posts: PostRepository;
  likes: LikeRepository;
  comments: CommentRepository;
  templates: TemplateRepository;
  cloudinary: CloudinaryService;
  aiMemeJobs: MemeGenerationJobRepository;
  trendResearch: TrendResearchRepository;
  memeIdeas: MemeIdeaRepository;
  generatedMemes: GeneratedMemeRepository;
  memePerformance: MemePerformanceRepository;
  /** Test seam: replaces the LangGraph runner in unit/integration tests. */
  aiMemeRunner?: AiMemeRunner;
  now?: () => Date;
}

export interface CreateAppOptions {
  config?: AppConfig;
  logger?: Logger;
}

export function createDefaultDependencies(config: AppConfig, logger: Logger): AppDependencies {
  return {
    users: new PrismaUserRepository(prisma),
    posts: new PrismaPostRepository(prisma),
    likes: new PrismaLikeRepository(prisma),
    comments: new PrismaCommentRepository(prisma),
    templates: new PrismaTemplateRepository(prisma),
    cloudinary: new CloudinaryStorageService(config, logger),
    aiMemeJobs: new PrismaMemeGenerationJobRepository(prisma),
    trendResearch: new PrismaTrendResearchRepository(prisma),
    memeIdeas: new PrismaMemeIdeaRepository(prisma),
    generatedMemes: new PrismaGeneratedMemeRepository(prisma),
    memePerformance: new PrismaMemePerformanceRepository(prisma),
  };
}

/** Retained AI-meme scheduler stop handle (wired into server shutdown). */
let aiMemeSchedulerStop: (() => void) | null = null;

/** Stop the AI meme scheduler timers. Safe to call when never started. */
export function stopAiMemeScheduler(): void {
  try {
    aiMemeSchedulerStop?.();
  } catch {
    // Shutdown must never fail because a timer handle misbehaved.
  }
  aiMemeSchedulerStop = null;
}

/** Retained trends scheduler stop handle (wired into server shutdown). */
let trendSchedulerStop: (() => void) | null = null;

/** Stop the trends discovery scheduler timers. Safe when never started. */
export function stopTrendScheduler(): void {
  try {
    trendSchedulerStop?.();
  } catch {
    // Shutdown must never fail because a timer handle misbehaved.
  }
  trendSchedulerStop = null;
}

export function createApp(deps: AppDependencies, options: CreateAppOptions = {}): Express {
  const config: AppConfig = options.config ?? loadConfig();
  const logger: Logger = options.logger ?? createLogger(config);
  const authLimiter = createAuthRateLimiter(config);

  const app = express();
  app.disable('x-powered-by');
  // Render terminates TLS in front of the app; trust the first proxy hop
  // so rate limiting sees real client IPs in production.
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use(cors(createCorsOptions(config)));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/api/v1/health' },
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(createCsrfProtection(config));
  app.use(createGlobalRateLimiter(config));

  const health = (_req: express.Request, res: express.Response) => {
    res.status(200).json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    });
  };
  app.get('/health', health);

  // ---- Services -----------------------------------------------------
  const authService = new AuthService(deps.users, config);
  const usersService = new UsersService(deps.users, deps.posts, deps.likes);
  const postsService = new PostsService(deps.posts, deps.likes, deps.cloudinary, logger);
  const likesService = new LikesService(deps.likes, deps.posts);
  const commentsService = new CommentsService(deps.comments, deps.posts);
  const templatesService = new TemplatesService(deps.templates);
  const trendingService = new TrendingService(
    deps.posts,
    deps.likes,
    config.trendingWindowDays,
    deps.now,
  );
  const trendsService = new TrendsService(
    prisma,
    new PrismaTrendRepository(prisma),
    deps.cloudinary,
    config,
    logger,
  );
  const aiMemeCoordinator = new AiMemeCoordinator(
    deps.aiMemeJobs,
    logger,
    deps.aiMemeRunner ??
      createDefaultAiMemeRunner({
        trends: trendsService,
        researchRepo: deps.trendResearch,
        ideaRepo: deps.memeIdeas,
        generatedRepo: deps.generatedMemes,
        templates: deps.templates,
        cloudinary: deps.cloudinary,
        memePerformance: deps.memePerformance,
        config,
        logger,
      }),
    undefined,
    undefined,
    config.aiMeme.maxRunsPerDay,
  );
  const memePublisher = new MemePublishingService({
    generatedRepo: deps.generatedMemes,
    ideaRepo: deps.memeIdeas,
    users: deps.users,
    posts: postsService,
    logger,
  });
  const memePerformanceService = new MemePerformanceService({
    snapshots: deps.memePerformance,
    generated: deps.generatedMemes,
    ideas: deps.memeIdeas,
    research: deps.trendResearch,
    likes: deps.likes,
    comments: deps.comments,
    logger,
  });
  const aiMemeController = new AiMemeController(
    aiMemeCoordinator,
    deps.aiMemeJobs,
    config,
    deps.memeIdeas,
    deps.trendResearch,
    trendsService,
    deps.generatedMemes,
    memePublisher,
    memePerformanceService,
  );

  // ---- API v1 -------------------------------------------------------
  const api = Router();
  api.get('/health', health);
  api.use('/auth', createAuthRouter(new AuthController(authService, config), config, authLimiter));
  api.use('/users', createUsersRouter(new UsersController(usersService), config));
  api.use('/posts', createPostsRouter(new PostsController(postsService), config));
  api.use('/posts', createLikesRouter(new LikesController(likesService), config));
  // Comments router owns both /posts/:postId/comments and /comments/:commentId
  api.use('/', createCommentsRouter(new CommentsController(commentsService), config));
  api.use('/templates', createTemplatesRouter(new TemplatesController(templatesService)));
  api.use('/trending', createTrendingRouter(new TrendingController(trendingService), config));
  const trendsController = new TrendsController(trendsService, logger);
  api.use('/trends', createPublicTrendsRouter(trendsController));
  api.use('/admin/trends', createAdminTrendsRouter(trendsController, config, deps.users));
  api.use('/admin/ai-memes', createAiMemeRouter(aiMemeController, config, deps.users));

  app.use('/api/v1', api);

  // Background trend discovery (no-op unless TREND_DISCOVERY_ENABLED=true).
  // Kept separate from request handling; timers are unref'd for tests.
  // The stop handle is retained and wired into graceful shutdown.
  const trendHandle = startTrendScheduler(trendsService, config, logger);
  trendSchedulerStop = trendHandle ? trendHandle.stop : null;

  // AI meme engine scheduler (no-op unless AI_MEME_ENABLED=true). Unlike
  // the trends scheduler above, the stop handle is retained and wired
  // into graceful shutdown via stopAiMemeScheduler().
  const aiMemeHandle = startAiMemeScheduler(aiMemeCoordinator, config, logger);
  aiMemeSchedulerStop = aiMemeHandle ? aiMemeHandle.stop : null;

  // ---- Swagger UI -----------------------------------------------------
  try {
    const spec = getSwaggerSpec();
    app.get('/api/docs.json', (_req, res) => {
      res.json(spec);
    });
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
  } catch (err) {
    logger.warn({ err }, 'Failed to initialise Swagger docs');
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}

/** Default application instance used by the production server. */
export const app: Express = createApp(
  createDefaultDependencies(defaultConfig, createLogger(defaultConfig)),
  { config: defaultConfig },
);
export { defaultConfig as config };
