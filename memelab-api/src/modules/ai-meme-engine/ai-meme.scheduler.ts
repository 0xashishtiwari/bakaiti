import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { AiMemeCoordinator } from './ai-meme.service';

/**
 * AI meme engine scheduler. Mirrors startTrendScheduler's shape
 * (enabled gate, initial delay, fixed interval, unref'd timers, stop
 * handle) but ticks go through the coordinator, which claims work in
 * Postgres — overlapping ticks, manual triggers and restarts are safe.
 * Unlike the trends scheduler, the stop handle is retained by app.ts
 * and wired into graceful shutdown.
 */
export function startAiMemeScheduler(
  coordinator: AiMemeCoordinator,
  config: AppConfig,
  logger: Logger,
): { stop: () => void } | null {
  if (!config.aiMeme.enabled) {
    logger.info('AI meme scheduler disabled (AI_MEME_ENABLED not set)');
    return null;
  }

  const tick = (trigger: string) => {
    void coordinator
      .tickScheduled()
      .catch((err) => logger.error({ err, trigger }, 'AI meme scheduled tick failed'));
  };

  const initial = setTimeout(() => tick('startup'), config.aiMeme.initialDelayMs);
  const interval = setInterval(() => tick('interval'), config.aiMeme.intervalMs);
  initial.unref();
  interval.unref();

  logger.info(
    { intervalMs: config.aiMeme.intervalMs, initialDelayMs: config.aiMeme.initialDelayMs },
    'AI meme scheduler started',
  );

  return {
    stop: () => {
      clearTimeout(initial);
      clearInterval(interval);
    },
  };
}
