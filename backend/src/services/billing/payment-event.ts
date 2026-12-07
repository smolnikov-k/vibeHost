/**
 * Каждый внешний webhook event получает уникальный providerEventId.
 * PaymentEvent и unique constraint обеспечивают однократную обработку
 * webhook ЮKassa при повторной доставке.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { PAYMENT_PROVIDER, PROCESSING_STALE_MS } from './period';

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export async function claimPaymentEvent(
  providerEventId: string,
  orderId?: string,
): Promise<'claimed' | 'processed' | 'inflight'> {
  try {
    await prisma.paymentEvent.create({
      data: {
        provider: PAYMENT_PROVIDER,
        providerEventId,
        orderId,
        status: 'PROCESSING',
      },
    });
    return 'claimed';
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }

  const existing = await prisma.paymentEvent.findUnique({
    where: {
      provider_providerEventId: {
        provider: PAYMENT_PROVIDER,
        providerEventId,
      },
    },
  });

  if (!existing) return 'inflight';
  if (existing.status === 'PROCESSED') return 'processed';

  const staleBefore = new Date(Date.now() - PROCESSING_STALE_MS);
  if (existing.status === 'PROCESSING' && existing.updatedAt > staleBefore) return 'inflight';

  await prisma.paymentEvent.update({
    where: {
      provider_providerEventId: {
        provider: PAYMENT_PROVIDER,
        providerEventId,
      },
    },
    data: {
      status: 'PROCESSING',
      orderId: orderId ?? existing.orderId,
      lastError: null,
    },
  });

  return 'claimed';
}

export async function markPaymentEventProcessed(
  providerEventId: string,
  note?: string,
): Promise<void> {
  await prisma.paymentEvent.update({
    where: {
      provider_providerEventId: {
        provider: PAYMENT_PROVIDER,
        providerEventId,
      },
    },
    data: {
      status: 'PROCESSED',
      processedAt: new Date(),
      lastError: note ?? null,
    },
  });
}

export async function markPaymentEventFailed(
  providerEventId: string,
  err: unknown,
): Promise<void> {
  await prisma.paymentEvent.update({
    where: {
      provider_providerEventId: {
        provider: PAYMENT_PROVIDER,
        providerEventId,
      },
    },
    data: {
      status: 'FAILED',
      lastError: err instanceof Error ? err.message.slice(0, 1000) : String(err).slice(0, 1000),
    },
  });
}
