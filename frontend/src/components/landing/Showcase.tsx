'use client';

import { useStaggerReveal } from '@/lib/useAnimate';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';

const showcaseItems = [
  {
    slug: 'bereg',
    title: 'Берег - ресторан',
    description: 'Ресторан авторской кухни на набережной в Санкт-Петербурге. Тёмная тема, бронирование стола.',
    tags: ['Ресторан', 'Бронирование'],
  },
  {
    slug: 'case-design',
    title: 'Анна Смирнова - дизайнер',
    description: 'Портфолио UX/UI дизайнера: мобильные приложения, веб-интерфейсы, дизайн-системы.',
    tags: ['Портфолио', 'Дизайн'],
  },
  {
    slug: 'nutrition',
    title: 'НутриПро Академия',
    description: 'Лендинг онлайн-курса по нутрициологии с тарифами, программой и формой записи.',
    tags: ['Онлайн-курс', 'Тарифы'],
  },
  {
    slug: 'case-marketing',
    title: 'SPARK Agency - вебинар',
    description: 'Лендинг бесплатного маркетингового вебинара с таймером и формой регистрации.',
    tags: ['Маркетинг', 'Лендинг'],
  },
  {
    slug: 'saas',
    title: 'Planly - SaaS-продукт',
    description: 'Планирование и автопостинг контента в соцсети. Тарифы, интеграции, онбординг.',
    tags: ['SaaS', 'Продукт'],
  },
  {
    slug: 'barber',
    title: 'Fresh Cut - Барбершоп',
    description: 'Мужской барбершоп в Санкт-Петербурге. Прайс-лист, запись к мастеру.',
    tags: ['Малый бизнес', 'Запись'],
  },
  {
    slug: 'dentaclinic',
    title: 'ДентаКлиника',
    description: 'Стоматология в Новосибирске: услуги, врачи, онлайн-запись. Светлая тема.',
    tags: ['Клиника', 'Медицина'],
  },
  {
    slug: 'freelance',
    title: 'Pixelcraft Studio',
    description: 'Веб-студия для малого бизнеса: портфолио проектов, услуги, обратная связь.',
    tags: ['Веб-студия', 'Фриланс'],
  },
  {
    slug: 'hackathon',
    title: 'EcoRoute - хакатон',
    description: 'Студенческий проект экологичных маршрутов. 1 место на HackMoscow 2026.',
    tags: ['Стартап', 'Хакатон'],
  },
  {
    slug: 'smm',
    title: 'Карина Ветрова - SMM',
    description: 'Персональный сайт SMM-специалиста: кейсы, услуги, отзывы, форма заявки.',
    tags: ['Фриланс', 'SMM'],
  },
  {
    slug: 'autopro',
    title: 'AutoPro - автосервис',
    description: 'Автосервис полного цикла в Москве: диагностика, ремонт, ТО и шиномонтаж.',
    tags: ['Автосервис', 'Запись'],
  },
  {
    slug: 'khlebnydom',
    title: 'Хлебный Дом - пекарня',
    description: 'Ремесленная пекарня в Казани: хлеб на закваске, круассаны, торты на заказ.',
    tags: ['Пекарня', 'Заказ'],
  },
  {
    slug: 'flowers',
    title: 'Флорика - цветочная мастерская',
    description: 'Авторские букеты, оформление свадеб и доставка цветов за 2 часа по Екатеринбургу.',
    tags: ['Цветы', 'Доставка'],
  },
  {
    slug: 'case-student',
    title: 'Портфолио студента',
    description: 'Портфолио студента: учебные проекты, навыки, достижения и контакты.',
    tags: ['Портфолио', 'Студент'],
  },
  {
    slug: 'vetclinic',
    title: 'ВетДом - ветклиника',
    description: 'Ветеринарная клиника в Уфе: лечение, хирургия, вакцинация и скорая помощь 24/7.',
    tags: ['Ветклиника', 'Медицина'],
  },
  {
    slug: 'case-coffee',
    title: 'Brew & Co. - Кофейня',
    description: 'Кофейня в центре Москвы. Меню, атмосфера, контакты и форма бронирования столика.',
    tags: ['Кофейня', 'Малый бизнес'],
  },
  {
    slug: 'case-dev',
    title: 'Дмитрий Козлов - Fullstack',
    description: 'Портфолио fullstack-разработчика: проекты, стек технологий, опыт работы.',
    tags: ['Портфолио', 'Разработка'],
  },
];

export function Showcase() {
  const staggerRef = useStaggerReveal();

  return (
    <section className="py-24">
      <div className="max-w-6xl mx-auto px-6">
        <h2 className="text-3xl md:text-4xl font-bold text-center text-gray-900 dark:text-white mb-4">
          Реальные сайты наших пользователей
        </h2>
        <p className="text-gray-500 dark:text-gray-400 text-center mb-16 max-w-xl mx-auto">
          Портфолио, лендинги, SaaS, бизнес-сайты - всё это уже захостено на VibeHosting
        </p>

        <div ref={staggerRef} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {showcaseItems.map((item) => (
            <a
              key={item.slug}
              href={`https://${item.slug}.hostingvibe.ru`}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200/80 dark:border-gray-700 overflow-hidden hover:shadow-lg hover:border-emerald-200 dark:hover:border-emerald-800 hover:-translate-y-0.5 transition-all duration-200 group block"
            >
              {/* Browser window preview */}
              <div className="border-b border-gray-100 dark:border-gray-800 bg-gray-100 dark:bg-gray-800 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-gray-800/90 border-b border-gray-200/70 dark:border-gray-700/70">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-rose-400/80 shrink-0" />
                    <span className="w-2 h-2 rounded-full bg-amber-400/80 shrink-0" />
                    <span className="w-2 h-2 rounded-full bg-emerald-400/80 shrink-0" />
                    <span className="ml-1.5 text-[11px] font-mono text-gray-400 dark:text-gray-500 truncate">
                      {item.slug}.hostingvibe.ru
                    </span>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-gray-400 group-hover:text-emerald-500 transition-colors shrink-0" />
                </div>
                <div className="overflow-hidden bg-gray-900">
                  <img
                    src={`/showcase/${item.slug}.webp`}
                    alt={item.title}
                    width={800}
                    height={500}
                    loading="lazy"
                    className="w-full aspect-[16/10] object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                  />
                </div>
              </div>

              <div className="p-5">
                <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1.5">{item.title}</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed mb-3">{item.description}</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {item.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 text-xs font-medium"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </a>
          ))}
        </div>

        <div className="text-center mt-10">
          <Link
            href="/gallery"
            className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold text-sm hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors group"
          >
            Смотреть все сайты в галерее
            <ExternalLink className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>
    </section>
  );
}
