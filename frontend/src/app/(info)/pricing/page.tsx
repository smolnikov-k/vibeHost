import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Тарифы - VibeHosting',
  description: 'Бесплатный тариф FREE без рекламы и водяных знаков (1 сайт, 100 МБ) и PRO от 309 ₽/мес при оплате за год: до 3 сайтов, 500 МБ, свой домен и 30 деплоев в час.',
  alternates: { canonical: 'https://hostingvibe.ru/pricing' },
};

const FREE_FEATURES = [
  '1 сайт навсегда',
  '100 МБ хранилище',
  'Без рекламы и водяных знаков',
  '5 деплоев в час',
  'Встроенная аналитика просмотров',
  'Поддомен на hostingvibe.ru и HTTPS',
];

const PRO_FEATURES = [
  'До 3 сайтов',
  '500 МБ хранилище',
  '30 деплоев в час',
  'Свой домен (.ru/.com) и автоматический SSL',
  'Откат до 15 версий',
  'Приоритетная поддержка',
];

export default function PricingPage() {
  return (
    <article className="prose prose-sm prose-gray dark:prose-invert max-w-none">
      <h1 className="dark:text-white">Тарифы</h1>
      <p className="text-gray-600 dark:text-gray-300">
        Без скрытых платежей. Начать можно бесплатно без привязки карты - рекламу и водяные знаки на бесплатные сайты не добавляем. PRO продлевается ровно на оплаченный период, автосписания только по вашему желанию.
      </p>

      <div className="not-prose grid sm:grid-cols-2 gap-4 my-8">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">FREE</h2>
          <p className="mt-1 text-3xl font-bold text-gray-900 dark:text-white">0 ₽<span className="text-sm font-normal text-gray-500"> / навсегда</span></p>
          <ul className="mt-4 space-y-1.5 text-sm text-gray-700 dark:text-gray-300">
            {FREE_FEATURES.map(f => <li key={f}>- {f}</li>)}
          </ul>
          <Link href="/register" className="mt-6 block text-center py-2.5 rounded-lg bg-gray-900 dark:bg-gray-700 text-white font-medium hover:bg-gray-700 dark:hover:bg-gray-600 transition-colors">
            Начать бесплатно
          </Link>
        </div>
        <div className="rounded-xl border-2 border-emerald-500 bg-white dark:bg-gray-800 p-6">
          <h2 className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">PRO</h2>
          <p className="mt-1 text-3xl font-bold text-gray-900 dark:text-white">309 ₽<span className="text-sm font-normal text-gray-500"> / мес при оплате за год</span></p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            3 708 ₽ за 12 мес (-20%) - или 1 968 ₽ за 6 мес (-15%) - 1 101 ₽ за 3 мес (-5%) - 386 ₽ за 1 мес
          </p>
          <ul className="mt-4 space-y-1.5 text-sm text-gray-700 dark:text-gray-300">
            {PRO_FEATURES.map(f => <li key={f}>- {f}</li>)}
          </ul>
          <Link href="/billing?period=12" className="mt-6 block text-center py-2.5 rounded-lg bg-emerald-700 text-white font-medium hover:bg-emerald-800 transition-colors">
            Перейти на PRO
          </Link>
        </div>
      </div>

      <h2>Часто спрашивают</h2>
      <p><strong>Можно ли обойтись только FREE?</strong> Да. FREE даётся навсегда без карты и без водяных знаков. Лимит - 1 сайт до 100 МБ.</p>
      <p><strong>Что входит в кастомный домен?</strong> Привязка через A-запись на наш сервер в РФ и автоматический Let&apos;s Encrypt сертификат.</p>
      <p><strong>Как оплатить из России?</strong> Через ЮKassa: СБП, SberPay и банковские карты РФ с официальным чеком 54-ФЗ.</p>
      <p><strong>Возврат?</strong> Пропорционально за неиспользованную часть месяца, по запросу на admin@hostingvibe.ru.</p>
      <p><strong>Кто исполнитель?</strong> ИП Смольников Кирилл Георгиевич, ИНН 027320091965, ОГРНИП 326028000236457. См. <Link href="/offer">оферту</Link>.</p>

      <h2>Подробные руководства</h2>
      <ul>
        <li><Link href="/html-hosting">Бесплатный хостинг для HTML-сайта без рекламы и карты</Link></li>
        <li><Link href="/zip-deploy">Как опубликовать сайт из ZIP-архива или после ChatGPT / Cursor</Link></li>
        <li><Link href="/netlify-vercel-alternative">Российская альтернатива Netlify, Vercel и GitHub Pages</Link></li>
        <li><Link href="/custom-domain">Привязка своего домена .ru или .com с бесплатным SSL</Link></li>
      </ul>
    </article>
  );
}
