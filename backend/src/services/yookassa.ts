import { config } from '../config';

export type YooKassaPaymentKind = 'subscription' | 'ai_pack';

export interface YooKassaPaymentMetadata {
  orderId: string;
  userId: string;
  kind: YooKassaPaymentKind;
  period?: number;
  pack?: number;
  recurring?: boolean;
  autoRenew?: boolean;
}

export interface YooKassaPayment {
  id: string;
  status: 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';
  paid: boolean;
  test?: boolean;
  amount: { value: string; currency: string };
  description?: string;
  metadata?: Record<string, string>;
  confirmation?: { type: string; confirmation_url?: string };
  payment_method?: { id?: string; saved?: boolean };
  cancellation_details?: { party?: string; reason?: string };
  [key: string]: unknown;
}

interface CreateYooKassaPaymentInput {
  amountRub: number;
  description: string;
  email: string;
  metadata: YooKassaPaymentMetadata;
  savePaymentMethod?: boolean;
  paymentMethodId?: string;
  idempotencyKey?: string;
}

export function yooKassaConfigured(): boolean {
  return Boolean(config.yookassa.shopId && config.yookassa.secretKey);
}

function authorization(): string {
  return `Basic ${Buffer.from(`${config.yookassa.shopId}:${config.yookassa.secretKey}`).toString('base64')}`;
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { description: text.slice(0, 500) }; }
  if (!response.ok) {
    const description = typeof body.description === 'string' ? body.description : `HTTP ${response.status}`;
    throw new Error(`YooKassa API: ${description}`);
  }
  return body;
}

export async function createYooKassaPayment(input: CreateYooKassaPaymentInput): Promise<YooKassaPayment> {
  if (!yooKassaConfigured()) throw new Error('YooKassa is not configured');
  const value = input.amountRub.toFixed(2);
  const description = input.description.slice(0, 128);
  const metadata = Object.fromEntries(
    Object.entries(input.metadata)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, String(item)]),
  );
  const paymentData: Record<string, unknown> = {
    amount: { value, currency: 'RUB' },
    capture: true,
    description,
    metadata,
    receipt: {
      tax_system_code: config.yookassa.taxSystemCode,
      customer: { email: input.email },
      items: [{
        description,
        quantity: '1.00',
        amount: { value, currency: 'RUB' },
        vat_code: config.yookassa.vatCode,
        payment_mode: 'full_payment',
        payment_subject: 'service',
      }],
    },
  };
  if (input.savePaymentMethod) paymentData.save_payment_method = true;
  if (input.paymentMethodId) {
    paymentData.payment_method_id = input.paymentMethodId;
  } else {
    paymentData.confirmation = { type: 'redirect', return_url: `${config.frontendUrl}/billing/success` };
  }

  const response = await fetch(`${config.yookassa.apiUrl}/payments`, {
    method: 'POST',
    headers: {
      Authorization: authorization(),
      'Idempotence-Key': input.idempotencyKey || crypto.randomUUID(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(paymentData),
    signal: AbortSignal.timeout(15000),
  });

  const payment = await readResponse(response) as unknown as YooKassaPayment;
  if (!payment.id) throw new Error('YooKassa API: invalid payment id');
  if (!input.paymentMethodId) {
    const confirmationUrl = payment.confirmation?.confirmation_url;
    if (payment.confirmation?.type !== 'redirect' || !confirmationUrl?.startsWith('https://')) {
      throw new Error('YooKassa API: invalid redirect confirmation');
    }
  }
  return payment;
}

export async function getYooKassaPayment(paymentId: string): Promise<YooKassaPayment> {
  if (!yooKassaConfigured()) throw new Error('YooKassa is not configured');
  if (!/^[a-zA-Z0-9-]+$/.test(paymentId)) throw new Error('YooKassa API: invalid payment id');
  const response = await fetch(`${config.yookassa.apiUrl}/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: authorization() },
    signal: AbortSignal.timeout(15000),
  });
  return await readResponse(response) as unknown as YooKassaPayment;
}
