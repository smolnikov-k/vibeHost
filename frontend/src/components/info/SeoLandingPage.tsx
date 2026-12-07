import Link from 'next/link';

export interface SeoSection {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface SeoFaqItem {
  question: string;
  answer: string;
}

export interface SeoLandingProps {
  url: string;
  title: string;
  lead: string;
  primaryCtaLabel?: string;
  primaryCtaHref?: string;
  stepsTitle: string;
  steps: string[];
  sections: SeoSection[];
  comparisonRows?: { feature: string; free: string; pro: string }[];
  faq: SeoFaqItem[];
  relatedLinks: { href: string; label: string }[];
}

export function SeoLandingPage(props: SeoLandingProps) {
  const {
    url,
    title,
    lead,
    primaryCtaLabel = 'Опубликовать сайт бесплатно',
    primaryCtaHref = '/register',
    stepsTitle,
    steps,
    sections,
    comparisonRows,
    faq,
    relatedLinks,
  } = props;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'VibeHosting',
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Web',
        url,
        offers: [
          {
            '@type': 'Offer',
            name: 'FREE',
            price: '0',
            priceCurrency: 'RUB',
            description: '1 статический сайт до 100 МБ навсегда, без рекламы и карты',
          },
          {
            '@type': 'Offer',
            name: 'PRO',
            price: '386',
            priceCurrency: 'RUB',
            description: 'До 3 сайтов, 500 МБ, кастомные домены с SSL и 30 деплоев в час (309 ₽/мес при оплате за год)',
          },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: faq.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      },
    ],
  };

  return (
    <article className="space-y-8 text-gray-800 dark:text-gray-200">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="space-y-4">
        <h1 className="text-3xl font-bold tracking-tight text-gray-900 dark:text-white">
          {title}
        </h1>
        <p className="text-base leading-relaxed text-gray-600 dark:text-gray-300">
          {lead}
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <Link
            href={primaryCtaHref}
            className="inline-flex items-center justify-center rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 transition-colors"
          >
            {primaryCtaLabel}
          </Link>
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-5 py-2.5 text-sm font-medium text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            Тарифы FREE и PRO
          </Link>
        </div>
      </header>

      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 space-y-3">
        <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
          {stepsTitle}
        </h2>
        <ol className="list-decimal pl-5 space-y-2 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>

      {sections.map((section) => (
        <section key={section.title} className="space-y-3">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            {section.title}
          </h2>
          {section.paragraphs?.map((p) => (
            <p key={p} className="text-sm leading-relaxed text-gray-700 dark:text-gray-300">
              {p}
            </p>
          ))}
          {section.bullets && (
            <ul className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-gray-700 dark:text-gray-300">
              {section.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
        </section>
      ))}

      {comparisonRows && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
            Сравнение тарифов FREE и PRO
          </h2>
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40">
                <tr>
                  <th className="px-4 py-3 font-semibold text-gray-900 dark:text-white">Параметр</th>
                  <th className="px-4 py-3 font-semibold text-gray-900 dark:text-white">FREE (0 ₽)</th>
                  <th className="px-4 py-3 font-semibold text-emerald-700 dark:text-emerald-400">PRO (от 309 ₽/мес)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {comparisonRows.map((row) => (
                  <tr key={row.feature}>
                    <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{row.feature}</td>
                    <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{row.free}</td>
                    <td className="px-4 py-3 text-gray-800 dark:text-gray-100">{row.pro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-labelledby="faq-heading" className="space-y-3">
        <h2 id="faq-heading" className="text-xl font-semibold text-gray-900 dark:text-white">
          Частые вопросы
        </h2>
        <div className="space-y-2">
          {faq.map((item) => (
            <details
              key={item.question}
              className="group rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-4 py-3"
            >
              <summary className="cursor-pointer list-none font-medium text-sm text-gray-900 dark:text-white flex items-center gap-2">
                <span className="inline-block text-emerald-600 dark:text-emerald-400 transition-transform group-open:rotate-90">+</span>
                <span>{item.question}</span>
              </summary>
              <p className="mt-2.5 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          Полезные страницы VibeHosting
        </h2>
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {relatedLinks.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="text-emerald-700 dark:text-emerald-400 hover:underline">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
