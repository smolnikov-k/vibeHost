import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth';
import { config } from '../config';
import { sendProUpgradeEmail, sendSubscriptionCancelledEmail, sendSubscriptionRenewedEmail } from '../services/email.service';
import { sendEmailOnce } from '../services/email-events.service';
import logger from '../services/logger';
import { PRO_PRICE_RUB, PAYMENT_PROVIDER, ensureProPrice, VALID_PERIODS, BILLING_PERIODS, type BillingPeriod } from '../services/billing/period';
import { claimPaymentEvent, markPaymentEventFailed } from '../services/billing/payment-event';
import { processProSubscriptionReferralReward, processAiPackReferralReward } from '../services/referral';
import { createYooKassaPayment, getYooKassaPayment, yooKassaConfigured, YooKassaPayment } from '../services/yookassa';

const AI_PACKS = {
  10: { credits: 10, price: 99 },
  50: { credits: 50, price: 399 },
} as const;

type AiPack = keyof typeof AI_PACKS;
const router = Router();

function paymentAmountMatches(payment: YooKassaPayment, expectedRub: number): boolean {
  return payment.amount.currency === 'RUB' && Math.abs(Number(payment.amount.value) - expectedRub) < 0.001;
}

async function completeEvent(tx: Prisma.TransactionClient, paymentId: string, orderId: string): Promise<void> {
  await tx.paymentEvent.update({
    where: { provider_providerEventId: { provider: PAYMENT_PROVIDER, providerEventId: paymentId } },
    data: { status: 'PROCESSED', processedAt: new Date(), orderId, lastError: null },
  });
}

router.get('/status', async (req: AuthRequest, res: Response) => {
  try {
    const subscription = await prisma.subscription.findUnique({ where: { userId: req.userId } });
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { plan: true, aiCredits: true },
    });

    res.json({
      plan: user?.plan || 'FREE',
      aiCredits: user?.aiCredits ?? 10,
      priceRub: PRO_PRICE_RUB,
      billingPeriods: BILLING_PERIODS,
      autoRenewAvailable: config.yookassa.recurringEnabled,
      subscription: subscription ? {
        status: subscription.status,
        priceRub: subscription.priceRub,
        billingPeriod: subscription.billingPeriod,
        currentPeriodEnd: subscription.currentPeriodEnd,
        cancelledAt: subscription.cancelledAt,
        hasAutopayment: subscription.autoRenew && Boolean(subscription.yookassaPaymentMethodId),
      } : null,
    });
  } catch (err) {
    logger.error('Billing status error:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.post('/create-payment', async (req: AuthRequest, res: Response) => {
  try {
    const { autoRenew, period: rawPeriod } = req.body as { autoRenew?: boolean; period?: number };
    const period: BillingPeriod = rawPeriod && VALID_PERIODS.includes(rawPeriod as BillingPeriod)
      ? (rawPeriod as BillingPeriod) : 1;
    const periodInfo = BILLING_PERIODS[period];
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }
    if (!yooKassaConfigured()) {
      res.status(503).json({ error: 'Платёжная система не настроена' });
      return;
    }
    if (autoRenew && !config.yookassa.recurringEnabled) {
      res.status(400).json({ error: 'Автоплатежи пока не включены для магазина' });
      return;
    }

    const subscription = await prisma.subscription.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        status: 'INACTIVE',
        priceRub: periodInfo.pricePerMonth,
        billingPeriod: period,
        renewalConsentAt: autoRenew === true ? new Date() : null,
      },
      update: {
        renewalConsentAt: autoRenew === true ? new Date() : undefined,
      },
    });
    const periodLabel = period === 1 ? '1 месяц' : `${period} месяцев`;
    const payment = await createYooKassaPayment({
      amountRub: periodInfo.total,
      description: `Vibe Hosting PRO, ${periodLabel}`,
      email: user.email,
      savePaymentMethod: autoRenew === true,
      metadata: {
        orderId: subscription.id,
        userId: user.id,
        kind: 'subscription',
        period,
        autoRenew: autoRenew === true,
      },
    });

    res.json({ paymentUrl: payment.confirmation!.confirmation_url!, paymentId: payment.id });
  } catch (err) {
    logger.error('Create payment error:', err);
    res.status(500).json({ error: 'Ошибка создания платежа' });
  }
});

router.post('/create-ai-pack', async (req: AuthRequest, res: Response) => {
  try {
    const rawPack = (req.body as { pack?: string | number })?.pack;
    const pack = Number(rawPack) as AiPack;
    if (pack !== 10 && pack !== 50) {
      res.status(400).json({ error: 'Неверный пакет. Допустимо: 10, 50' });
      return;
    }
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) {
      res.status(404).json({ error: 'Пользователь не найден' });
      return;
    }
    if (!yooKassaConfigured()) {
      res.status(503).json({ error: 'Платёжная система не настроена' });
      return;
    }

    const packInfo = AI_PACKS[pack];
    const userHash = crypto.createHash('sha256').update(user.id).digest('hex').slice(0, 12);
    const orderId = `aipack_${userHash}_${pack}_${Date.now()}`;
    const payment = await createYooKassaPayment({
      amountRub: packInfo.price,
      description: `Vibe Hosting AI-запросы, ${pack} шт.`,
      email: user.email,
      metadata: { orderId, userId: user.id, kind: 'ai_pack', pack },
    });

    res.json({ paymentUrl: payment.confirmation!.confirmation_url!, paymentId: payment.id });
  } catch (err) {
    logger.error('Create AI pack payment error:', err);
    res.status(500).json({ error: 'Ошибка создания платежа' });
  }
});

export async function processSucceededPayment(payment: YooKassaPayment): Promise<void> {
  const metadata = payment.metadata || {};
  const orderId = metadata.orderId;
  const userId = metadata.userId;
  if (!orderId || !userId) throw new Error('YOOKASSA_METADATA_INVALID');

  if (metadata.kind === 'ai_pack') {
    const pack = Number(metadata.pack) as AiPack;
    if ((pack !== 10 && pack !== 50) || !paymentAmountMatches(payment, AI_PACKS[pack].price)) {
      throw new Error('YOOKASSA_AMOUNT_OR_PACK_MISMATCH');
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { aiCredits: { increment: AI_PACKS[pack].credits } } });
      await completeEvent(tx, payment.id, orderId);
    }, { isolationLevel: 'Serializable' });
    processAiPackReferralReward(userId, AI_PACKS[pack].credits, payment.id, AI_PACKS[pack].price).catch(() => {});
    logger.info('YooKassa AI pack completed', { paymentId: payment.id, userId, credits: AI_PACKS[pack].credits });
    return;
  }

  if (metadata.kind !== 'subscription') throw new Error('YOOKASSA_UNKNOWN_PAYMENT_KIND');
  const period = Number(metadata.period) as BillingPeriod;
  if (!VALID_PERIODS.includes(period)) throw new Error('YOOKASSA_SUBSCRIPTION_METADATA_INVALID');
  const periodInfo = BILLING_PERIODS[period];
  if (!paymentAmountMatches(payment, periodInfo.total)) throw new Error('YOOKASSA_AMOUNT_OR_PLAN_MISMATCH');

  const completed = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.findUnique({ where: { id: orderId }, include: { user: true } });
    if (!subscription || subscription.userId !== userId) throw new Error('YOOKASSA_SUBSCRIPTION_NOT_FOUND');
    const now = new Date();
    const base = subscription.status === 'ACTIVE' && subscription.currentPeriodEnd && subscription.currentPeriodEnd > now
      ? subscription.currentPeriodEnd : now;
    const currentPeriodEnd = new Date(base);
    currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + periodInfo.months);
    const savedMethod = Boolean(
      subscription.renewalConsentAt
      && payment.payment_method?.saved === true
      && payment.payment_method.id,
    );

    await tx.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'ACTIVE',
        cancelledAt: null,
        currentPeriodStart: now,
        currentPeriodEnd,
        priceRub: ensureProPrice(periodInfo.pricePerMonth),
        billingPeriod: period,
        autoRenew: savedMethod,
        yookassaPaymentMethodId: savedMethod ? payment.payment_method!.id : null,
        renewalConsentAt: savedMethod ? subscription.renewalConsentAt : null,
        renewalAttempts: 0,
        nextRenewalAttemptAt: null,
        renewalIdempotencyKey: null,
        renewalPaymentId: null,
        lastRenewalError: null,
        renewalReminderSentAt: null,
      },
    });
    await tx.user.update({
      where: { id: subscription.userId },
      data: { plan: 'PRO', storageLimit: BigInt(config.pro.maxTotalStorage), aiCredits: { increment: (config.ameli?.proMonthlyCredits ?? 30) } },
    });
    await completeEvent(tx, payment.id, orderId);
    return { subscription, currentPeriodEnd };
  }, { isolationLevel: 'Serializable' });

  processProSubscriptionReferralReward(userId, periodInfo.months, payment.id, periodInfo.total).catch(() => {});
  const recurring = metadata.recurring === 'true' || metadata.recurring === '1';
  const emailOptions = {
    dedupeKey: recurring ? `sub_renewed:payment:${payment.id}` : `pro_upgrade:payment:${payment.id}`,
    eventType: recurring ? 'subscription_renewed' : 'pro_upgrade',
    recipientEmail: completed.subscription.user.email,
    userId,
    category: 'billing' as const,
    payload: { subscriptionId: orderId, paymentId: payment.id, currentPeriodEnd: completed.currentPeriodEnd },
  };
  const sendEmail = recurring
    ? () => sendSubscriptionRenewedEmail(completed.subscription.user.email, completed.currentPeriodEnd)
    : () => sendProUpgradeEmail(
      completed.subscription.user.email,
      completed.subscription.user.displayName || completed.subscription.user.email.split('@')[0],
    );
  await sendEmailOnce(emailOptions, sendEmail).catch((err) => {
    logger.warn('Billing email send failed', { paymentId: payment.id, error: err instanceof Error ? err.message : String(err) });
  });
  logger.info('YooKassa subscription completed', { paymentId: payment.id, userId, period });
}

export async function processCanceledPayment(payment: YooKassaPayment): Promise<boolean> {
  if (payment.status !== 'canceled') return false;
  const metadata = payment.metadata || {};
  if (metadata.recurring !== 'true' && metadata.recurring !== '1') return false;
  const orderId = metadata.orderId;
  const userId = metadata.userId;
  const period = Number(metadata.period) as BillingPeriod;
  if (!orderId || !userId || !VALID_PERIODS.includes(period)) return false;
  if (!paymentAmountMatches(payment, BILLING_PERIODS[period].total)) return false;

  const subscription = await prisma.subscription.findUnique({ where: { id: orderId } });
  if (!subscription || subscription.userId !== userId || subscription.renewalPaymentId !== payment.id) return false;
  const reason = payment.cancellation_details?.reason || 'canceled';
  const revoked = reason === 'permission_revoked';
  const stopRenewals = revoked || subscription.renewalAttempts >= 3;
  await prisma.$transaction([
    prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        autoRenew: stopRenewals ? false : subscription.autoRenew,
        yookassaPaymentMethodId: revoked ? null : subscription.yookassaPaymentMethodId,
        renewalConsentAt: stopRenewals ? null : subscription.renewalConsentAt,
        renewalIdempotencyKey: null,
        renewalPaymentId: null,
        nextRenewalAttemptAt: null,
        lastRenewalError: reason,
      },
    }),
    prisma.paymentEvent.upsert({
      where: { provider_providerEventId: { provider: PAYMENT_PROVIDER, providerEventId: payment.id } },
      create: { provider: PAYMENT_PROVIDER, providerEventId: payment.id, orderId, status: 'FAILED', lastError: reason },
      update: { status: 'FAILED', lastError: reason },
    }),
  ]);
  return true;
}

async function handleWebhook(req: Request, res: Response): Promise<void> {
  if (!yooKassaConfigured()) {
    res.status(503).json({ error: 'Webhook not configured' });
    return;
  }
  const event = req.body?.event;
  const paymentId = req.body?.object?.id;
  if (event !== 'payment.succeeded' && event !== 'payment.canceled') {
    res.status(200).send('OK');
    return;
  }
  if (typeof paymentId !== 'string' || !paymentId) {
    res.status(400).json({ error: 'Invalid payment id' });
    return;
  }

  let payment: YooKassaPayment;
  try {
    payment = await getYooKassaPayment(paymentId);
  } catch (err) {
    logger.error('YooKassa webhook verification failed', { paymentId, error: err instanceof Error ? err.message : String(err) });
    res.status(502).json({ error: 'Payment verification unavailable' });
    return;
  }
  if (payment.id !== paymentId) {
    res.status(400).json({ error: 'Payment id mismatch' });
    return;
  }
  if (payment.status === 'canceled') {
    try {
      await processCanceledPayment(payment);
      res.status(200).send('OK');
    } catch (err) {
      logger.error('YooKassa cancellation processing failed', { paymentId });
      res.status(500).json({ error: 'Cancellation processing failed' });
    }
    return;
  }
  if (event !== 'payment.succeeded' || payment.status !== 'succeeded' || !payment.paid || (payment.test && !config.yookassa.allowTest)) {
    res.status(200).send('OK');
    return;
  }

  const orderId = payment.metadata?.orderId;
  if (!orderId || !payment.metadata?.userId) {
    logger.error('YooKassa payment has no internal binding', { paymentId });
    res.status(200).send('OK');
    return;
  }

  try {
    const claim = await claimPaymentEvent(paymentId, orderId);
    if (claim !== 'claimed') {
      res.status(200).send('OK');
      return;
    }
    await processSucceededPayment(payment);
    res.status(200).send('OK');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error('YooKassa webhook processing failed', { paymentId, orderId, error: message });
    await markPaymentEventFailed(paymentId, err);
    const permanent = /MISMATCH|METADATA_INVALID|NOT_FOUND|UNKNOWN_PAYMENT_KIND/.test(message);
    res.status(permanent ? 200 : 500).json(permanent ? { status: 'ignored' } : { error: 'Payment processing failed' });
  }
}

router.post('/cancel', async (req: AuthRequest, res: Response) => {
  try {
    const subscription = await prisma.subscription.findUnique({
      where: { userId: req.userId },
      include: { user: { select: { email: true } } },
    });
    if (!subscription || (subscription.status !== 'ACTIVE' && !subscription.autoRenew)) {
      res.status(400).json({ error: 'Нет активной подписки' });
      return;
    }

    const cancelledAt = new Date();
    const updatedSubscription = await prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        status: 'CANCELLED',
        cancelledAt,
        autoRenew: false,
        yookassaPaymentMethodId: null,
        renewalConsentAt: null,
        renewalAttempts: 0,
        nextRenewalAttemptAt: null,
        renewalIdempotencyKey: null,
        renewalPaymentId: null,
        lastRenewalError: null,
      },
    });
    if (subscription.user) {
      const user = subscription.user;
      sendEmailOnce({
        dedupeKey: `sub_cancelled:sub:${subscription.id}:at:${cancelledAt.toISOString().slice(0, 10)}`,
        eventType: 'subscription_cancelled',
        recipientEmail: user.email,
        userId: req.userId,
        category: 'billing',
        payload: { subscriptionId: subscription.id, cancelledAt },
      }, () => sendSubscriptionCancelledEmail(user.email, updatedSubscription.currentPeriodEnd)).catch(() => {});
    }

    res.json({
      success: true,
      message: 'Подписка отменена. PRO доступен до конца оплаченного периода.',
      currentPeriodEnd: updatedSubscription.currentPeriodEnd,
    });
  } catch (err) {
    logger.error('Cancel subscription error:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

const webhookRouter = Router();
webhookRouter.post('/', handleWebhook);

export default router;
export { webhookRouter };
