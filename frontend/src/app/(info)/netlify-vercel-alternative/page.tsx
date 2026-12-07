import type { Metadata } from 'next';
import { SeoLandingPage } from '@/components/info/SeoLandingPage';

export const metadata: Metadata = {
  title: 'Альтернатива Netlify, Vercel и GitHub Pages в России - VibeHosting',
  description: 'Хостинг для статических сайтов в России с оплатой в рублях (СБП, SberPay, карты РФ): 100 МБ бесплатно, деплой из ZIP и GitHub, свои домены с SSL.',
  alternates: { canonical: 'https://hostingvibe.ru/netlify-vercel-alternative' },
};

export default function NetlifyVercelAlternativePage() {
  return (
    <SeoLandingPage
      url="https://hostingvibe.ru/netlify-vercel-alternative"
      title="Альтернатива Netlify, Vercel и GitHub Pages в России"
      lead="VibeHosting размещает статические сайты и фронтенд-сборки на серверах в РФ: без проблем с доступностью у российских пользователей и без необходимости искать зарубежную карту для оплаты."
      stepsTitle="Как перенести статический сайт на VibeHosting"
      steps={[
        'Соберите проект локально (dist/ или out/) либо упакуйте исходники с package.json в ZIP, или подключите публичный GitHub-репозиторий с готовым index.html.',
        'Загрузите проект в панель VibeHosting - сразу заработает поддомен *.hostingvibe.ru с HTTPS.',
        'Если нужен свой домен .ru или .com, подключите PRO (от 309 ₽/мес за год) и направьте A-запись на 203.0.113.10.',
      ]}
      sections={[
        {
          title: 'Когда VibeHosting удобнее зарубежных платформ',
          bullets: [
            'Серверы в России - сайты открываются стабильно и быстро без замедлений и блокировок.',
            'Оплата в рублях через ЮKassa (СБП, SberPay, карты РФ) с официальным чеком 54-ФЗ для физлиц и бизнеса.',
            'Бесплатный старт без карты: 1 сайт до 100 МБ навсегда, без рекламы и водяных знаков.',
            'Встроенная аналитика просмотров, приём форм в Telegram и визуальный редактор текстов прямо в панели.',
          ],
        },
        {
          title: 'Честные ограничения перед переездом',
          paragraphs: [
            'VibeHosting создан именно для статики и фронтенда (HTML, CSS, JS, React/Vite/Astro, Next static export). Серверный код (SSR Node.js, PHP, Python, базы данных на хостинге) не поддерживается, а GitHub-деплой сейчас ожидает готовый index.html в репозитории (для автосборки npm run build используйте загрузку ZIP).',
          ],
        },
      ]}
      comparisonRows={[
        { feature: 'Серверы в РФ', free: 'Да', pro: 'Да' },
        { feature: 'Оплата рублями (СБП / карты РФ)', free: 'Карта не нужна', pro: 'ЮKassa, СБП, SberPay' },
        { feature: 'Проектов и объём', free: '1 сайт, 100 МБ', pro: '3 сайта, 500 МБ' },
        { feature: 'Свой домен и SSL', free: 'Поддомен *.hostingvibe.ru', pro: 'Да, авто-SSL Let\'s Encrypt' },
        { feature: 'Аналитика и формы в Telegram', free: 'Включено', pro: 'Включено' },
      ]}
      faq={[
        {
          question: 'Можно ли перенести сайт с GitHub Pages за пару минут?',
          answer: 'Да. Если в публичном репозитории уже есть готовый index.html, можно задеплоить прямо по ссылке на GitHub или загрузить архив репозитория в один клик.',
        },
        {
          question: 'Подходит ли хостинг для коммерческих лендингов и сайтов компаний?',
          answer: 'Да. Оплата проходит официально через ЮKassa на ИП с формированием чека, домены защищаются сертификатами Let\'s Encrypt, а данные хранятся на серверах в России.',
        },
        {
          question: 'Сколько стоит перенести до 3 клиентских или личных сайтов?',
          answer: 'На тарифе PRO за 386 ₽/мес (или 3 708 ₽ за год, что выходит 309 ₽/мес) доступно до 3 сайтов, 500 МБ хранилища и подключение кастомных доменов.',
        },
      ]}
      relatedLinks={[
        { href: '/html-hosting', label: 'Бесплатный HTML-хостинг 100 МБ' },
        { href: '/zip-deploy', label: 'Деплой React/Vite и HTML через ZIP' },
        { href: '/custom-domain', label: 'Подключение своего домена с SSL' },
        { href: '/pricing', label: 'Тарифы' },
      ]}
    />
  );
}
