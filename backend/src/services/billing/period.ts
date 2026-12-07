export const PAYMENT_PROVIDER = 'yookassa' as const;
export const PROCESSING_STALE_MS = 10 * 60 * 1000;

export const PRO_PRICE_RUB = parseInt(process.env.PRO_PRICE_1M || '386', 10);

export const ensureProPrice = (price?: number | null): number =>
  price && price > 0 ? price : PRO_PRICE_RUB;

export interface PeriodInfo {
  months: number;
  pricePerMonth: number;
  discount: number;
  total: number;
}

export type BillingPeriod = 1 | 3 | 6 | 12;
export const VALID_PERIODS: BillingPeriod[] = [1, 3, 6, 12];

export const BILLING_PERIODS: Record<BillingPeriod, PeriodInfo> = {
  1:  { months: 1,  pricePerMonth: parseInt(process.env.PRO_PRICE_1M || '386', 10),  discount: 0,  total: parseInt(process.env.PRO_TOTAL_1M || '386', 10) },
  3:  { months: 3,  pricePerMonth: parseInt(process.env.PRO_PRICE_3M || '367', 10),  discount: 5,  total: parseInt(process.env.PRO_TOTAL_3M || '1101', 10) },
  6:  { months: 6,  pricePerMonth: parseInt(process.env.PRO_PRICE_6M || '328', 10),  discount: 15, total: parseInt(process.env.PRO_TOTAL_6M || '1968', 10) },
  12: { months: 12, pricePerMonth: parseInt(process.env.PRO_PRICE_12M || '309', 10), discount: 20, total: parseInt(process.env.PRO_TOTAL_12M || '3708', 10) },
};

export function findPeriodByTotal(total: number): BillingPeriod | undefined {
  return VALID_PERIODS.find((p) => BILLING_PERIODS[p].total === total);
}
