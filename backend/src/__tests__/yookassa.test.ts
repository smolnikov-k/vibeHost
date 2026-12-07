import { describe, it, expect, vi, beforeEach } from 'vitest';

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
  },
}));

import { createYooKassaPayment, getYooKassaPayment } from '../services/yookassa';

const payment = {
  id: 'payment-test',
  status: 'pending',
  paid: false,
  test: false,
  amount: { value: '386.00', currency: 'RUB' },
  confirmation: { type: 'redirect', confirmation_url: 'https://pay.example.test/order' },
};

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(payment), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })));
});

describe('YooKassa API', () => {
  it('creates a payment with receipt and saves the method after consent', async () => {
    await createYooKassaPayment({
      amountRub: 386,
      description: 'Vibe Hosting PRO, 1 месяц',
      email: 'test@example.com',
      savePaymentMethod: true,
      idempotencyKey: 'test-idempotency',
      metadata: { orderId: 'sub-test', userId: 'user-test', kind: 'subscription', period: 1 },
    });
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://api.example.test/payments');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual(expect.objectContaining({ 'Idempotence-Key': 'test-idempotency' }));
    const body = JSON.parse(String(init?.body));
    expect(body.amount).toEqual({ value: '386.00', currency: 'RUB' });
    expect(body.capture).toBe(true);
    expect(body.save_payment_method).toBe(true);
    expect(body.receipt).toEqual({
      tax_system_code: 2,
      customer: { email: 'test@example.com' },
      items: [{
        description: 'Vibe Hosting PRO, 1 месяц',
        quantity: '1.00',
        amount: { value: '386.00', currency: 'RUB' },
        vat_code: 1,
        payment_mode: 'full_payment',
        payment_subject: 'service',
      }],
    });
    expect(body.confirmation).toEqual({ type: 'redirect', return_url: 'https://test.example.com/billing/success' });
  });

  it('uses a saved method for off-session renewal without redirect', async () => {
    await createYooKassaPayment({
      amountRub: 1101,
      description: 'Vibe Hosting PRO, 3 мес., автопродление',
      email: 'test@example.com',
      paymentMethodId: 'pm_saved',
      metadata: { orderId: 'sub-test', userId: 'user-test', kind: 'subscription', period: 3, recurring: true },
    });
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.payment_method_id).toBe('pm_saved');
    expect(body.confirmation).toBeUndefined();
    expect(body.save_payment_method).toBeUndefined();
    expect(body.metadata.recurring).toBe('true');
  });

  it('loads a payment by id', async () => {
    await getYooKassaPayment('payment-test');
    expect(fetch).toHaveBeenCalledWith('https://api.example.test/payments/payment-test', expect.objectContaining({
      signal: expect.any(AbortSignal),
    }));
  });

  it('surfaces API errors', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ description: 'Invalid request' }), { status: 400 }));
    await expect(getYooKassaPayment('payment-test')).rejects.toThrow('YooKassa API: Invalid request');
  });
});
