import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'FAQ — частые вопросы — VibeHosting',
  description: 'Ответы на частые вопросы: как загрузить сайт, сколько занимает FREE, как подключить домен, что с возвратом, как получить чек.',
  alternates: { canonical: 'https://hostingvibe.ru/faq' },
};

const QA: Array<{ q: string; a: React.ReactNode }> = [
  {
    q: 'Что нужно, чтобы запустить сайт?',
    a: 'Регистрация по email (без карты) → загрузить ZIP с HTML/CSS/JS → готово. Сайт открывается на поддомене вида ваш-проект.hostingvibe.ru.',
  },
  {
    q: 'Сколько даёт FREE?',
    a: '1 сайт до 100 МБ. Лимит — общий объём всех файлов проекта. Если упрётесь — сожмите медиа или переходите на PRO.',
  },
  {
    q: 'Что в PRO?',
    a: <>До 3 сайтов, 500 МБ, кастомные домены (свой <code>.ru</code>/<code>.com</code>) с автоматическим SSL. <Link href="/pricing">Подробнее</Link>.</>,
  },
  {
    q: 'Как подключить свой домен?',
    a: <>На стороне регистратора создайте A-запись <code>@ → 203.0.113.10</code> и добавьте домен в кабинете VibeHosting. SSL выпустится автоматически Let&apos;s Encrypt.</>,
  },
  {
    q: 'Что с возвратом, если не понравится?',
    a: 'Прорейтированно за неиспользованную часть оплаченного периода. Заявка — на admin@hostingvibe.ru.',
  },
  {
    q: 'Где взять чек?',
    a: 'После оплаты приходит ссылка на чек, выданный платёжным провайдером. Чек сохраните для бухгалтерии.',
  },
  {
    q: 'Можно ли продавать через сайт на VibeHosting?',
    a: 'Можно, но платежи и приём заказов вы организуете сами (через CMS-виджеты или внешние сервисы). Мы — про размещение статики.',
  },
  {
    q: 'Что делать, если сайт упал?',
    a: 'Зайдите в кабинет: статус «Онлайн» — всё ок, «Ошибка» — детали в логе деплоя. Если статус не меняется час и больше — пишите в support-bot.',
  },
];

export default function FaqPage() {
  return (
    <article className="prose prose-sm prose-gray dark:prose-invert max-w-none">
      <h1 className="dark:text-white">Частые вопросы</h1>
      {QA.map((item, i) => (
        <section key={i}>
          <h2>{item.q}</h2>
          <p>{item.a}</p>
        </section>
      ))}

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: QA.map(({ q, a }) => ({
              '@type': 'Question',
              name: q,
              acceptedAnswer: {
                '@type': 'Answer',
                text: typeof a === 'string' ? a : 'Подробный ответ — в тексте страницы.',
              },
            })),
          }),
        }}
      />
    </article>
  );
}
