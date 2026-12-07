import 'dotenv/config';
import { initSentry } from './services/sentry-init';
initSentry();
import { config } from './config';
import { runCleanupWorker } from './services/cleanup';
import { reconcileLiveSites } from './services/site-reconciler.service';
import { runEngagementWorker } from './services/engagement-worker';
import { initTelegramBot } from './services/telegram.service';
import logger from './services/logger';
import { createApp } from './app/create-app';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';

const app = createApp();

const server = app.listen(+config.port, config.host, () => {
  logger.info(`Backend started on ${config.host}:${config.port}`);
  void reconcileLiveSites().catch((err) => logger.error('Initial site reconcile failed', { error: err }));
  runCleanupWorker();
  runEngagementWorker();
  initTelegramBot();
});

async function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    logger.info('HTTP server closed');
  });
  try { await prisma.$disconnect(); } catch {}
  try { await redis.quit(); } catch {}
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
