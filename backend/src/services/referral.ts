/**
 * Реферальная программа — сервисная логика (без HTTP-обвязки).
 * Импортируется как routes/billing.ts (webhook hooks) так и routes/auth.ts (signup),
 * поэтому НЕ должна тянуть middleware/auth.ts (тест-environment ломается на cors).
 */
import { prisma } from '../lib/prisma';
import logger from './logger';

export const REFERRAL_CODE_PREFIX = 'VH';
const REFERRAL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export const PRO_REFERRAL_AI_CREDITS_PER_MONTH = 10;
export const REFEREE_SIGNUP_BONUS_AI_CREDITS = 10;

export async function generateUniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = Array.from({ length: 6 }, () =>
      REFERRAL_CHARS[Math.floor(Math.random() * REFERRAL_CHARS.length)],
    ).join('');
    const code = `${REFERRAL_CODE_PREFIX}${suffix}`;
    const exists = await prisma.referralCode.findUnique({ where: { code } });
    if (!exists) return code;
  }
  throw new Error('Не удалось сгенерировать уникальный реферальный код');
}

export async function linkReferralOnRegister(
  newUserId: string,
  referralCodeRaw: string | null | undefined,
): Promise<void> {
  if (!referralCodeRaw) return;
  const code = String(referralCodeRaw).toUpperCase().trim();
  if (!code) return;
  try {
    const codeRecord = await prisma.referralCode.findUnique({ where: { code } });
    if (!codeRecord) {
      logger.info('Referral code not found at signup', { code, newUserId });
      return;
    }
    if (codeRecord.userId === newUserId) {
      logger.warn('User tried to use own referral code', { code, newUserId });
      return;
    }
    await prisma.$transaction([
      prisma.referral.create({
        data: {
          codeId: codeRecord.id,
          referrerId: codeRecord.userId,
          referredUserId: newUserId,
        },
      }),
      prisma.user.update({
        where: { id: newUserId },
        data: { aiCredits: { increment: REFEREE_SIGNUP_BONUS_AI_CREDITS } },
      }),
    ]);
    logger.info('Referral linked at signup', {
      referrerId: codeRecord.userId,
      newUserId,
      bonusAiCredits: REFEREE_SIGNUP_BONUS_AI_CREDITS,
    });
  } catch (err: unknown) {
    logger.warn('linkReferralOnRegister failed', {
      newUserId,
      code,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function processProSubscriptionReferralReward(
  paidUserId: string,
  periodMonths: number,
  paymentId: string,
  amountRub: number,
): Promise<void> {
  try {
    const referral = await prisma.referral.findUnique({ where: { referredUserId: paidUserId } });
    if (!referral) return;
    const already = await prisma.referralPayment.findUnique({ where: { paymentId } });
    if (already) return;

    const aiCreditsReward = PRO_REFERRAL_AI_CREDITS_PER_MONTH * Math.max(1, periodMonths);

    await prisma.$transaction([
      prisma.referralPayment.create({
        data: { referralId: referral.id, paymentId, amountRub, aiCredits: aiCreditsReward },
      }),
      prisma.referral.update({
        where: { id: referral.id },
        data: { earnedAiCredits: { increment: aiCreditsReward } },
      }),
      prisma.user.update({
        where: { id: referral.referrerId },
        data: { aiCredits: { increment: aiCreditsReward } },
      }),
    ]);

    logger.info('Referral reward (PRO) processed', {
      referrerId: referral.referrerId,
      referredUserId: paidUserId,
      periodMonths,
      aiCreditsReward,
      paymentId,
    });
  } catch (err: unknown) {
    logger.error('processProSubscriptionReferralReward failed', {
      paidUserId,
      paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function processAiPackReferralReward(
  paidUserId: string,
  aiCreditsBought: number,
  paymentId: string,
  amountRub: number,
): Promise<void> {
  try {
    const referral = await prisma.referral.findUnique({ where: { referredUserId: paidUserId } });
    if (!referral) return;
    const already = await prisma.referralPayment.findUnique({ where: { paymentId } });
    if (already) return;

    const aiCreditsReward = Math.max(1, Math.floor(aiCreditsBought * 0.1));

    await prisma.$transaction([
      prisma.referralPayment.create({
        data: { referralId: referral.id, paymentId, amountRub, aiCredits: aiCreditsReward },
      }),
      prisma.referral.update({
        where: { id: referral.id },
        data: { earnedAiCredits: { increment: aiCreditsReward } },
      }),
      prisma.user.update({
        where: { id: referral.referrerId },
        data: { aiCredits: { increment: aiCreditsReward } },
      }),
    ]);

    logger.info('Referral reward (AI-pack) processed', {
      referrerId: referral.referrerId,
      referredUserId: paidUserId,
      aiCreditsReward,
      paymentId,
    });
  } catch (err: unknown) {
    logger.error('processAiPackReferralReward failed', {
      paidUserId,
      paymentId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
