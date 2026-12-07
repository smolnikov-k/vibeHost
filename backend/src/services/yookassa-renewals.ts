import { prisma } from '../lib/prisma';
import { config } from '../config';
import logger from './logger';
import { sendEmailOnce } from './email-events.service';
import { sendSubscriptionAutoRenewReminderEmail } from './email.service';
import { createYooKassaPayment, getYooKassaPayment } from './yookassa';
import { BILLING_PERIODS, VALID_PERIODS, BillingPeriod } from './billing/period';
import { claimPaymentEvent, markPaymentEventFailed } from './billing/payment-event';
import { processSucceededPayment, processCanceledPayment } from '../routes/billing';

interface RenewalResult {
  charged: number;
  failed: number;
  pending: number;
  errors: number;
}

async function claimRenewal(subscriptionId: string, now: Date) {
  const current = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: { user: { select: { id: true, email: true, plan: true } } },
  });
  if (!current?.currentPeriodEnd) return null;
  if (current.renewalIdempotencyKey) return current;
  const attempt = current.renewalAttempts + 1;
  const idempotencyKey = `renewal:${current.id}:${current.currentPeriodEnd.toISOString()}:${attempt}`;
  const claimed = await prisma.subscription.updateMany({
    where: {
      id: current.id,
      autoRenew: true,
      renewalIdempotencyKey: null,
      currentPeriodEnd: current.currentPeriodEnd,
    },
    data: {
      renewalAttempts: attempt,
      nextRenewalAttemptAt: new Date(now.getTime() + 86400000),
      renewalIdempotencyKey: idempotencyKey,
    },
  });
  if (!claimed.count) return null;
  return prisma.subscription.findUnique({
    where: { id: current.id },
    include: { user: { select: { id: true, email: true, plan: true } } },
  });
}

async function recordError(subscriptionId: string, now: Date, attempts: number, error: string) {
  await prisma.subscription.update({
    where: { id: subscriptionId },
    data: {
      autoRenew: attempts >= 3 ? false : undefined,
      renewalConsentAt: attempts >= 3 ? null : undefined,
      lastRenewalError: error.slice(0, 200),
      nextRenewalAttemptAt: new Date(now.getTime() + 900000),
    },
  });
}

export async function processDueRenewals(now = new Date()): Promise<RenewalResult> {
  const result: RenewalResult = { charged: 0, failed: 0, pending: 0, errors: 0 };
  if (!config.yookassa.recurringEnabled) return result;
  const candidates = await prisma.subscription.findMany({
    where: {
      autoRenew: true,
      yookassaPaymentMethodId: { not: null },
      status: { in: ['ACTIVE', 'PAST_DUE'] },
      currentPeriodEnd: { lte: now },
      renewalAttempts: { lt: 3 },
      OR: [
        { nextRenewalAttemptAt: null },
        { nextRenewalAttemptAt: { lte: now } },
        { renewalIdempotencyKey: { not: null } },
      ],
    },
    include: { user: { select: { id: true, email: true, plan: true } } },
    take: 50,
  });

  for (const candidate of candidates) {
    const period = candidate.billingPeriod as BillingPeriod;
    if (!VALID_PERIODS.includes(period)) {
      await recordError(candidate.id, now, candidate.renewalAttempts, 'period_missing');
      result.errors += 1;
      continue;
    }
    const subscription = await claimRenewal(candidate.id, now);
    if (!subscription?.renewalIdempotencyKey) continue;
    const paymentMethodId = subscription.yookassaPaymentMethodId;
    if (!paymentMethodId || !subscription.renewalConsentAt) continue;
    let claimed = false;
    try {
      const payment = subscription.renewalPaymentId
        ? await getYooKassaPayment(subscription.renewalPaymentId)
        : await createYooKassaPayment({
          amountRub: BILLING_PERIODS[period].total,
          description: `Vibe Hosting PRO, ${period} мес., автопродление`,
          email: subscription.user.email,
          paymentMethodId,
          idempotencyKey: subscription.renewalIdempotencyKey,
          metadata: {
            orderId: subscription.id,
            userId: subscription.userId,
            kind: 'subscription',
            period,
            recurring: true,
          },
        });
      if (!subscription.renewalPaymentId && payment.id) {
        await prisma.subscription.update({
          where: { id: subscription.id },
          data: { renewalPaymentId: payment.id },
        });
      }
      if (payment.status === 'canceled') {
        const recorded = await processCanceledPayment(payment);
        if (recorded) result.failed += 1;
        else result.errors += 1;
        continue;
      }
      if (payment.status !== 'succeeded' || !payment.paid || (payment.test && !config.yookassa.allowTest)) {
        await prisma.subscription.update({
          where: { id: subscription.id },
          data: { nextRenewalAttemptAt: new Date(now.getTime() + 900000) },
        });
        result.pending += 1;
        continue;
      }
      const claim = await claimPaymentEvent(payment.id, subscription.id);
      claimed = claim === 'claimed';
      if (claimed) {
        await processSucceededPayment(payment);
        result.charged += 1;
      }
    } catch (error) {
      if (claimed && subscription.renewalPaymentId) {
        await markPaymentEventFailed(subscription.renewalPaymentId, error);
      }
      await recordError(subscription.id, now, subscription.renewalAttempts, error instanceof Error ? error.message : String(error));
      result.errors += 1;
      logger.error('YooKassa renewal failed', {
        subscriptionId: subscription.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}

export async function sendRenewalReminders(now = new Date()): Promise<number> {
  if (!config.yookassa.recurringEnabled) return 0;
  const subscriptions = await prisma.subscription.findMany({
    where: {
      autoRenew: true,
      status: 'ACTIVE',
      currentPeriodEnd: { gt: now, lte: new Date(now.getTime() + 3 * 86400000) },
      renewalReminderSentAt: null,
    },
    include: { user: { select: { email: true } } },
    take: 100,
  });
  let sent = 0;
  for (const subscription of subscriptions) {
    const period = subscription.billingPeriod as BillingPeriod;
    if (!VALID_PERIODS.includes(period) || !subscription.currentPeriodEnd) continue;
    const info = BILLING_PERIODS[period];
    const result = await sendEmailOnce({
      dedupeKey: `sub_auto_renew_reminder:sub:${subscription.id}:period:${subscription.currentPeriodEnd.toISOString()}`,
      eventType: 'subscription_auto_renew_reminder',
      recipientEmail: subscription.user.email,
      userId: subscription.userId,
      category: 'billing',
      payload: { subscriptionId: subscription.id, currentPeriodEnd: subscription.currentPeriodEnd },
    }, () => sendSubscriptionAutoRenewReminderEmail(
      subscription.user.email,
      info.total,
      period,
      subscription.currentPeriodEnd!,
    )).catch(() => null);
    if (result?.sent) {
      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { renewalReminderSentAt: now },
      });
      sent += 1;
    }
  }
  return sent;
}
