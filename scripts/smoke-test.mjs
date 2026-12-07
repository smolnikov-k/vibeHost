#!/usr/bin/env node
/**
 * VibeHosting pre-deploy smoke-test.
 * Прогон ≤30 секунд через playwright (chromium headless).
 *
 * Запуск:
 *   node /root/vibecode/vibe-hosting/scripts/smoke-test.mjs
 *
 * Exit codes:
 *   0 — все проверки прошли
 *   1 — хоть одна упала (вывод выше — каждый шаг помечен PASS/FAIL)
 *
 * Что проверяется:
 *   1. /api/health — backend жив
 *   2. /                — главная отдаёт 200 и содержит "VibeHosting"
 *   3. /pricing         — страница цен SSR
 *   4. /blog            — список блог-постов в SSR (краулерам видно)
 *   5. /offer           — оферта с реквизитами действующего ИП
 *   6. /login           — форма входа интерактивна
 *
 * Запускается из cron каждые 30 мин на проде; при failure тулза-обёртка
 * (smoke-test.sh) шлёт алерт в Telegram через /root/asistnoob/alerts/tg-send.sh.
 */
import { chromium } from 'playwright';

const BASE = process.env.SMOKE_BASE || 'https://hostingvibe.ru';
const TIMEOUT = 15_000;

const checks = [
  { name: 'API health',
    run: async (page) => {
      const r = await page.request.get(`${BASE}/api/health`, { timeout: TIMEOUT });
      if (r.status() !== 200) throw new Error(`status ${r.status()}`);
    },
  },
  { name: 'Landing has "VibeHosting"',
    run: async (page) => {
      await page.goto(BASE, { timeout: TIMEOUT, waitUntil: 'domcontentloaded' });
      const html = await page.content();
      if (!/VibeHosting/.test(html)) throw new Error('VibeHosting не найден в HTML');
    },
  },
  { name: '/pricing has "386 ₽"',
    run: async (page) => {
      await page.goto(`${BASE}/pricing`, { timeout: TIMEOUT, waitUntil: 'domcontentloaded' });
      const html = await page.content();
      if (!html.includes('386')) throw new Error('цена 386 не найдена');
    },
  },
  { name: '/blog SSR — есть ссылки на статьи',
    run: async (page) => {
      const r = await page.request.get(`${BASE}/blog`, { timeout: TIMEOUT });
      const html = await r.text();
      const links = (html.match(/href="\/blog\/[a-z0-9-]+"/g) || []);
      if (links.length < 3) throw new Error(`в SSR блога < 3 ссылок на посты (нашёл ${links.length})`);
    },
  },
  { name: '/offer — корректный налоговый статус',
    run: async (page) => {
      const r = await page.request.get(`${BASE}/offer`, { timeout: TIMEOUT });
      const html = await r.text();
      if (!/ИП Смольников Кирилл Георгиевич/.test(html)) throw new Error('действующее название ИП не найдено на /offer');
      if (!/027320091965/.test(html) || !/326028000236457/.test(html)) throw new Error('ИНН или ОГРНИП не найден на /offer');
      if (/самозанят|Кирилл Витальевич/i.test(html)) throw new Error('на /offer остался прежний налоговый статус');
    },
  },
  { name: '/login форма доступна',
    run: async (page) => {
      await page.goto(`${BASE}/login`, { timeout: TIMEOUT, waitUntil: 'domcontentloaded' });
      // Страница рендерится на клиенте: сразу после domcontentloaded формы ещё нет.
      // isVisible() не ждёт, поэтому проверка была гонкой и падала на медленном прогоне.
      const emailInput = page.locator('input[type="email"], input[name="email"]').first();
      await emailInput.waitFor({ state: 'visible', timeout: TIMEOUT });
    },
  },
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ userAgent: 'VibeHostingSmokeBot/1.0' });
  const page = await ctx.newPage();
  let failed = 0;
  for (const c of checks) {
    const t0 = Date.now();
    try {
      await c.run(page);
      console.log(`PASS  ${c.name}  (${Date.now() - t0}ms)`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${c.name}  (${Date.now() - t0}ms)`);
      console.log(`      ${(e && e.message) || e}`);
    }
  }
  await browser.close();
  console.log(`\n${failed === 0 ? 'OK' : `FAILED ${failed}/${checks.length}`}`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => {
  console.error('smoke-test crashed:', e);
  process.exit(2);
});
