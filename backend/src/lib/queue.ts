/**
 * BullMQ queue setup for VibeHosting deploys.
 *
 * Why: до этого processDeploy() вызывался fire-and-forget из HTTP-handler'а
 * (routes/deploy.ts), что блокировало event loop на тяжёлых execSync('npm ci')
 * и приводило к зависанию projects в PROCESSING/EXTRACTING после PM2-рестарта.
 *
 * Архитектура:
 * - Queue 'vibe-deploys' с подключением к тому же Redis (DB 4, BullMQ берёт
 *   префикс 'bull:vibe-deploys:*' — не конфликтует с project-lock:* и rate-limit).
 * - Concurrency = 2 в worker'е (разные проекты могут деплоиться параллельно,
 *   один и тот же — нет, т.к. acquireProjectOperationLock уже не даст).
 * - jobId = deploymentId (unique) — защита от двойного enqueue одного и того же.
 * - removeOnComplete: keep last 100 для аудита, max age 7 дней.
 * - removeOnFail: keep last 200, age 30 дней (failed нужны для разбора).
 *
 * BullMQ требует ioredis с `maxRetriesPerRequest: null` и `enableReadyCheck: false`.
 * https://docs.bullmq.io/guide/connections
 */
import { Queue, type QueueEvents } from 'bullmq';
import IORedis from 'ioredis';
import { config } from '../config';

export const QUEUE_NAME_DEPLOY = 'vibe-deploys';

let _deployQueue: Queue | null = null;
let _connection: IORedis | null = null;

function createConnection(): IORedis {
  return new IORedis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export function getQueueConnection(): IORedis {
  if (!_connection) _connection = createConnection();
  return _connection;
}

export function getDeployQueue(): Queue {
  if (!_deployQueue) {
    _deployQueue = new Queue(QUEUE_NAME_DEPLOY, {
      connection: getQueueConnection(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: { count: 100, age: 7 * 24 * 60 * 60 },
        removeOnFail: { count: 200, age: 30 * 24 * 60 * 60 },
      },
    });
  }
  return _deployQueue;
}

export interface DeployJobData {
  deploymentId: string;
  projectId: string;
  userId: string;
}

/**
 * Закрыть очередь и connection — для graceful shutdown и unit-тестов.
 */
export async function closeDeployQueue(): Promise<void> {
  if (_deployQueue) {
    await _deployQueue.close();
    _deployQueue = null;
  }
  if (_connection) {
    await _connection.quit();
    _connection = null;
  }
}

export type { QueueEvents };
