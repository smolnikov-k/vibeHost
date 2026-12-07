// Списочек известных российских/международных брендов и зон-ловушек,
// чтобы PRO-юзер не мог занять sberbank.ru и вечно держать его за собой.
// Список НЕ полный по дизайну — это первая линия защиты, не комплаенс с Роспатентом.
// Покрывает топ "самых лакомых" доменов которые часто пытаются забронировать спекулянты.
const PROTECTED_BRAND_HOSTS = new Set<string>([
  // Банки и финтех
  'sberbank.ru', 'sber.ru', 'tinkoff.ru', 'vtb.ru', 'alfabank.ru', 'gazprombank.ru',
  'raiffeisen.ru', 'rosbank.ru', 'mts-bank.ru', 'sovcombank.ru', 'otkritie.ru',
  'rbk.ru', 'rbc.ru', 'finam.ru',
  // Маркетплейсы и e-com
  'ozon.ru', 'wildberries.ru', 'yandex.ru', 'market.yandex.ru', 'ymarket.ru',
  'aliexpress.ru', 'lamoda.ru', 'avito.ru', 'cian.ru', 'auto.ru',
  // Соцсети, мессенджеры, медиа
  'vk.com', 'vk.ru', 'ok.ru', 'mail.ru', 'rambler.ru', 'rutube.ru',
  'telegram.org', 't.me', 'whatsapp.com', 'instagram.com', 'facebook.com',
  // Гос
  'gosuslugi.ru', 'nalog.ru', 'pfr.gov.ru', 'mvd.ru', 'fns.ru', 'mos.ru',
  // Big tech
  'google.com', 'apple.com', 'microsoft.com', 'amazon.com', 'meta.com',
  'openai.com', 'anthropic.com', 'github.com',
  // Конкуренты VibeHosting (не запрещаем регистрировать чужой бренд внутри своего сервиса)
  'tilda.cc', 'tilda.ws', 'tildacdn.com', 'wix.com', 'wordpress.com',
  'tiiny.host', 'beget.com', 'reg.ru', 'timeweb.com',
]);

/**
 * Возвращает true, если хост — точное совпадение с известным брендом
 * или поддомен такого. apex sber.ru → block. m.sber.ru → block. notsber.ru → пропускаем
 * (не совпадает по brand-suffix логике).
 */
export function isProtectedBrandHost(hostname: string): boolean {
  const h = hostname.toLowerCase().trim();
  if (PROTECTED_BRAND_HOSTS.has(h)) return true;
  for (const protectedHost of PROTECTED_BRAND_HOSTS) {
    if (h.endsWith(`.${protectedHost}`)) return true;
  }
  return false;
}

// Free квота на одного юзера, чтобы один аккаунт не мог зарезервировать 100 доменов.
export const MAX_UNVERIFIED_DOMAINS_PER_USER = 5;

// Через сколько дней удалять unverified Domain (если так и не подтвердили DNS).
export const UNVERIFIED_DOMAIN_TTL_DAYS = 14;
