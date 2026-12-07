import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { type Request, type Response, type NextFunction } from 'express';
import request from 'supertest';
import { Prisma } from '@prisma/client';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    paymentEvent: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../config', () => ({
  config: {
    yookassa: {
      shopId: 'shop-test',
      secretKey: 'secret-test',
      apiUrl: 'https://api.example.test',
      vatCode: 1,
      taxSystemCode: 2,
      allowTest: false,
      recurringEnabled: true,
    },
    frontendUrl: 'https://test.example.com',
    pro: { maxTotalStorage: 1073741824 },
    free: { maxTotalStorage: 52428800 },
  },
}));
vi.mock('../services/yookassa', () => ({
  createYooKassaPayment: vi.fn(),
  getYooKassaPayment: vi.fn(),
  yooKassaConfigured: vi.fn(() => true),
}));
vi.mock('../services/email.service', () => ({
  sendProUpgradeEmail: vi.fn().mockResolvedValue(undefined),
  sendSubscriptionCancelledEmail: vi.fn().mockResolvedValue(undefined),
  sendSubscriptionRenewedEmail: vi.fn().mockResolvedValue(undefined),
  sendSubscriptionAutoRenewReminderEmail: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../services/email-events.service', () => ({
  sendEmailOnce: vi.fn().mockResolvedValue({ sent: false }),
}));
vi.mock('../services/referral', () => ({
  processProSubscriptionReferralReward: vi.fn().mockResolvedValue(undefined),
  processAiPackReferralReward: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../services/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import billingRouter, { webhookRouter, processSucceededPayment, processCanceledPayment } from '../routes/billing';
import { createYooKassaPayment, getYooKassaPayment, type YooKassaPayment } from '../services/yookassa';
import { BILLING_PERIODS, VALID_PERIODS, type BillingPeriod } from '../services/billing/period';
import { processDueRenewals } from '../services/yookassa-renewals';
import { config } from '../config';

const USER_ID = 'cltest_user_001';
const SUB_ID = 'cltest_sub_001';
const PAYMENT_ID = '2f8f5f50-0000-5000-8000-000000000001';

function makeSub(overrides: Record<string, unknown> = {}) {
  return {
    id: SUB_ID,
    userId: USER_ID,
    status: 'INACTIVE',
    priceRub: 386,
    billingPeriod: 1,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelledAt: null,
    autoRenew: false,
    renewalConsentAt: null,
    renewalAttempts: 0,
    nextRenewalAttemptAt: null,
    renewalIdempotencyKey: null,
    renewalPaymentId: null,
    lastRenewalError: null,
    yookassaPaymentMethodId: null,
    user: {
      id: USER_ID,
      email: 'test@example.com',
      displayName: 'Test User',
      plan: 'FREE',
    },
    ...overrides,
  };
}

function makePayment(overrides: Partial<YooKassaPayment> = {}): YooKassaPayment {
  return {
    id: PAYMENT_ID,
    status: 'succeeded',
    paid: true,
    test: false,
    amount: { value: '386.00', currency: 'RUB' },
    metadata: { orderId: SUB_ID, userId: USER_ID, kind: 'subscription', period: '1' },
    payment_method: { id: 'pm_test', saved: false },
    ...overrides,
  } as YooKassaPayment;
}

function createTestApp(): any {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { userId: string }).userId = USER_ID;
    next();
  });
  app.use('/api/billing/webhook', webhookRouter);
  app.use('/api/billing', billingRouter);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(config.yookassa, { recurringEnabled: true });
  mockPrisma.$transaction.mockImplementation(async (input) => {
    if (Array.isArray(input)) return Promise.all(input);
    return input(mockPrisma);
  });
  mockPrisma.paymentEvent.create.mockResolvedValue({ id: 'evt1' });
  mockPrisma.paymentEvent.update.mockResolvedValue({});
  mockPrisma.paymentEvent.upsert.mockResolvedValue({});
  mockPrisma.subscription.update.mockImplementation(async ({ data }) => ({ ...makeSub(), ...data }));
  mockPrisma.subscription.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.subscription.upsert.mockResolvedValue(makeSub());
  mockPrisma.subscription.findUnique.mockResolvedValue(makeSub());
  mockPrisma.subscription.findMany.mockResolvedValue([]);
  mockPrisma.user.findUnique.mockResolvedValue(makeSub().user);
  mockPrisma.user.update.mockResolvedValue({});
  vi.mocked(createYooKassaPayment).mockResolvedValue(makePayment({
    status: 'pending',
    paid: false,
    confirmation: { type: 'redirect', confirmation_url: 'https://pay.example.test/order' },
  }));
  vi.mocked(getYooKassaPayment).mockResolvedValue(makePayment());
});

describe('YooKassa checkout', () => {
  it.each(VALID_PERIODS)('creates PRO payment for %s months with the exact total', async (period) => {
    const res = await request(createTestApp()).post('/api/billing/create-payment').send({ period, autoRenew: false });
    expect(res.status).toBe(200);
    expect(res.body.paymentUrl).toBe('https://pay.example.test/order');
    expect(createYooKassaPayment).toHaveBeenCalledWith(expect.objectContaining({
      amountRub: BILLING_PERIODS[period].total,
      savePaymentMethod: false,
      metadata: expect.objectContaining({ orderId: SUB_ID, userId: USER_ID, kind: 'subscription', period }),
    }));
  });

  it('saves the payment method when auto-renew is explicitly enabled', async () => {
    const res = await request(createTestApp()).post('/api/billing/create-payment').send({ period: 3, autoRenew: true });
    expect(res.status).toBe(200);
    expect(createYooKassaPayment).toHaveBeenCalledWith(expect.objectContaining({
      amountRub: BILLING_PERIODS[3].total,
      savePaymentMethod: true,
    }));
    expect(mockPrisma.subscription.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ renewalConsentAt: expect.any(Date) }),
    }));
  });

  it.each([10, 50] as const)('creates AI pack payment for %s credits', async (pack) => {
    const res = await request(createTestApp()).post('/api/billing/create-ai-pack').send({ pack: String(pack) });
    expect(res.status).toBe(200);
    expect(createYooKassaPayment).toHaveBeenCalledWith(expect.objectContaining({
      amountRub: pack === 10 ? 99 : 399,
      metadata: expect.objectContaining({ kind: 'ai_pack', pack, userId: USER_ID }),
    }));
  });
});

describe('YooKassa fulfillment', () => {
  it.each(VALID_PERIODS)('activates PRO for %s months exactly once', async (period) => {
    await processSucceededPayment(makePayment({
      amount: { value: BILLING_PERIODS[period].total.toFixed(2), currency: 'RUB' },
      metadata: { orderId: SUB_ID, userId: USER_ID, kind: 'subscription', period: String(period) },
    }));
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'ACTIVE', billingPeriod: period }),
    }));
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ plan: 'PRO' }),
    }));
    expect(mockPrisma.paymentEvent.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'PROCESSED' }),
    }));
  });

  it('stores a saved method only after user consent and successful payment', async () => {
    mockPrisma.subscription.findUnique.mockResolvedValue(makeSub({ renewalConsentAt: new Date() }));
    await processSucceededPayment(makePayment({ payment_method: { id: 'pm_saved', saved: true } }));
    expect(mockPrisma.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ autoRenew: true, yookassaPaymentMethodId: 'pm_saved' }),
    }));
  });

  it.each([10, 50] as const)('adds %s AI credits', async (pack) => {
    await processSucceededPayment(makePayment({
      amount: { value: pack === 10 ? '99.00' : '399.00', currency: 'RUB' },
      metadata: { orderId: 'aipack_test', userId: USER_ID, kind: 'ai_pack', pack: String(pack) },
    }));
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { aiCredits: { increment: pack } },
    }));
  });

  it('rejects a wrong amount without granting access', async () => {
    await expect(processSucceededPayment(makePayment({ amount: { value: '1.00', currency: 'RUB' } })))
      .rejects.toThrow('YOOKASSA_AMOUNT_OR_PLAN_MISMATCH');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('does not process a duplicate webhook', async () => {
    mockPrisma.paymentEvent.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      { code: 'P2002', clientVersion: '6.0.0' },
    ));
    mockPrisma.paymentEvent.findUnique.mockResolvedValue({ status: 'PROCESSED', updatedAt: new Date() });
    const res = await request(createTestApp())
      .post('/api/billing/webhook')
      .send({ event: 'payment.succeeded', object: { id: PAYMENT_ID } });
    expect(res.status).toBe(200);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('verifies webhook payment through the API before fulfillment', async () => {
    const res = await request(createTestApp())
      .post('/api/billing/webhook')
      .send({ event: 'payment.succeeded', object: { id: PAYMENT_ID } });
    expect(res.status).toBe(200);
    expect(getYooKassaPayment).toHaveBeenCalledWith(PAYMENT_ID);
    expect(mockPrisma.paymentEvent.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ provider: 'yookassa', providerEventId: PAYMENT_ID }),
    }));
  });
});

describe('Cancellation and renewals', () => {
  it('cancels auto-renew but preserves the paid period', async () => {
    const currentPeriodEnd = new Date('2027-01-01T00:00:00Z');
    mockPrisma.subscription.findUnique.mockResolvedValue(makeSub({ status: 'ACTIVE', currentPeriodEnd, autoRenew: true }));
    mockPrisma.subscription.update.mockImplementation(async ({ data }) => ({
      ...makeSub({ status: 'ACTIVE', currentPeriodEnd, autoRenew: true }),
      ...data,
    }));
    const res = await request(createTestApp()).post('/api/billing/cancel').send({});
    expect(res.status).toBe(200);
    expect(res.body.currentPeriodEnd).toBe(currentPeriodEnd.toISOString());
    expect(mockPrisma.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.not.objectContaining({ currentPeriodEnd }),
    }));
    expect(mockPrisma.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ autoRenew: false, yookassaPaymentMethodId: null, status: 'CANCELLED' }),
    }));
  });

  it('stops renewals when the user revokes permission', async () => {
    mockPrisma.subscription.findUnique.mockResolvedValue(makeSub({
      autoRenew: true,
      renewalAttempts: 1,
      renewalPaymentId: PAYMENT_ID,
      yookassaPaymentMethodId: 'pm_saved',
      renewalConsentAt: new Date(),
    }));
    const recorded = await processCanceledPayment(makePayment({
      status: 'canceled',
      paid: false,
      metadata: { orderId: SUB_ID, userId: USER_ID, kind: 'subscription', period: '1', recurring: 'true' },
      cancellation_details: { reason: 'permission_revoked' },
    }));
    expect(recorded).toBe(true);
    expect(mockPrisma.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ autoRenew: false, yookassaPaymentMethodId: null, renewalConsentAt: null }),
    }));
  });

  it('charges a due subscription with its saved method and chosen period', async () => {
    const renewal = makeSub({
      status: 'ACTIVE',
      autoRenew: true,
      billingPeriod: 3,
      currentPeriodEnd: new Date(Date.now() - 1000),
      renewalAttempts: 1,
      renewalConsentAt: new Date(),
      renewalIdempotencyKey: 'renewal:test:1',
      yookassaPaymentMethodId: 'pm_saved',
    });
    mockPrisma.subscription.findMany.mockResolvedValue([renewal]);
    mockPrisma.subscription.findUnique.mockResolvedValue(renewal);
    vi.mocked(createYooKassaPayment).mockResolvedValue(makePayment({
      amount: { value: BILLING_PERIODS[3].total.toFixed(2), currency: 'RUB' },
      metadata: { orderId: SUB_ID, userId: USER_ID, kind: 'subscription', period: '3', recurring: 'true' },
      payment_method: { id: 'pm_saved', saved: true },
    }));
    const result = await processDueRenewals(new Date());
    expect(result.charged).toBe(1);
    expect(createYooKassaPayment).toHaveBeenCalledWith(expect.objectContaining({
      amountRub: BILLING_PERIODS[3].total,
      paymentMethodId: 'pm_saved',
      idempotencyKey: 'renewal:test:1',
    }));
  });

  it('does not charge when recurring is disabled', async () => {
    Object.assign(config.yookassa, { recurringEnabled: false });
    const result = await processDueRenewals(new Date());
    expect(result).toEqual({ charged: 0, failed: 0, pending: 0, errors: 0 });
    expect(createYooKassaPayment).not.toHaveBeenCalled();
  });
});
