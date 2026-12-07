/**
 * Standalone BullMQ worker — обрабатывает vibe-deploys jobs.
 *
 * Запускается через PM2 как отдельный процесс (см. ecosystem.config.js
 * → vibe-deploy-worker). Не разделяет HTTP event loop с vibe-backend, поэтому
 * тяжёлые execSync('npm ci') не блокируют запросы пользователей.
 *
 * На старте делает recoverStalledDeployments() — помечает FAILED все
 * deployments которые завязли в PENDING/EXTRACTING > 10 минут (защита от
 * PM2-рестарта в середине job).
 */
import 'dotenv/config';
import { initSentry } from '../services/sentry-init';
initSentry();
import { Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';
import { processDeploy, recoverStalledDeployments } from '../services/deploy.service';
import logger from '../services/logger';
import {
  QUEUE_NAME_DEPLOY,
  type DeployJobData,
} from '../lib/queue';

async function main() {
  logger.info('vibe-deploy-worker starting up');

  // Recovery: anything stuck > 10 min when worker restarts → mark FAILED
  try {
    await recoverStalledDeployments();
  } catch (err) {
    logger.error('recoverStalledDeployments failed', { error: String(err) });
  }

  const connection = new IORedis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });

  const worker = new Worker<DeployJobData>(
    QUEUE_NAME_DEPLOY,
    async (job: Job<DeployJobData>) => {
      const { deploymentId } = job.data;
      const t0 = Date.now();
      logger.info('Deploy job started', { jobId: job.id, deploymentId });
      try {
        await processDeploy(deploymentId);
        logger.info('Deploy job completed', {
          jobId: job.id,
          deploymentId,
          durationMs: Date.now() - t0,
        });
      } catch (err) {
        logger.error('Deploy job threw', {
          jobId: job.id,
          deploymentId,
          durationMs: Date.now() - t0,
          error: err instanceof Error ? err.message : String(err),
        });
        // processDeploy уже сам делает failDeploy внутри try/catch.
        // Кидаем дальше, чтобы BullMQ пометил job как failed для аудита.
        throw err;
      }
    },
    {
      connection,
      concurrency: 2,
      // BullMQ stalled handling: если worker умер посреди job — через
      // stalledInterval (30s по умолчанию) job переходит в waiting → ре-обрабатывается.
      // recoverStalledDeployments() выше — наша БД-консистентность поверх.
      stalledInterval: 30_000,
      maxStalledCount: 1,
    },
  );

  worker.on('completed', (job) => {
    logger.info('Worker event: completed', { jobId: job.id });
  });
  worker.on('failed', (job, err) => {
    logger.error('Worker event: failed', {
      jobId: job?.id,
      error: err.message,
    });
  });
  worker.on('error', (err) => {
    logger.error('Worker event: error', { error: err.message });
  });

  const shutdown = async (signal: string) => {
    logger.info(`vibe-deploy-worker received ${signal}, draining and closing`);
    try {
      await worker.close();
      await connection.quit();
    } catch (err) {
      logger.error('Shutdown error', { error: String(err) });
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  logger.info('vibe-deploy-worker ready, concurrency=2', {
    queue: QUEUE_NAME_DEPLOY,
  });
}

main().catch((err) => {
  logger.error('vibe-deploy-worker crashed at boot', {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  process.exit(1);
});
