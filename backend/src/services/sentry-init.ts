/**
 * Sentry init для vibe-backend.
 *
 * DSN опционален: если SENTRY_DSN не задан в env — Sentry превращается в no-op
 * (никаких сетевых вызовов, никаких ошибок при запуске). Это позволяет коду
 * жить в проде без обязательного аккаунта Sentry.
 *
 * Как включить:
 *   1. Зарегистрировать проект на sentry.io (бесплатный тариф 5k events/мес)
 *   2. Скопировать DSN
 *   3. В /root/vibecode/vibe-hosting/backend/.env: `SENTRY_DSN=https://...@sentry.io/...`
 *   4. PM2 restart vibe-backend vibe-deploy-worker
 *
 * После активации захватываются все unhandled errors (через captureException +
 * Express error middleware), 10% сэмплинг performance traces по умолчанию.
 */
import * as Sentry from '@sentry/node';
import logger from './logger';

let initialized = false;

export function initSentry(): void {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) {
    logger.info('Sentry disabled (no SENTRY_DSN)');
    return;
  }
  if (initialized) return;

  try {
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV || 'production',
      release: process.env.SENTRY_RELEASE || undefined,
      // 10% sampling по умолчанию — экономия quota, можно повысить через SENTRY_TRACES_SAMPLE_RATE
      tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1'),
      // Не отправлять PII в performance trace без явного включения
      sendDefaultPii: false,
      ignoreErrors: [
        // Известные benign-ошибки, чтобы не засорять Issues
        'AbortError',
        'ECONNRESET',
        'EPIPE',
      ],
    });
    initialized = true;
    logger.info('Sentry initialized', {
      environment: process.env.NODE_ENV || 'production',
      tracesSampleRate: process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1',
    });
  } catch (err) {
    logger.error('Sentry init failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Manual capture для мест где мы хотим залогить exception без re-throw.
 * Безопасно вызывать даже если Sentry не инициализирован — будет no-op.
 */
export function captureException(err: unknown, context?: Record<string, unknown>): void {
  if (!initialized) return;
  try {
    Sentry.captureException(err, context ? { extra: context } : undefined);
  } catch {
    /* swallow — мы не хотим, чтобы Sentry ломал основной поток */
  }
}

export { Sentry };
