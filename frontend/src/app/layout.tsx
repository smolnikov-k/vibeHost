import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { Providers } from './providers';
import { CookieConsentBanner } from '@/components/cookies/CookieConsentBanner';
import { SupportChat } from '@/components/support/SupportChat';
import { YandexMetrika } from '@/components/analytics/YandexMetrika';
import './globals.css';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  metadataBase: new URL('https://hostingvibe.ru'),
  title: {
    default: 'VibeHosting - Твой сайт в интернете за 5 минут',
    template: '%s | VibeHosting',
  },
  description: 'Перетащи файлы - получи ссылку. Твой сайт в интернете за 5 минут. Бесплатно. Без программиста. Без настроек.',
  keywords: ['хостинг', 'запустить сайт', 'бесплатный хостинг', 'сайт за 5 минут', 'опубликовать сайт', 'хостинг для лендинга', 'простой хостинг', 'загрузить сайт'],
  authors: [{ name: 'VibeHosting' }],
  openGraph: {
    title: 'VibeHosting - Сайт в интернете за 5 минут',
    description: 'Перетащи файлы - получи ссылку. Бесплатно. Без программиста.',
    url: 'https://hostingvibe.ru',
    siteName: 'VibeHosting',
    locale: 'ru_RU',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'VibeHosting - Сайт в интернете за 5 минут',
    description: 'Перетащи файлы - получи ссылку. Бесплатно. Без программиста.',
  },
  robots: {
    index: true,
    follow: true,
  },
  manifest: '/site.webmanifest',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicon.ico' },
    ],
    apple: [
      { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  alternates: {
    canonical: 'https://hostingvibe.ru',
  },
  verification: {
    // Заполняется через env: YANDEX_VERIFICATION (значение из Yandex.Webmaster) и GOOGLE_VERIFICATION (из GSC).
    // Пока пусто - мета-теги не выводятся, но как только Кирилл добавит env-переменные и ребилд, верификация активируется.
    yandex: process.env.NEXT_PUBLIC_YANDEX_VERIFICATION || undefined,
    google: process.env.NEXT_PUBLIC_GOOGLE_VERIFICATION || undefined,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru" className={inter.variable} suppressHydrationWarning>
      <body className="bg-white dark:bg-gray-950 text-gray-900 dark:text-gray-100 antialiased" suppressHydrationWarning>
        <Providers>
          <YandexMetrika />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                '@context': 'https://schema.org',
                '@type': 'WebApplication',
                name: 'VibeHosting',
                url: 'https://hostingvibe.ru',
                description: 'Запусти свой сайт за 5 минут. Перетащи файлы - получи ссылку. Бесплатно. Без программиста.',
                applicationCategory: 'WebApplication',
                operatingSystem: 'Web',
                offers: {
                  '@type': 'Offer',
                  price: '0',
                  priceCurrency: 'RUB',
                  description: 'Бесплатный тариф: 1 сайт, 100 МБ',
                },
                author: {
                  '@type': 'Organization',
                  name: 'VibeHosting',
                  url: 'https://hostingvibe.ru',
                },
              }),
            }}
          />
          {children}
          <SupportChat />
          <CookieConsentBanner />
        </Providers>
      </body>
    </html>
  );
}
