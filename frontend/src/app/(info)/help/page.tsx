import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Помощь — как пользоваться VibeHosting',
  description: 'Короткая инструкция: регистрация, загрузка проекта, настройка домена, обновление сайта, что делать при ошибке деплоя.',
  alternates: { canonical: 'https://hostingvibe.ru/help' },
};

export default function HelpPage() {
  return (
    <article className="prose prose-sm prose-gray dark:prose-invert max-w-none">
      <h1 className="dark:text-white">Помощь</h1>

      <h2>Шаг 1. Регистрация</h2>
      <p>
        Перейдите на <Link href="/register">/register</Link>, укажите email и пароль.
        На указанный email придёт 6-значный код для подтверждения. Без подтверждения email
        некоторые действия (например, оплата PRO) будут заблокированы.
      </p>

      <h2>Шаг 2. Создание проекта</h2>
      <p>
        В разделе <Link href="/projects">«Проекты»</Link> нажмите «Создать проект», задайте
        короткое английское имя (slug). По slug сайт будет доступен на поддомене{' '}
        <code>slug.hostingvibe.ru</code>.
      </p>

      <h2>Шаг 3. Загрузка файлов</h2>
      <p>
        Соберите ваш сайт в ZIP-архив. Структура: <code>index.html</code> в корне архива,
        рядом — папки <code>css/</code>, <code>js/</code>, <code>images/</code> и т. д.
        Размер архива до 100 МБ для FREE, до 500 МБ для PRO.
      </p>

      <h2>Шаг 4. Подключение собственного домена (PRO)</h2>
      <ol>
        <li>На стороне регистратора создайте A-запись: <code>@ → 203.0.113.10</code>.</li>
        <li>В кабинете → «Домены» → «Добавить домен» → введите <code>example.com</code>.</li>
        <li>Дождитесь автоматической верификации (обычно 1–10 минут после распространения DNS).</li>
        <li>SSL выпустится автоматически через Let&apos;s Encrypt.</li>
      </ol>

      <h2>Обновление сайта</h2>
      <p>
        Загрузите новый ZIP в существующий проект — старая версия сохранится как backup-точка
        на случай отката.
      </p>

      <h2>Что делать, если деплой завис</h2>
      <ul>
        <li>Проверьте, что в архиве есть <code>index.html</code> в корне (не внутри подпапки).</li>
        <li>Если статус «Загрузка…» висит больше 5 минут при ненулевом размере — напишите в support-bot.</li>
        <li>Если показано «Черновик» — файлы ещё не загружены, нажмите «Загрузить ZIP».</li>
      </ul>

      <h2>Связаться с поддержкой</h2>
      <p>
        Email: <a href="mailto:admin@hostingvibe.ru">admin@hostingvibe.ru</a><br />
        Telegram: <a href="https://t.me/suuportvibebot" target="_blank" rel="noopener noreferrer">@suuportvibebot</a>
      </p>
    </article>
  );
}
