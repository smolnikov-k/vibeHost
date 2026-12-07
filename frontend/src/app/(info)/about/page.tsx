import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'О сервисе — VibeHosting',
  description: 'VibeHosting — российский сервис для быстрого размещения статических сайтов. Что мы делаем, кто за этим стоит и почему мы не используем фейковые отзывы.',
  alternates: { canonical: 'https://hostingvibe.ru/about' },
};

export default function AboutPage() {
  return (
    <article className="prose prose-sm prose-gray dark:prose-invert max-w-none">
      <h1 className="dark:text-white">О сервисе</h1>

      <h2>Что такое VibeHosting</h2>
      <p>
        VibeHosting — это сервис для быстрого размещения статических сайтов: HTML/CSS/JS-проектов,
        landing-pages, портфолио, проектов из конструкторов. Загружаете архив или папку — получаете
        работающий сайт на поддомене hostingvibe.ru за минуту, с HTTPS.
      </p>
      <p>
        Когда нужны свои домены и больше места — переключаетесь на PRO без миграции данных.
      </p>

      <h2>Кто стоит за проектом</h2>
      <p>
        Сервис разрабатывает ИП Смольников Кирилл Георгиевич, ИНН 027320091965,
        ОГРНИП 326028000236457. Все юридические взаимоотношения регулирует
        <Link href="/offer"> публичная оферта</Link>, обработка персональных данных —
        <Link href="/privacy"> политика конфиденциальности</Link>.
      </p>

      <h2>Наши принципы</h2>
      <ul>
        <li>
          <strong>Никаких фейковых отзывов и статистики.</strong> Если в маркетинге появится цифра,
          она будет с указанием источника и метода подсчёта.
        </li>
        <li>
          <strong>Сравнения только по фактам.</strong> Без обличений конкурентов: рассказываем что у
          нас, не оцениваем чужой продукт.
        </li>
        <li>
          <strong>Цена не повышается задним числом.</strong> Если повышаемся — действующая подписка
          доезжает по старой цене до конца оплаченного периода.
        </li>
        <li>
          <strong>Возможность экспорта.</strong> Все ваши файлы остаются вашими, скачать архив можно
          в любой момент через раздел проекта.
        </li>
      </ul>

      <h2>Контакты</h2>
      <p>
        Email: admin@hostingvibe.ru. Telegram-поддержка работает через бот{' '}
        <a href="https://t.me/suuportvibebot" target="_blank" rel="noopener noreferrer">@suuportvibebot</a>.
      </p>
    </article>
  );
}
