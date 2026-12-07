import type { Metadata } from 'next';
import { SeoLandingPage } from '@/components/info/SeoLandingPage';

export const metadata: Metadata = {
  title: 'Разместить сайт через ZIP-архив за 30 секунд - VibeHosting',
  description: 'Как опубликовать сайт из ZIP-архива: готовый HTML или проект из ChatGPT, Claude, Cursor, Lovable, React/Vite. Автосборка и деплой на сервер в России.',
  alternates: { canonical: 'https://hostingvibe.ru/zip-deploy' },
};

export default function ZipDeployPage() {
  return (
    <SeoLandingPage
      url="https://hostingvibe.ru/zip-deploy"
      title="Как опубликовать сайт через ZIP-архив"
      lead="Упакуйте проект в ZIP и перетащите в панель VibeHosting. Подходит как готовый index.html, так и исходники на React/Vite/Astro с package.json - сервер сам соберёт бандл и выдаст HTTPS-ссылку."
      stepsTitle="Пошаговый деплой через ZIP"
      steps={[
        'Соберите файлы сайта в архив .zip, .tar.gz или .tgz.',
        'Убедитесь, что в корне архива (или в одной вложенной папке) есть index.html либо package.json со скриптом build.',
        'Создайте проект в личном кабинете VibeHosting и загрузите архив.',
        'Через несколько секунд сайт появится на поддомене вида slug.hostingvibe.ru с рабочим HTTPS.',
      ]}
      sections={[
        {
          title: 'Что подходит для загрузки в архиве',
          bullets: [
            'Сайты, сгенерированные в нейросети (ChatGPT, Claude, Cursor, Lovable, Bolt, v0).',
            'Готовые HTML-шаблоны и лендинги (HTML, CSS, JS, шрифты, изображения, видео, PDF).',
            'Исходники React, Vite, Vue, Svelte, Astro - при наличии package.json со скриптом build сборка выполнится автоматически, а готовые файлы возьмутся из dist/, build/, out/ или .output/public/.',
            'Статический экспорт Next.js и любые одностраничные приложения (SPA).',
          ],
        },
        {
          title: 'Частая ошибка при упаковке архива',
          paragraphs: [
            'Если ZIP отклонён с ошибкой про index.html, проверьте, что в архиве нет лишнего уровня вложенности с несколькими папками или серверных файлов (.php, .py, .sh, .exe, .htaccess). VibeHosting предназначен для статических сайтов и фронтенд-сборок.',
          ],
        },
      ]}
      faq={[
        {
          question: 'Какие форматы архивов поддерживаются?',
          answer: 'Поддерживаются .zip, .tar.gz и .tgz. На бесплатном тарифе размер сайта до 100 МБ, на тарифе PRO - до 500 МБ, до 5 000 файлов в проекте.',
        },
        {
          question: 'Можно ли задеплоить проект из Cursor или Lovable без Git?',
          answer: 'Да, именно для этого удобен ZIP-деплой: выгружаете архив проекта из редактора и загружаете одним файлом, без настройки SSH и CI/CD.',
        },
        {
          question: 'А если архив загружен с ошибкой - сгорит ли лимит деплоев?',
          answer: 'Нет. Ошибки валидации архива не тратят часовой лимит. На FREE доступно 5 успешных деплоев в час, на PRO - 30 в час.',
        },
        {
          question: 'Есть ли откат к предыдущей версии сайта?',
          answer: 'На тарифе PRO сохраняется история до 15 версий проекта - к любой предыдущей версии можно вернуться в один клик.',
        },
      ]}
      relatedLinks={[
        { href: '/html-hosting', label: 'Бесплатный хостинг HTML-сайтов' },
        { href: '/custom-domain', label: 'Подключить свой домен .ru/.com' },
        { href: '/ai', label: 'Готовый промпт для AI-деплоя' },
        { href: '/docs', label: 'Документация по деплою' },
      ]}
    />
  );
}
