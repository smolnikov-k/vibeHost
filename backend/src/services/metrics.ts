/**
 * Prometheus metrics для vibe-backend.
 *
 * Endpoint /metrics в Prometheus exposition format. Доступ ограничен nginx
 * (только из 127.0.0.1) — наружу не пробрасываем, чтобы не утечь internals.
 *
 * Метрики:
 * - Default Node.js (heap, gc, event-loop lag) от prom-client
 * - vibe_deploys_total{result} — counter (success/failed/recovered/stalled)
 * - vibe_payments_total{type,outcome} — counter
 * - vibe_referral_rewards_total{type} — counter
 *
 * HTTP-request-level метрики (latency, count by route) убраны из этого этапа —
 * требуют middleware c express-типами, которые в текущем tsconfig конфликтуют
 * с DOM Response. Если нужны — добавим после fix tsconfig.
 */
import client from 'prom-client';

export const register = new client.Registry();
register.setDefaultLabels({ service: 'vibe-backend' });
client.collectDefaultMetrics({ register });

export const deploysTotal = new client.Counter({
  name: 'vibe_deploys_total',
  help: 'Deploy attempts grouped by result',
  labelNames: ['result'] as const,
  registers: [register],
});

export const paymentsTotal = new client.Counter({
  name: 'vibe_payments_total',
  help: 'Payment events by type and outcome',
  labelNames: ['type', 'outcome'] as const,
  registers: [register],
});

export const referralRewardsTotal = new client.Counter({
  name: 'vibe_referral_rewards_total',
  help: 'Referral rewards granted',
  labelNames: ['type'] as const,
  registers: [register],
});

/**
 * Возвращает текущие метрики в Prometheus exposition format.
 * Используется как тело /metrics endpoint'а — но сам endpoint объявлен
 * в app/create-app.ts через app.get() с inline-handler'ом, чтобы избежать
 * express type-конфликта.
 */
export async function getMetricsBody(): Promise<{ contentType: string; body: string }> {
  return {
    contentType: register.contentType,
    body: await register.metrics(),
  };
}
