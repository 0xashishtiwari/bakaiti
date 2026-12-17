import { z } from 'zod';

export type CookieSameSite = 'lax' | 'strict' | 'none';

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  /** Explicit list of trusted frontend origins (no wildcard). */
  frontendOrigins: string[];
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
  databaseUrl: string;
  cloudinary: {
    cloudName: string;
    apiKey: string;
    apiSecret: string;
    folder: string;
  };
  maxImageSizeMb: number;
  cookie: {
    name: string;
    secure: boolean;
    sameSite: CookieSameSite;
  };
  rateLimits: {
    globalMax: number;
    authMax: number;
    windowMs: number;
  };
  trendingWindowDays: number;
  logLevel: string;
  /** Emails allowed to use admin endpoints (comma-separated ADMIN_EMAILS). */
  adminEmails: string[];
  trendDiscovery: {
    enabled: boolean;
    intervalMs: number;
    initialDelayMs: number;
    timeoutMs: number;
    redditClientId: string;
    redditClientSecret: string;
    redditUserAgent: string;
    xBearerToken: string;
  };
  /** AI meme engine (LangGraph). Discovery-only until Phase 2+ enables research. */
  aiMeme: {
    enabled: boolean;
    intervalMs: number;
    initialDelayMs: number;
    maxTrendsPerCycle: number;
    maxMemesPerCycle: number;
    /** Daily job-creation cap across manual+scheduled triggers; 0 = unlimited. */
    maxRunsPerDay: number;
    conceptsPerTrend: number;
    maxImageConcurrency: number;
    autoPublish: boolean;
    qualityThreshold: number;
    llmModel: string;
    /** Research provider selection: 'auto' (groq if keyed, else gemini) | 'groq' | 'gemini'. */
    llmProvider: string;
    opportunityThreshold: number;
    ideaQualityThreshold: number;
    searchBudgetPerRun: number;
    tavilyApiKey: string;
    geminiApiKey: string;
    /** Ideation provider selection: 'auto' (groq if keyed, else gemini) | 'groq' | 'gemini'. */
    ideationProvider: string;
    groqApiKey: string;
    groqModel: string;
  };
}

const boolFromEnv = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes'].includes(value.toLowerCase());
};

const parseOrigins = (raw: string | undefined, fallback: string): string[] =>
  (raw ?? fallback)
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter((origin) => origin.length > 0);

/**
 * Validate environment at startup.
 * In production every secret is mandatory; in dev/test safe fallbacks are
 * provided so the app can boot locally (never rely on them in production).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';

  const schema = z.object({
    JWT_SECRET: isProduction
      ? z.string().min(32, 'JWT_SECRET must be at least 32 characters in production')
      : z.string().min(16).default('dev-only-insecure-jwt-secret-change-me'),
    DATABASE_URL: isProduction
      ? z.string().url('DATABASE_URL must be a valid connection string')
      : z
          .string()
          .default('postgresql://memelab:memelab@localhost:5432/memelab_test'),
    FRONTEND_URL: z.string().default('http://localhost:5173'),
    CLOUDINARY_CLOUD_NAME: isProduction ? z.string().min(1) : z.string().default(''),
    CLOUDINARY_API_KEY: isProduction ? z.string().min(1) : z.string().default(''),
    CLOUDINARY_API_SECRET: isProduction ? z.string().min(1) : z.string().default(''),
  });

  const parsed = schema.parse(env);

  // Numeric env validation (Phase 7): a typo like "2h" must fail fast at
  // startup instead of becoming NaN timers/budgets at runtime.
  const intEnv = (name: string, raw: string | undefined, fallback: number, min: number): number => {
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min) {
      throw new Error(`${name} must be an integer >= ${min} (got "${raw}")`);
    }
    return n;
  };
  const positiveNumberEnv = (name: string, raw: string | undefined, fallback: number): number => {
    if (raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      throw new Error(`${name} must be a positive number (got "${raw}")`);
    }
    return n;
  };

  const frontendOrigins = parseOrigins(env.FRONTEND_URL, parsed.FRONTEND_URL);
  if (isProduction && frontendOrigins.length === 0) {
    throw new Error('FRONTEND_URL must list at least one allowed origin in production');
  }

  const sameSiteEnv = (env.COOKIE_SAME_SITE ?? (isProduction ? 'none' : 'lax')).toLowerCase();
  const sameSite: CookieSameSite =
    sameSiteEnv === 'strict' || sameSiteEnv === 'none' ? sameSiteEnv : 'lax';

  return {
    nodeEnv,
    isProduction,
    port: intEnv('PORT', env.PORT, 4000, 1),
    frontendOrigins,
    jwtSecret: parsed.JWT_SECRET,
    jwtExpiresIn: env.JWT_EXPIRES_IN ?? '7d',
    bcryptRounds: intEnv('BCRYPT_ROUNDS', env.BCRYPT_ROUNDS, 12, 4),
    databaseUrl: parsed.DATABASE_URL,
    cloudinary: {
      cloudName: parsed.CLOUDINARY_CLOUD_NAME,
      apiKey: parsed.CLOUDINARY_API_KEY,
      apiSecret: parsed.CLOUDINARY_API_SECRET,
      folder: env.CLOUDINARY_FOLDER ?? 'memelab/posts',
    },
    maxImageSizeMb: positiveNumberEnv('MAX_IMAGE_SIZE_MB', env.MAX_IMAGE_SIZE_MB, 5),
    cookie: {
      name: env.AUTH_COOKIE_NAME ?? 'access_token',
      secure: boolFromEnv(env.COOKIE_SECURE, isProduction),
      sameSite,
    },
    rateLimits: {
      globalMax: intEnv('GLOBAL_RATE_LIMIT_MAX', env.GLOBAL_RATE_LIMIT_MAX, 300, 1),
      authMax: intEnv('AUTH_RATE_LIMIT_MAX', env.AUTH_RATE_LIMIT_MAX, 20, 1),
      windowMs: intEnv('RATE_LIMIT_WINDOW_MS', env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000, 1),
    },
    trendingWindowDays: intEnv('TRENDING_WINDOW_DAYS', env.TRENDING_WINDOW_DAYS, 30, 1),
    logLevel: env.LOG_LEVEL ?? (nodeEnv === 'test' ? 'silent' : 'info'),
    adminEmails: (env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
    trendDiscovery: {
      enabled: boolFromEnv(env.TREND_DISCOVERY_ENABLED, false),
      intervalMs: intEnv('TREND_DISCOVERY_INTERVAL_MS', env.TREND_DISCOVERY_INTERVAL_MS, 4 * 60 * 60 * 1000, 1),
      initialDelayMs: intEnv('TREND_DISCOVERY_INITIAL_DELAY_MS', env.TREND_DISCOVERY_INITIAL_DELAY_MS, 15_000, 0),
      timeoutMs: intEnv('TREND_DISCOVERY_TIMEOUT_MS', env.TREND_DISCOVERY_TIMEOUT_MS, 15_000, 1),
      redditClientId: env.REDDIT_CLIENT_ID ?? '',
      redditClientSecret: env.REDDIT_CLIENT_SECRET ?? '',
      redditUserAgent: env.REDDIT_USER_AGENT ?? 'BAKAITI-TrendDiscovery/0.1 (local dev)',
      xBearerToken: env.X_BEARER_TOKEN ?? '',
    },
    aiMeme: {
      enabled: boolFromEnv(env.AI_MEME_ENABLED, false),
      intervalMs: intEnv('AI_MEME_INTERVAL_MS', env.AI_MEME_INTERVAL_MS, 7_200_000, 1),
      initialDelayMs: intEnv('AI_MEME_INITIAL_DELAY_MS', env.AI_MEME_INITIAL_DELAY_MS, 15_000, 0),
      maxTrendsPerCycle: intEnv('AI_MEME_MAX_TRENDS_PER_CYCLE', env.AI_MEME_MAX_TRENDS_PER_CYCLE, 5, 1),
      maxMemesPerCycle: intEnv('AI_MEME_MAX_MEMES_PER_CYCLE', env.AI_MEME_MAX_MEMES_PER_CYCLE, 3, 0),
      maxRunsPerDay: intEnv('AI_MEME_MAX_RUNS_PER_DAY', env.AI_MEME_MAX_RUNS_PER_DAY, 0, 0),
      conceptsPerTrend: intEnv('AI_MEME_CONCEPTS_PER_TREND', env.AI_MEME_CONCEPTS_PER_TREND, 3, 1),
      maxImageConcurrency: intEnv('AI_MEME_MAX_IMAGE_CONCURRENCY', env.AI_MEME_MAX_IMAGE_CONCURRENCY, 1, 1),
      autoPublish: boolFromEnv(env.AI_MEME_AUTO_PUBLISH, false),
      qualityThreshold: positiveNumberEnv('AI_MEME_QUALITY_THRESHOLD', env.AI_MEME_QUALITY_THRESHOLD, 70),
      llmModel: env.AI_LLM_MODEL ?? 'gemini-flash-latest',
      llmProvider: ['groq', 'gemini', 'auto'].includes(
        (env.AI_LLM_PROVIDER ?? 'auto').toLowerCase(),
      )
        ? (env.AI_LLM_PROVIDER ?? 'auto').toLowerCase()
        : 'auto',
      opportunityThreshold: positiveNumberEnv('AI_MEME_OPPORTUNITY_THRESHOLD', env.AI_MEME_OPPORTUNITY_THRESHOLD, 50),
      ideaQualityThreshold: positiveNumberEnv('AI_MEME_IDEA_QUALITY_THRESHOLD', env.AI_MEME_IDEA_QUALITY_THRESHOLD, 0.55),
      searchBudgetPerRun: intEnv('AI_MEME_SEARCH_BUDGET_PER_RUN', env.AI_MEME_SEARCH_BUDGET_PER_RUN, 15, 0),
      tavilyApiKey: env.TAVILY_API_KEY ?? '',
      geminiApiKey: env.GEMINI_API_KEY ?? '',
      ideationProvider: ['groq', 'gemini', 'auto'].includes(
        (env.AI_IDEATION_PROVIDER ?? 'auto').toLowerCase(),
      )
        ? (env.AI_IDEATION_PROVIDER ?? 'auto').toLowerCase()
        : 'auto',
      groqApiKey: env.GROQ_API_KEY ?? '',
      groqModel: env.AI_GROQ_MODEL ?? 'openai/gpt-oss-120b',
    },
  };
}

/** Default config used by the production entrypoint. */
export const config: AppConfig = loadConfig();
