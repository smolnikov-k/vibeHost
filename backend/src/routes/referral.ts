/**
 * Реферальная программа — HTTP route.
 * Логика начислений — в services/referral.ts.
 */
import { Router, type Response } from 'express';
import { authMiddleware, type AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import logger from '../services/logger';
import {
  generateUniqueReferralCode,
  PRO_REFERRAL_AI_CREDITS_PER_MONTH,
  REFEREE_SIGNUP_BONUS_AI_CREDITS,
} from '../services/referral';

const router = Router();
router.use(authMiddleware);

router.get('/', async (req: AuthRequest, res: Response) => {
  try {
    let codeRecord = await prisma.referralCode.findUnique({
      where: { userId: req.userId! },
      include: {
        referrals: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          select: {
            id: true,
            earnedAiCredits: true,
            createdAt: true,
            referredUser: { select: { email: true, plan: true, createdAt: true } },
          },
        },
      },
    });

    if (!codeRecord) {
      const code = await generateUniqueReferralCode();
      codeRecord = await prisma.referralCode.create({
        data: { userId: req.userId!, code },
        include: {
          referrals: {
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: {
              id: true,
              earnedAiCredits: true,
              createdAt: true,
              referredUser: { select: { email: true, plan: true, createdAt: true } },
            },
          },
        },
      });
      logger.info('ReferralCode created', { userId: req.userId, code });
    }

    const totalReferrals = codeRecord.referrals.length;
    const paidReferrals = codeRecord.referrals.filter(
      (r) => r.referredUser.plan === 'PRO',
    ).length;
    const earnedAiCredits = codeRecord.referrals.reduce(
      (sum, r) => sum + r.earnedAiCredits,
      0,
    );

    const frontendUrl = config.frontendUrl || 'https://hostingvibe.ru';
    const link = `${frontendUrl}/register?ref=${codeRecord.code}`;

    res.json({
      code: codeRecord.code,
      link,
      referrals: codeRecord.referrals,
      stats: { totalReferrals, paidReferrals, earnedAiCredits },
      reward: {
        proAiCreditsPerMonth: PRO_REFERRAL_AI_CREDITS_PER_MONTH,
        refereeSignupBonus: REFEREE_SIGNUP_BONUS_AI_CREDITS,
      },
    });
  } catch (err: unknown) {
    logger.error('GET /referral failed', {
      userId: req.userId,
      error: err instanceof Error ? err.message : String(err),
    });
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
