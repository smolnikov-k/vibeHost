import { Request } from 'express';
import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';
import { config } from '../config';
import { prisma } from '../lib/prisma';
import logger from '../services/logger';
import type { AuthRequest } from './auth';

export let redisClient: ReturnType<typeof createClient> | undefined;
export let redisReady = false;

try {
  redisClient = createClient({ url: config.redisUrl });
  redisClient.connect()
    .then(() => {
      redisReady = true;
      logger.info('Rate-limit Redis connected');
    })
    .catch((err) => {
      redisReady = false;
      logger.warn('Redis rate-limit connect failed, falling back to in-memory', { error: err.message });
    });

  redisClient.on('error', (err) => {
    redisReady = false;
    logger.warn('Redis rate-limit client error, using in-memory fallback', { error: err.message });
  });
} catch (err) {
  redisReady = false;
  logger.warn('Redis init failed for rate limiting, using in-memory', {
    error: err instanceof Error ? err.message : String(err),
  });
}

function buildStore(prefix: string): any | undefined {
  if (!redisClient || !redisReady) return undefined;
  return new RedisStore({
    sendCommand: (...args: string[]) => redisClient!.sendCommand(args),
    prefix,
  });
}

function createLimiter(base: { prefix: string; [key: string]: any }) {
  const { prefix, ...opts } = base;
  const store = buildStore(prefix);
  return rateLimit({
    ...opts,
    ...(store ? { store } : {}),
    validate: { unsharedStore: false },
  });
}

// Per-endpoint auth limiters (replace old shared authLimiter)
export const loginLimiter = createLimiter({
  prefix: 'rl:login:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 10,
  message: { error: 'Слишком много попыток входа. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const registerLimiter = createLimiter({
  prefix: 'rl:register:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 5,
  message: { error: 'Слишком много попыток регистрации. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const siteGateLimiter = createLimiter({
  prefix: 'rl:site-gate:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 10,
  message: { error: 'Слишком много попыток. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const DEPLOY_LIMIT_FREE = 5;
export const DEPLOY_LIMIT_PRO = 30;
export const DEPLOY_LIMIT_ADMIN = 100;

interface DeployRateLimitRequest extends AuthRequest {
  _deployPlan?: 'FREE' | 'PRO' | 'ADMIN';
}

export const deployLimiter = createLimiter({
  prefix: 'rl:deploy:',
  windowMs: 60 * 60 * 1000, // 1 hour
  limit: async (req: Request): Promise<number> => {
    const authReq = req as DeployRateLimitRequest;
    if (!authReq.userId) {
      authReq._deployPlan = 'FREE';
      return DEPLOY_LIMIT_FREE;
    }
    try {
      const user = await prisma.user.findUnique({
        where: { id: authReq.userId },
        select: { plan: true, isAdmin: true },
      });
      if (user?.isAdmin) {
        authReq._deployPlan = 'ADMIN';
        return DEPLOY_LIMIT_ADMIN;
      }
      if (user?.plan === 'PRO') {
        authReq._deployPlan = 'PRO';
        return DEPLOY_LIMIT_PRO;
      }
    } catch (err) {
      logger.warn('deployLimiter plan lookup failed, using FREE limit', {
        userId: authReq.userId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    authReq._deployPlan = 'FREE';
    return DEPLOY_LIMIT_FREE;
  },
  keyGenerator: (req: Request): string => {
    const authReq = req as AuthRequest;
    return authReq.userId ? `user:${authReq.userId}` : (req.ip || 'unknown');
  },
  skipFailedRequests: true,
  message: (req: Request) => {
    const plan = (req as DeployRateLimitRequest)._deployPlan;
    if (plan === 'ADMIN') {
      return { error: 'Лимит деплоев: 100 в час. Попробуйте позже.' };
    }
    if (plan === 'PRO') {
      return { error: 'Лимит деплоев PRO: 30 в час. Попробуйте позже.' };
    }
    return { error: 'Лимит деплоев на бесплатном тарифе: 5 в час. Перейдите на PRO (до 30 в час) или попробуйте позже.' };
  },
  standardHeaders: true,
  legacyHeaders: false,
});

export const apiLimiter = createLimiter({
  prefix: 'rl:api:',
  windowMs: 60 * 1000, // 1 min
  max: 100,
  message: { error: 'Слишком много запросов.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const forgotPasswordLimiter = createLimiter({
  prefix: 'rl:forgot-pw:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 3,
  message: { error: 'Слишком много запросов на сброс пароля. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const resetPasswordLimiter = createLimiter({
  prefix: 'rl:reset-pw:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 5,
  message: { error: 'Слишком много попыток сброса пароля. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const verifyEmailLimiter = createLimiter({
  prefix: 'rl:verify-email:',
  windowMs: 15 * 60 * 1000, // 15 min
  max: 10,
  message: { error: 'Слишком много попыток подтверждения. Попробуйте через 15 минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const resendVerificationLimiter = createLimiter({
  prefix: 'rl:resend-verify:',
  windowMs: 60 * 1000, // 1 min
  max: 1,
  message: { error: 'Можно отправить код повторно через 1 минуту.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const formSubmissionLimiter = createLimiter({
  prefix: 'rl:form:',
  windowMs: 60 * 1000, // 1 min
  max: 10,
  message: { error: 'Слишком много отправок формы. Попробуйте через минуту.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const supportMessageLimiter = createLimiter({
  prefix: 'rl:support:',
  windowMs: 10 * 60 * 1000, // 10 min
  max: 30,
  message: { error: 'Слишком много сообщений. Подождите несколько минут или напишите в Telegram: @suuportvibebot' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const likeLimiter = createLimiter({
  prefix: 'rl:like:',
  windowMs: 60 * 1000, // 1 min
  max: 20,
  message: { error: 'Слишком много лайков. Попробуйте через минуту.' },
  standardHeaders: true,
  legacyHeaders: false,
});

export const ameliChatLimiter = createLimiter({
  prefix: 'rl:ameli-chat:',
  windowMs: 10 * 60 * 1000, // 10 min
  max: 20,
  keyGenerator: (req: Request): string => {
    const authReq = req as AuthRequest;
    return authReq.userId ? `user:${authReq.userId}` : (req.ip || 'unknown');
  },
  message: { error: 'Слишком много запросов к Ameli. Подождите пару минут.' },
  standardHeaders: true,
  legacyHeaders: false,
});
