import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { TrendsService } from './trends.service';

/**
 * Background discovery scheduler. Runs independently of request handling:
 * once shortly after boot, then on a fixed interval (default 4h). Overlapping
 * runs are skipped. Returns a stop handle; timers are unref'd so they never
 * keep a test process alive.
 */
export function startTrendScheduler(
  service: TrendsService,
  config: AppConfig,
  logger: Logger,
): { stop: () => void } | null {
  if (!config.trendDiscovery.enabled) {
    logger.info('Trend discovery scheduler disabled (TREND_DISCOVERY_ENABLED not set)');
    return null;
  }

  let running = false;
  const run = async (trigger: string) => {
    if (running) {
      logger.warn({ trigger }, 'Trend discovery run skipped — previous run still in progress');
      return;
    }
    running = true;
    try {
      const summary = await service.runDiscovery();
      logger.info(
        {
          trigger,
          sources: summary.sources.map((s) => `${s.source}:${s.ok ? 'ok' : 'failed'}+${s.created}~${s.updated}`),
          expired: summary.expired,
        },
        'Trend discovery run complete',
      );
    } catch (err) {
      logger.error({ err, trigger }, 'Trend discovery run failed');
    } finally {
      running = false;
    }
  };

  const initial = setTimeout(() => void run('startup'), config.trendDiscovery.initialDelayMs);
  const interval = setInterval(() => void run('interval'), config.trendDiscovery.intervalMs);
  initial.unref();
  interval.unref();

  logger.info(
    { intervalMs: config.trendDiscovery.intervalMs, initialDelayMs: config.trendDiscovery.initialDelayMs },
    'Trend discovery scheduler started',
  );

  return {
    stop: () => {
      clearTimeout(initial);
      clearInterval(interval);
    },
  };
}
