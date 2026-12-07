'use client';

import { Upload, Link as LinkIcon, Globe } from 'lucide-react';
import { useStaggerReveal } from '@/lib/useAnimate';

const steps = [
  {
    icon: Upload,
    title: 'Загрузите',
    description: 'Перетащите файлы вашего сайта — ZIP, HTML или папку с проектом.',
    color: 'from-emerald-400 to-emerald-500',
  },
  {
    icon: LinkIcon,
    title: 'Получите ссылку',
    description: 'Сайт появится по адресу yoursite.hostingvibe.ru за несколько секунд.',
    color: 'from-green-400 to-green-500',
  },
  {
    icon: Globe,
    title: 'Готово!',
    description: 'Поделитесь ссылкой или подключите свой домен.',
    color: 'from-emerald-500 to-green-600',
  },
];

export function HowItWorks() {
  const staggerRef = useStaggerReveal();

  return (
    <section id="how" className="py-24 bg-gray-50/50 dark:bg-gray-800/50">
      <div className="max-w-5xl mx-auto px-6">
        <h2 className="text-3xl md:text-4xl font-bold text-center text-gray-900 dark:text-white mb-4">
          Как это работает
        </h2>
        <p className="text-gray-500 dark:text-gray-400 text-center mb-16 max-w-xl mx-auto">
          Три шага — и ваш сайт доступен всему миру
        </p>

        <div ref={staggerRef} className="grid md:grid-cols-3 gap-8">
          {steps.map((step, i) => (
            <div
              key={i}
              className="relative bg-white dark:bg-gray-900 rounded-2xl p-8 border border-gray-100 dark:border-gray-700 shadow-sm dark:shadow-gray-900/20 hover:shadow-md hover:scale-[1.02] transition-all duration-200 group"
            >
              {/* Step number */}
              <div className="absolute -top-3 -left-3 w-8 h-8 rounded-full bg-emerald-700 text-white text-sm font-bold flex items-center justify-center shadow-md">
                {i + 1}
              </div>

              <div className={`w-14 h-14 rounded-xl bg-gradient-to-br ${step.color} flex items-center justify-center mb-5 group-hover:scale-110 transition-transform shadow-sm`}>
                <step.icon className="w-7 h-7 text-white" />
              </div>

              <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">{step.title}</h3>
              <p className="text-gray-500 dark:text-gray-400 leading-relaxed">{step.description}</p>

              {/* Connector line */}
              {i < steps.length - 1 && (
                <div className="hidden md:block absolute top-1/2 -right-4 w-8 border-t-2 border-dashed border-emerald-200" />
              )}
            </div>
          ))}
        </div>

        <aside aria-labelledby="capyagent-title" className="mt-10 flex flex-col gap-5 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center dark:border-emerald-900 dark:bg-gray-900">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-amber-50">
            <img src="/capyagent-symbol.svg" width="44" height="32" alt="" />
          </div>
          <div className="flex-1">
            <h3 id="capyagent-title" className="text-xl font-bold text-gray-900 dark:text-white">
              Проверьте код сайта с КапиАгентом
            </h3>
            <p className="mt-2 text-gray-600 dark:text-gray-300">
              Не работает кнопка или съехала вёрстка? Покажите агенту фрагмент кода. Он поможет найти причину и предложит правку.
            </p>
          </div>
          <a href="https://ameliai.ru/?utm_source=vibehosting"
            className="inline-flex min-h-11 shrink-0 items-center justify-center self-start rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-600 sm:self-center">
            Открыть КапиАгент
          </a>
        </aside>
      </div>
    </section>
  );
}
