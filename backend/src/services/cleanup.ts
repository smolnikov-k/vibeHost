import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import {
  sendSubscriptionExpiringEmail,
  sendSubscriptionExpiredEmail,
} from './email.service';
import { sendEmailOnce } from './email-events.service';
import logger from './logger';
import { processDueRenewals, sendRenewalReminders } from './yookassa-renewals';
import { reconcileLiveSites } from './site-reconciler.service';

const INTERVAL_MS = 15 * 60 * 1000; // 15 минут

function dateKey(date: Date | null | undefined): string {
  if (!date) return 'none';
  return date.toISOString().slice(0, 10);
}

async function runCleanup() {
  try {
    await reconcileLiveSites().catch((err) => {
      logger.error('Periodic site reconcile failed', { error: err instanceof Error ? err.message : String(err) });
    });
    const now = new Date();
    const threeDaysFromNow = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
    await processDueRenewals(now).catch((err) => {
      logger.error('YooKassa renewal worker failed', { error: err instanceof Error ? err.message : String(err) });
    });
    await sendRenewalReminders(now).catch((err) => {
      logger.error('YooKassa renewal reminders failed', { error: err instanceof Error ? err.message : String(err) });
    });

    // ─── Subscription: expiring in <=3 days ───────────────────
    const expiringSubs = await prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        autoRenew: false,
        currentPeriodEnd: { gt: now, lte: threeDaysFromNow },
      },
      include: { user: true },
    });

    for (const sub of expiringSubs) {
      if (!sub.currentPeriodEnd) continue;
      const daysLeft = Math.ceil((sub.currentPeriodEnd.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
      const dedupeKey = `sub_expiring:sub:${sub.id}:period:${dateKey(sub.currentPeriodEnd)}:d${daysLeft}`;

      try {
        const result = await sendEmailOnce({
          dedupeKey,
          eventType: 'subscription_expiring',
          recipientEmail: sub.user.email,
          userId: sub.userId,
          category: 'billing',
          payload: { subId: sub.id, periodEnd: sub.currentPeriodEnd, daysLeft },
        }, () => sendSubscriptionExpiringEmail(sub.user.email, daysLeft, sub.currentPeriodEnd!));

        if (result.sent) {
          logger.info(`Cleanup: отправлено напоминание об истечении подписки для ${sub.userId} (${daysLeft} дн.)`);
        }
      } catch (err) {
        logger.warn('Cleanup: failed to send subscription-expiring email', {
          userId: sub.userId,
          subId: sub.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // ─── Subscription: expired ACTIVE/CANCELLED → downgrade immediately ───
    const expiredImmediate = await prisma.subscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'CANCELLED'] },
        currentPeriodEnd: { lt: now },
      },
      include: { user: true },
    });

    if (expiredImmediate.length > 0) {
      logger.info(`Cleanup: найдено ${expiredImmediate.length} просроченных подписок (ACTIVE/CANCELLED)`);
    }

    for (const sub of expiredImmediate) {
      if (sub.autoRenew && sub.yookassaPaymentMethodId && sub.renewalAttempts < 3 && sub.status === 'ACTIVE') continue;

      const nextStatus = sub.status === 'CANCELLED' ? 'INACTIVE' : 'PAST_DUE';
      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: sub.id },
          data: { status: nextStatus },
        }),
        ...(sub.user.plan !== 'FREE' ? [
          prisma.user.update({
            where: { id: sub.userId },
            data: {
              plan: 'FREE',
              storageLimit: BigInt(config.free.maxTotalStorage),
            },
          }),
        ] : []),
      ]);

      const dedupeKey = `sub_expired:sub:${sub.id}:period:${dateKey(sub.currentPeriodEnd)}`;
      try {
        await sendEmailOnce({
          dedupeKey,
          eventType: 'subscription_expired',
          recipientEmail: sub.user.email,
          userId: sub.userId,
          category: 'billing',
          payload: { subId: sub.id, periodEnd: sub.currentPeriodEnd },
        }, () => sendSubscriptionExpiredEmail(sub.user.email));
      } catch (err) {
        logger.warn('Cleanup: failed to send subscription-expired email', {
          userId: sub.userId,
          subId: sub.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      logger.info(`Cleanup: пользователь ${sub.userId} переведён в ${nextStatus}/FREE (подписка истекла ${sub.currentPeriodEnd?.toISOString()})`);
    }

    // ─── Subscription: expired PAST_DUE → finalize to INACTIVE after 3-day grace period ───
    const gracePeriodMs = 3 * 24 * 60 * 60 * 1000;
    const graceDeadline = new Date(now.getTime() - gracePeriodMs);

    const expiredPastDue = await prisma.subscription.findMany({
      where: {
        status: 'PAST_DUE',
        currentPeriodEnd: { lt: graceDeadline },
      },
      include: { user: true },
    });

    if (expiredPastDue.length > 0) {
      logger.info(`Cleanup: найдено ${expiredPastDue.length} просроченных PAST_DUE подписок (grace period истёк)`);
    }

    for (const sub of expiredPastDue) {
      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: sub.id },
          data: { status: 'INACTIVE' },
        }),
        ...(sub.user.plan !== 'FREE' ? [
          prisma.user.update({
            where: { id: sub.userId },
            data: {
              plan: 'FREE',
              storageLimit: BigInt(config.free.maxTotalStorage),
            },
          }),
        ] : []),
      ]);

      const dedupeKey = `sub_expired_grace:sub:${sub.id}:period:${dateKey(sub.currentPeriodEnd)}`;
      try {
        await sendEmailOnce({
          dedupeKey,
          eventType: 'subscription_expired',
          recipientEmail: sub.user.email,
          userId: sub.userId,
          category: 'billing',
          payload: { subId: sub.id, periodEnd: sub.currentPeriodEnd, graceExpired: true },
        }, () => sendSubscriptionExpiredEmail(sub.user.email));
      } catch (err) {
        logger.warn('Cleanup: failed to send grace-expired email', {
          userId: sub.userId,
          subId: sub.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }

      logger.info(`Cleanup: пользователь ${sub.userId} переведён на FREE после grace period (подписка истекла ${sub.currentPeriodEnd?.toISOString()})`);
    }

    // ─── Page views: delete older than 90 days ─────────────────
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
    const deletedViews = await prisma.pageView.deleteMany({
      where: { createdAt: { lt: ninetyDaysAgo } },
    });
    if (deletedViews.count > 0) {
      logger.info(`Cleanup: удалено ${deletedViews.count} page_views старше 90 дней`);
    }

    // ─── Ameli Studio: failed archives (>24h) & stale drafts (>7d) ───
    const failedDir = config.ameli.failedUploadsDir;
    if (fs.existsSync(failedDir)) {
      const failedCutoff = now.getTime() - 24 * 60 * 60 * 1000;
      for (const name of fs.readdirSync(failedDir)) {
        const full = path.join(failedDir, name);
        try {
          const st = fs.statSync(full);
          if (st.isFile() && st.mtimeMs < failedCutoff) {
            fs.unlinkSync(full);
          }
        } catch { /* ignore */ }
      }
    }

    const draftsDir = config.ameli.draftsDir;
    if (fs.existsSync(draftsDir)) {
      const draftCutoff = now.getTime() - 7 * 24 * 60 * 60 * 1000;
      for (const name of fs.readdirSync(draftsDir)) {
        const full = path.join(draftsDir, name);
        try {
          const st = fs.statSync(full);
          if (st.isDirectory() && st.mtimeMs < draftCutoff) {
            fs.rmSync(full, { recursive: true, force: true });
          }
        } catch { /* ignore */ }
      }
    }

  } catch (err) {
    logger.error('Cleanup worker error:', err);
  }
}

export function runCleanupWorker() {
  logger.info('Cleanup worker запущен (интервал 15 мин)');
  void runCleanup();
  setInterval(() => void runCleanup(), INTERVAL_MS);
}
