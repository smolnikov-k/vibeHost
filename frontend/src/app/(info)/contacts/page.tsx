import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Контакты — VibeHosting',
  description: 'Email, Telegram-поддержка, юридические реквизиты VibeHosting.',
  alternates: { canonical: 'https://hostingvibe.ru/contacts' },
};

export default function ContactsPage() {
  return (
    <article className="prose prose-sm prose-gray dark:prose-invert max-w-none">
      <h1 className="dark:text-white">Контакты</h1>

      <h2>Поддержка пользователей</h2>
      <p>
        Email: <a href="mailto:admin@hostingvibe.ru">admin@hostingvibe.ru</a><br />
        Telegram-бот:{' '}
        <a href="https://t.me/suuportvibebot" target="_blank" rel="noopener noreferrer">
          @suuportvibebot
        </a>{' '}
        (отвечаем по будням с 10:00 до 19:00 МСК, по возможности — быстрее).
      </p>

      <h2>Платежи и биллинг</h2>
      <p>
        Все вопросы по оплате, возвратам и подпискам — на тот же email с темой «Биллинг».
        Чек после оплаты выдаётся платёжным провайдером.
      </p>

      <h2>Жалобы и обращения по 152-ФЗ</h2>
      <p>
        По вопросам обработки персональных данных (доступ, изменение, удаление) — на email{' '}
        <a href="mailto:admin@hostingvibe.ru">admin@hostingvibe.ru</a> с темой «152-ФЗ».
        Срок ответа — до 30 дней (ч. 4 ст. 14 152-ФЗ), на практике быстрее.
      </p>

      <h2>Реквизиты</h2>
      <p>
        ИП Смольников Кирилл Георгиевич, ИНН 027320091965, ОГРНИП 326028000236457.
        Полные реквизиты — в <a href="/offer">публичной оферте</a>.
      </p>
    </article>
  );
}
