import nodemailer from 'nodemailer';
import jwt from 'jsonwebtoken';
import { config } from '../config';

/** Escape HTML to prevent XSS in email templates */
function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const transporter = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.secure,
  ignoreTLS: config.smtp.ignoreTls,
  auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
});

/** Plain-text alternative for HTML-only mail (MIME_HTML_ONLY costs spam points). */
function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<\/(p|div|tr|h\d|li)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#10003;/g, '✓')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

interface DeliverOptions {
  to: string;
  subject: string;
  html: string;
  /** Marketing mail: adds RFC 8058 List-Unsubscribe headers pointing at the unsubscribe URL */
  unsubscribeUrl?: string;
}

async function deliver(opts: DeliverOptions): Promise<void> {
  await transporter.sendMail({
    from: config.smtp.from,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    text: htmlToText(opts.html),
    headers: opts.unsubscribeUrl ? {
      'List-Unsubscribe': `<${opts.unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    } : undefined,
  });
}

function baseLayout(content: string, footer?: string): string {
  const unsubFooter = footer || '';
  return `<!DOCTYPE html>
<html lang="ru">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:40px 0">
<tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden">
  <tr><td style="padding:32px 40px 24px;text-align:center;border-bottom:1px solid #f3f4f6">
    <div style="display:inline-block;width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#34d399,#22c55e);text-align:center;line-height:36px;font-size:18px;color:#fff">⚡</div>
    <div style="margin-top:8px;font-size:16px;font-weight:700;color:#111827">Vibe<span style="color:#10b981">Hosting</span></div>
  </td></tr>
  <tr><td style="padding:32px 40px">${content}</td></tr>
  <tr><td style="padding:20px 40px;text-align:center;background:#f9fafb;border-top:1px solid #f3f4f6">
    <p style="margin:0;font-size:12px;color:#9ca3af">© ${new Date().getFullYear()} VibeHosting · hostingvibe.ru</p>
    ${unsubFooter}
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function buttonHtml(text: string, url: string): string {
  return `<div style="text-align:center;margin:28px 0">
    <a href="${url}" style="display:inline-block;padding:12px 32px;background:#10b981;color:#fff;font-size:14px;font-weight:600;border-radius:10px;text-decoration:none">${text}</a>
  </div>`;
}

function stepCard(num: number, title: string, desc: string): string {
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px">
    <tr>
      <td width="40" valign="top" style="padding-right:12px">
        <div style="width:32px;height:32px;border-radius:50%;background:#ecfdf5;text-align:center;line-height:32px;font-size:14px;font-weight:700;color:#10b981">${num}</div>
      </td>
      <td valign="top">
        <div style="font-size:14px;font-weight:600;color:#111827;margin-bottom:2px">${title}</div>
        <div style="font-size:13px;color:#6b7280;line-height:1.5">${desc}</div>
      </td>
    </tr>
  </table>`;
}

function unsubscribeUrl(email: string): string {
  const token = jwt.sign({ email, action: 'unsubscribe' }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '90d' });
  return `${config.frontendUrl}/api/unsubscribe?token=${token}`;
}

function unsubscribeFooter(url: string): string {
  return `<p style="margin:8px 0 0;font-size:11px;color:#d1d5db"><a href="${url}" style="color:#d1d5db;text-decoration:underline">Отписаться от рассылки</a></p>`;
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

// ─── Group 1: Transactional ────────────────────────────────────────

export async function sendVerificationEmail(email: string, code: string, verifyUrl: string): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 16px;font-size:22px;font-weight:700;color:#111827;text-align:center">Подтвердите ваш email</h2>
    <p style="margin:0 0 24px;font-size:15px;color:#6b7280;line-height:1.6;text-align:center">
      Для завершения регистрации используйте один из двух способов:
    </p>

    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:0 0 20px">
      <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#374151;text-transform:uppercase;letter-spacing:0.5px">Способ 1 — Нажмите кнопку</p>
      <p style="margin:0 0 12px;font-size:13px;color:#6b7280">Самый быстрый способ — просто нажмите:</p>
      ${buttonHtml('Подтвердить email', verifyUrl)}
    </div>

    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:20px;margin:0 0 20px">
      <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#374151;text-transform:uppercase;letter-spacing:0.5px">Способ 2 — Введите код</p>
      <p style="margin:0 0 12px;font-size:13px;color:#6b7280">Или введите этот код на странице подтверждения:</p>
      <div style="text-align:center">
        <div style="display:inline-block;padding:14px 28px;background:#f0fdf4;border:2px solid #10b981;border-radius:12px;font-size:32px;font-weight:700;letter-spacing:8px;color:#111827">${escapeHtml(code)}</div>
      </div>
    </div>

    <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;text-align:center">
      Код действует 1 час. Если вы не запрашивали подтверждение, просто проигнорируйте это письмо.
    </p>
  `);

  await deliver({ to: email, subject: 'Подтвердите email — VibeHosting', html });
}

export async function sendPasswordResetEmail(email: string, token: string): Promise<void> {
  const resetUrl = `${config.frontendUrl}/reset-password?token=${token}`;
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Сброс пароля</h2>
    <p style="margin:0 0 8px;font-size:14px;color:#6b7280;line-height:1.6">
      Вы запросили сброс пароля для вашего аккаунта VibeHosting.
      Нажмите кнопку ниже, чтобы установить новый пароль.
    </p>
    ${buttonHtml('Сбросить пароль', resetUrl)}
    <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5">
      Ссылка действительна 1 час. Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.
    </p>
  `);

  await deliver({ to: email, subject: 'Сброс пароля — VibeHosting', html });
}

export async function sendWelcomeEmail(email: string, displayName: string): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#111827">Добро пожаловать, ${escapeHtml(displayName)}!</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Начни с первого деплоя — без карты, сразу выдадим 1 сайт, 100 МБ и ссылку для предпросмотра.
    </p>

    ${stepCard(1, 'Создай проект', 'Задай название — получишь поддомен <b>ваш-сайт.hostingvibe.ru</b>')}
    ${stepCard(2, 'Загрузи архив', 'Поддерживаем ZIP с HTML/CSS/картинками или одиночный HTML-файл')}
    ${stepCard(3, 'Проверь сайт', 'Открывай ссылку, поделись с командой или подключи свой домен')}

    ${buttonHtml('Создать первый сайт', `${config.frontendUrl}/projects/new`)}

    <div style="background:#f0fdf4;border-radius:10px;padding:14px;margin:18px 0 0">
      <div style="font-size:13px;font-weight:600;color:#166534;margin-bottom:6px">Бесплатный тариф</div>
      <div style="font-size:13px;color:#15803d;line-height:1.6">
        1 сайт · 100 МБ. Когда понадобится больше — включишь PRO за 386 ₽/мес в любой момент.
      </div>
    </div>

    <div style="margin-top:18px;padding-top:14px;border-top:1px solid #f3f4f6">
      <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.6">
        📖 <a href="${config.frontendUrl}/docs" style="color:#10b981;text-decoration:none">Документация</a> &nbsp;·&nbsp;
        ✉️ Ответь на письмо, если нужна помощь — мы читаем.
      </p>
    </div>
  `);

  await deliver({ to: email, subject: 'Добро пожаловать в VibeHosting!', html });
}

export async function sendDeployNotification(email: string, projectTitle: string, slug: string, customDomain?: string | null): Promise<void> {
  const siteUrl = `https://${customDomain || `${slug}.hostingvibe.ru`}`;
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Деплой завершён ✅</h2>
    <p style="margin:0 0 8px;font-size:14px;color:#6b7280;line-height:1.6">
      Проект <strong>${escapeHtml(projectTitle)}</strong> успешно задеплоен и доступен по ссылке:
    </p>
    ${buttonHtml('Открыть сайт', siteUrl)}
    <p style="margin:0;font-size:12px;color:#9ca3af">Ссылка: ${siteUrl}</p>
  `);

  await deliver({ to: email, subject: `Деплой завершён: ${projectTitle} — VibeHosting`, html });
}

export async function sendProUpgradeEmail(email: string, displayName: string): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Подписка PRO активирована! 🚀</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      ${escapeHtml(displayName)}, спасибо за поддержку! Ваш аккаунт переведён на тариф PRO.
    </p>

    <div style="background:#f0fdf4;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;font-weight:600;color:#166534;margin-bottom:8px">Что вам теперь доступно:</div>
      <div style="font-size:13px;color:#15803d;line-height:1.8">
        ✅ До 3 сайтов одновременно<br>
        ✅ 500 МБ хранилища<br>
        ✅ Бессрочное размещение (без 30-дневного лимита)<br>
        ✅ Кастомные домены с бесплатным SSL
      </div>
    </div>

    ${buttonHtml('Перейти в панель', `${config.frontendUrl}/projects`)}
  `);

  await deliver({ to: email, subject: 'Подписка PRO активирована — VibeHosting', html });
}

export async function sendSubscriptionCancelledEmail(email: string, periodEnd: Date | null): Promise<void> {
  const endStr = periodEnd ? formatDate(periodEnd) : 'конца текущего периода';
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Подписка PRO отменена</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Ваша подписка PRO отменена. Тариф PRO останется активным до <strong>${endStr}</strong>.
    </p>

    <div style="background:#fef3c7;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;font-weight:600;color:#92400e;margin-bottom:6px">Что произойдёт после:</div>
      <div style="font-size:13px;color:#a16207;line-height:1.6">
        Аккаунт переведётся на бесплатный тариф: 1 сайт, 100 МБ.
      </div>
    </div>

    <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">
      Передумали? Вы можете возобновить подписку в любой момент.
    </p>
    ${buttonHtml('Возобновить PRO', `${config.frontendUrl}/billing`)}
  `);

  await deliver({ to: email, subject: 'Подписка PRO отменена — VibeHosting', html });
}

// ─── Group 2: Lifecycle ────────────────────────────────────────────

export async function sendSubscriptionExpiringEmail(email: string, daysLeft: number, periodEnd: Date): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Подписка PRO истекает через ${daysLeft} дн.</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Ваша подписка PRO заканчивается <strong>${formatDate(periodEnd)}</strong>.
      Продлите подписку, чтобы сохранить все сайты и хранилище.
    </p>

    <div style="background:#fef3c7;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;color:#a16207;line-height:1.6">
        Без продления: аккаунт будет переведён на FREE (1 сайт, 100 МБ).
      </div>
    </div>

    ${buttonHtml('Продлить подписку', `${config.frontendUrl}/billing`)}
  `);

  await deliver({ to: email, subject: `Подписка PRO истекает через ${daysLeft} дн. — VibeHosting`, html });
}

export async function sendPaymentFailedGraceEmail(email: string, graceEndDate: Date): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Оплата не прошла</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Автоматическое продление подписки PRO не удалось. Ваш тариф PRO останется активным
      до <strong>${formatDate(graceEndDate)}</strong> — у вас есть 3 дня, чтобы обновить способ оплаты.
    </p>

    <div style="background:#fef3c7;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;font-weight:600;color:#92400e;margin-bottom:6px">Что произойдёт после ${formatDate(graceEndDate)}:</div>
      <div style="font-size:13px;color:#a16207;line-height:1.6">
        Аккаунт будет переведён на бесплатный тариф: 1 сайт, 100 МБ.
      </div>
    </div>

    ${buttonHtml('Обновить оплату', `${config.frontendUrl}/billing`)}
  `);

  await deliver({ to: email, subject: 'Оплата не прошла — PRO активен ещё 3 дня — VibeHosting', html });
}

export async function sendSubscriptionAutoRenewReminderEmail(email: string, totalRub: number, periodMonths: number, periodEnd: Date): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Скоро автопродление PRO</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      ${formatDate(periodEnd)} спишем <strong>${totalRub} ₽</strong> за тариф PRO на ${periodMonths} мес.
      Используем способ оплаты, который вы сохранили при оформлении.
    </p>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Отключить автопродление можно в личном кабинете до списания. Уже оплаченный период сохранится.
    </p>
    ${buttonHtml('Управление подпиской', `${config.frontendUrl}/billing`)}
  `);
  await deliver({ to: email, subject: 'Скоро автопродление PRO - VibeHosting', html });
}

export async function sendSubscriptionRenewedEmail(email: string, periodEnd: Date): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Подписка PRO продлена</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Автоматическое продление прошло успешно. Ваш тариф PRO активен до <strong>${formatDate(periodEnd)}</strong>.
    </p>

    <div style="background:#f0fdf4;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;color:#15803d;line-height:1.8">
        &#10003; До 3 сайтов одновременно<br>
        &#10003; 500 МБ хранилища<br>
        &#10003; Бессрочное размещение<br>
        &#10003; Кастомные домены с бесплатным SSL
      </div>
    </div>

    ${buttonHtml('Перейти в панель', `${config.frontendUrl}/projects`)}
  `);

  await deliver({ to: email, subject: `Подписка PRO продлена до ${formatDate(periodEnd)} — VibeHosting`, html });
}

export async function sendSubscriptionExpiredEmail(email: string): Promise<void> {
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Подписка PRO закончилась</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Ваша подписка PRO истекла. Аккаунт переведён на бесплатный тариф.
    </p>

    <div style="background:#fef2f2;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;font-weight:600;color:#991b1b;margin-bottom:6px">Текущие ограничения:</div>
      <div style="font-size:13px;color:#b91c1c;line-height:1.6">
        1 сайт · 100 МБ
      </div>
    </div>

    <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">
      Все ваши данные сохранены. Возобновите PRO, чтобы вернуть полный доступ.
    </p>
    ${buttonHtml('Возобновить PRO', `${config.frontendUrl}/billing`)}
  `);

  await deliver({ to: email, subject: 'Подписка PRO закончилась — VibeHosting', html });
}

// ─── Group 3: Engagement (marketing, with unsubscribe) ─────────────

export async function sendOnboardingReminderEmail(email: string, displayName: string): Promise<void> {
  const unsub = unsubscribeUrl(email);
  const html = baseLayout(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#111827">${escapeHtml(displayName)}, запустите сайт за 10 минут</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#6b7280;line-height:1.6">
      Вы уже внутри VibeHosting. Остался последний шаг до результата — первый сайт онлайн:
    </p>

    ${stepCard(1, 'Подготовьте файлы', 'HTML + CSS + картинки, или попросите нейросеть сделать за вас')}
    ${stepCard(2, 'Загрузите ZIP-архив', 'Перетащите файл в панель — мы сделаем остальное')}
    ${stepCard(3, 'Готово!', 'Ваш сайт доступен по ссылке ваш-сайт.hostingvibe.ru')}

    ${buttonHtml('Запустить первый сайт', `${config.frontendUrl}/projects/new`)}

    <p style="margin:16px 0 0;font-size:12px;color:#9ca3af;line-height:1.5">
      💡 Совет: отправьте <a href="${config.frontendUrl}/ai" style="color:#10b981;text-decoration:none">AI-промпт</a> в Claude Code или Cursor — нейросеть создаст и задеплоит сайт за вас.
    </p>
  `, unsubscribeFooter(unsub));

  await deliver({ unsubscribeUrl: unsub, to: email, subject: 'Сделай первый сайт онлайн за 10 минут — VibeHosting', html });
}

export async function sendTipsEmail(email: string, displayName: string, slug: string): Promise<void> {
  const unsub = unsubscribeUrl(email);
  const siteUrl = `https://${slug}.hostingvibe.ru`;
  const html = baseLayout(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#111827">3 улучшения сайта за 15 минут</h2>
    <p style="margin:0 0 20px;font-size:14px;color:#6b7280;line-height:1.6">
      ${escapeHtml(displayName)}, сайт <a href="${siteUrl}" style="color:#10b981">${slug}.hostingvibe.ru</a> уже в онлайне — вот 3 действия, которые быстро поднимут пользу:
    </p>

    ${stepCard(1, 'Опубликуйте в галерее', 'Включите «Показать в галерее» — получайте просмотры и лайки от сообщества')}
    ${stepCard(2, 'Подключите аналитику', 'Яндекс.Метрика встроена — отслеживайте посещения в реальном времени')}
    ${stepCard(3, 'Свой домен', 'Подключите кастомный домен с бесплатным SSL (тариф PRO)')}

    ${buttonHtml('Открыть панель', `${config.frontendUrl}/projects`)}

    <p style="margin:16px 0 0;font-size:12px;color:#9ca3af;line-height:1.5">
      🎨 Посмотрите <a href="${config.frontendUrl}/gallery" style="color:#10b981;text-decoration:none">галерею</a> — вдохновляйтесь работами других пользователей.
    </p>
  `, unsubscribeFooter(unsub));

  await deliver({ unsubscribeUrl: unsub, to: email, subject: '3 улучшения сайта за 15 минут — VibeHosting', html });
}

export async function sendWinBackEmail(email: string, displayName: string): Promise<void> {
  const unsub = unsubscribeUrl(email);
  const html = baseLayout(`
    <h2 style="margin:0 0 16px;font-size:20px;font-weight:700;color:#111827">${escapeHtml(displayName)}, верните сайт в фокус за 10 минут</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Мы подготовили короткий путь, чтобы быстро вернуть пользу от сайта:
    </p>

    <div style="background:#f0fdf4;border-radius:10px;padding:16px;margin-bottom:20px">
      <div style="font-size:13px;color:#15803d;line-height:1.8">
        🤖 AI-промпт — нейросеть создаёт и деплоит сайт за вас<br>
        🎨 Визуальный редактор — правьте тексты и картинки прямо в браузере<br>
        📊 Встроенная аналитика Яндекс.Метрики<br>
        📝 Приём заявок с форм сайта в Telegram
      </div>
    </div>

    ${buttonHtml('Вернуться в VibeHosting', `${config.frontendUrl}/projects`)}
  `, unsubscribeFooter(unsub));

  await deliver({ unsubscribeUrl: unsub, to: email, subject: 'Вернём ваш сайт в фокус за 10 минут — VibeHosting', html });
}

// ─── Campaign: thank-you + PRO gift (September 2026) ───────────────

function checkRow(text: string): string {
  return `<tr>
      <td width="26" valign="top" style="padding:0 10px 10px 0">
        <div style="width:22px;height:22px;border-radius:50%;background:#10b981;color:#fff;font-size:13px;font-weight:700;text-align:center;line-height:22px">&#10003;</div>
      </td>
      <td valign="top" style="padding:0 0 10px;font-size:14px;color:#1f2937;line-height:1.55">${text}</td>
    </tr>`;
}

/**
 * One-off letter to every account: thanks for being with us, a month of PRO as a gift,
 * the new on-site support chat, and a nod to SEOToolse. Marketing category: carries unsubscribe.
 */
export async function sendThankYouProGiftEmail(email: string, displayName: string | null, periodEnd: Date): Promise<void> {
  const unsub = unsubscribeUrl(email);
  const name = displayName ? escapeHtml(displayName.trim().split(/\s+/)[0]) : null;
  const greeting = name ? `${name}, спасибо, что вы с нами` : 'Спасибо, что вы с нами';
  const until = formatDate(periodEnd);
  const html = baseLayout(`
    <!-- hero -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px">
      <tr><td align="center" style="padding:8px 0 0">
        <div style="display:inline-block;padding:6px 14px;border-radius:999px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase">Письмо от основателя</div>
        <h1 style="margin:16px 0 10px;font-size:28px;line-height:1.25;font-weight:800;color:#111827">${greeting}</h1>
        <p style="margin:0;font-size:16px;line-height:1.6;color:#4b5563">
          Вы одни из первых, кто доверил VibeHosting свой сайт. Каждый загруженный проект, каждый деплой,
          каждое письмо в поддержку помогали нам делать сервис лучше. Это очень ценно, и мы хотим сказать
          спасибо не словами, а делом.
        </p>
      </td></tr>
    </table>

    <!-- gift -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-radius:16px;background:linear-gradient(135deg,#059669,#10b981)">
      <tr><td style="padding:24px 24px 20px">
        <div style="font-size:13px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#d1fae5">Подарок</div>
        <div style="margin:6px 0 10px;font-size:24px;font-weight:800;line-height:1.25;color:#ffffff">Месяц PRO бесплатно</div>
        <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#ecfdf5">
          Мы уже включили тариф PRO на вашем аккаунте до <strong style="color:#fff">${until}</strong>
          Ничего подключать и вводить не нужно, карта не потребуется, автосписаний нет.
        </p>
        <table cellpadding="0" cellspacing="0" style="background:rgba(255,255,255,0.14);border-radius:12px;width:100%">
          <tr><td style="padding:14px 16px;font-size:14px;line-height:1.8;color:#ffffff">
            &#10003;&nbsp; до 3 сайтов одновременно<br>
            &#10003;&nbsp; 500 МБ хранилища вместо 100<br>
            &#10003;&nbsp; свой домен с бесплатным SSL<br>
            &#10003;&nbsp; 15 версий проекта и откат в один клик<br>
            &#10003;&nbsp; 30 QR-кодов на ваши сайты
          </td></tr>
        </table>
        <div style="text-align:center;margin:18px 0 0">
          <a href="${config.frontendUrl}/projects" style="display:inline-block;padding:12px 30px;background:#ffffff;color:#047857;font-size:14px;font-weight:700;border-radius:10px;text-decoration:none">Открыть панель</a>
        </div>
      </td></tr>
    </table>

    <!-- chat -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid #e5e7eb;border-radius:16px">
      <tr><td style="padding:20px 22px">
        <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:8px">&#128172; Появился чат поддержки на сайте</div>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4b5563">
          Раньше написать нам можно было только в Telegram. Теперь на любой странице
          <a href="${config.frontendUrl}" style="color:#059669;font-weight:600;text-decoration:none">hostingvibe.ru</a>
          в правом нижнем углу есть кнопка «Поддержка». Пишите туда с любым вопросом: деплой, домены, оплата,
          что-то не работает. Отвечает живой человек. Если вы закроете сайт раньше, чем мы ответим,
          ответ придёт на почту.
        </p>
        <table width="100%" cellpadding="0" cellspacing="0">
          ${checkRow('Чат на сайте: кнопка «Поддержка» справа внизу')}
          ${checkRow('Telegram, как и раньше: <a href="https://t.me/suuportvibebot" style="color:#059669;text-decoration:none;font-weight:600">@suuportvibebot</a>')}
          ${checkRow('Ответ на это письмо тоже дойдёт до нас')}
        </table>
      </td></tr>
    </table>

    <!-- seotoolse -->
    <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-radius:16px;background:#f9fafb;border:1px solid #f3f4f6">
      <tr><td style="padding:20px 22px">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;color:#6b7280;margin-bottom:6px">Наш второй сервис</div>
        <div style="font-size:18px;font-weight:700;color:#111827;margin-bottom:8px">SEOToolse: чтобы сайт находили</div>
        <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#4b5563">
          Сайт запущен, следующий шаг сделать так, чтобы на него приходили из поиска. На
          <a href="https://seotoolse.ru/?utm_source=vibehosting&utm_medium=email&utm_campaign=thankyou_pro_2026_09" style="color:#059669;font-weight:600;text-decoration:none">seotoolse.ru</a>
          собраны 39 инструментов: подбор и кластеризация запросов, проверка позиций и выгрузка ТОПа
          в Яндексе и Google, AI-генерация текстов, конструктор фидов для маркетплейсов. Старт бесплатный.
        </p>
        <div style="text-align:center">
          <a href="https://seotoolse.ru/?utm_source=vibehosting&utm_medium=email&utm_campaign=thankyou_pro_2026_09" style="display:inline-block;padding:11px 26px;background:#111827;color:#fff;font-size:14px;font-weight:600;border-radius:10px;text-decoration:none">Посмотреть SEOToolse</a>
        </div>
      </td></tr>
    </table>

    <!-- honest note -->
    <p style="margin:0 0 20px;font-size:13px;line-height:1.6;color:#6b7280;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:8px;padding:12px 14px">
      Если вам раньше не приходило письмо с кодом подтверждения почты, это была наша ошибка. Мы её исправили:
      зайдите в панель и нажмите «Отправить код повторно», письмо придёт.
    </p>

    <!-- signature -->
    <p style="margin:0;font-size:15px;line-height:1.7;color:#1f2937">
      Ещё раз спасибо, что пользуетесь VibeHosting. Мы читаем каждое сообщение и рады каждому запущенному сайту.<br>
      <strong>Кирилл Смольников</strong><br>
      <span style="color:#6b7280;font-size:13px">основатель VibeHosting</span>
    </p>
  `, unsubscribeFooter(unsub));

  await deliver({
    unsubscribeUrl: unsub,
    to: email,
    subject: 'Спасибо, что вы с нами: месяц PRO в подарок и чат поддержки',
    html,
  });
}

export async function sendActiveFreeUpdate202612Email(email: string): Promise<void> {
  const unsub = unsubscribeUrl(email);
  const billingUrl = `${config.frontendUrl}/billing?period=12`;
  const html = baseLayout(`
    <h2 style="margin:0 0 14px;font-size:20px;font-weight:700;color:#111827">Обновления VibeHosting</h2>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#374151">Привет!</p>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#4b5563">
      Мы обновили VibeHosting по обратной связи от первых пользователей и делимся тем, что уже работает:
    </p>
    <ol style="margin:0 0 18px;padding-left:20px;font-size:14px;line-height:1.65;color:#374151">
      <li style="margin-bottom:8px">Встроенная аналитика сайтов снова считает просмотры. Статистика по страницам и источникам переходов доступна в разделе «Аналитика» внутри вашего проекта.</li>
      <li style="margin-bottom:8px">Подключили оплату через ЮKassa (СБП, SberPay, карты РФ) с автоматическими чеками.</li>
      <li>Подняли лимит деплоев на тарифе PRO до 30 в час (раньше было 5 в час, как на бесплатном тарифе), а ошибки загрузки больше не тратят лимит.</li>
    </ol>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#374151">
      Бесплатный тариф FREE остаётся без рекламы и водяных знаков - 1 сайт до 100 МБ навсегда.
    </p>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#4b5563">
      Если понадобится второй или третий сайт, свой домен .ru/.com с автоматическим SSL и 500 МБ места - PRO стоит 386 ₽/мес или 3 708 ₽ за год (309 ₽/мес, скидка 20%).
    </p>
    ${buttonHtml('Посмотреть тариф PRO', billingUrl)}
    <p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280">
      Если есть вопросы по сайту или домену - напишите в чат поддержки прямо на сайте или в Telegram @suuportvibebot.<br><br>
      Кирилл, VibeHosting
    </p>
  `, unsubscribeFooter(unsub));

  await deliver({
    unsubscribeUrl: unsub,
    to: email,
    subject: 'VibeHosting: заработала аналитика сайтов и обновились лимиты PRO',
    html,
  });
}

// ─── Support chat ──────────────────────────────────────────────────

export async function sendSupportReplyEmail(email: string, replyText: string): Promise<void> {
  const chatUrl = `${config.frontendUrl}/?chat=1`;
  const html = baseLayout(`
    <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#111827">Ответ поддержки VibeHosting</h2>
    <p style="margin:0 0 16px;font-size:14px;color:#6b7280;line-height:1.6">
      Вы писали нам в чат на сайте. Вот ответ:
    </p>
    <div style="background:#f0fdf4;border-left:3px solid #10b981;border-radius:10px;padding:14px 16px;margin-bottom:20px;font-size:14px;color:#111827;line-height:1.6;white-space:pre-wrap">${escapeHtml(replyText)}</div>
    ${buttonHtml('Продолжить в чате', chatUrl)}
    <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5">
      Можно просто ответить на это письмо или написать в Telegram: <a href="https://t.me/suuportvibebot" style="color:#10b981">@suuportvibebot</a>.
    </p>
  `);

  await deliver({ to: email, subject: 'Ответ поддержки — VibeHosting', html });
}

// ─── Utility ───────────────────────────────────────────────────────

export function isSmtpConfigured(): boolean {
  return Boolean(config.smtp.host);
}

/** Real SMTP handshake (EHLO, and AUTH when credentials are set). Unauthenticated relays are valid too. */
export async function verifySmtpConnection(): Promise<boolean> {
  if (!isSmtpConfigured()) return false;
  try {
    await transporter.verify();
    return true;
  } catch {
    return false;
  }
}
