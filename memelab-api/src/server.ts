import 'dotenv/config';
import type { Server } from 'node:http';
import { app, config, stopAiMemeScheduler, stopTrendScheduler } from './app';
import { disconnectPrisma } from './database/prisma';
import { createLogger } from './utils/logger';

const logger = createLogger(config);

const server: Server = app.listen(config.port, '0.0.0.0', () => {
  logger.info(
    { port: config.port, env: config.nodeEnv },
    `MemeLab API listening on port ${config.port}`,
  );
});

server.on('error', (err) => {
  logger.error({ err }, 'Server error');
  process.exit(1);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Graceful shutdown started');

  const forceExit = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  // Stop both scheduler timers first. An in-flight graph run is
  // checkpointed per node step and its job lock expires (then is
  // reclaimed/resumed by the next tick), so the run is recoverable after
  // restart rather than lost.
  try {
    stopAiMemeScheduler();
    stopTrendScheduler();
  } catch {
    // Best-effort: timers only.
  }

  server.close(async () => {
    try {
      await disconnectPrisma();
      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.error({ err }, 'Error during shutdown');
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
