import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import logger from './logger';
import { sendSupportReplyEmail } from './email.service';

/**
 * Web support chat. Messages from the site are stored in Postgres and relayed to the
 * support Telegram bot's admin chat (the same bot as @suuportvibebot). Admin replies come
 * back through the support-bot process, which calls the internal reply endpoint.
 */

const VISITOR_KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TELEGRAM_API = 'https://api.telegram.org';
/** Relay attempts to Telegram are bounded so a Telegram outage never blocks the HTTP request for long. */
const TELEGRAM_TIMEOUT_MS = 8_000;
/** If the visitor has not polled for this long, the agent reply is also sent to their email. */
const OFFLINE_AFTER_MS = 3 * 60 * 1000;

export function isValidVisitorKey(key: unknown): key is string {
  return typeof key === 'string' && VISITOR_KEY_RE.test(key);
}

export function isValidEmail(email: unknown): email is string {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Short human label for Telegram headers, e.g. "#web-cmu381uhm000461h54iizh94e" is unwieldy in chat lists */
export function conversationTag(conversationId: string): string {
  return `#web-${conversationId}`;
}

export interface VisitorIdentity {
  visitorKey: string;
  userId?: string | null;
  name?: string | null;
  email?: string | null;
  pageUrl?: string | null;
  userAgent?: string | null;
}

export async function getOrCreateConversation(identity: VisitorIdentity) {
  const existing = await prisma.supportConversation.findUnique({ where: { visitorKey: identity.visitorKey } });
  const name = identity.name?.trim().slice(0, 80) || null;
  const email = isValidEmail(identity.email) ? identity.email.trim().toLowerCase() : null;

  if (existing) {
    const patch: { userId?: string; name?: string; email?: string; pageUrl?: string } = {};
    if (!existing.userId && identity.userId) patch.userId = identity.userId;
    if (name && name !== existing.name) patch.name = name;
    if (email && email !== existing.email) patch.email = email;
    if (identity.pageUrl && identity.pageUrl !== existing.pageUrl) patch.pageUrl = identity.pageUrl.slice(0, 500);
    if (Object.keys(patch).length === 0) return existing;
    return prisma.supportConversation.update({ where: { id: existing.id }, data: patch });
  }

  return prisma.supportConversation.create({
    data: {
      visitorKey: identity.visitorKey,
      userId: identity.userId || null,
      name,
      email,
      pageUrl: identity.pageUrl?.slice(0, 500) || null,
      userAgent: identity.userAgent?.slice(0, 300) || null,
      lastSeenAt: new Date(),
    },
  });
}

export async function findConversation(visitorKey: string) {
  return prisma.supportConversation.findUnique({ where: { visitorKey } });
}

/** Mark the visitor as online; throttled so polling does not write on every request. */
export async function touchSeen(conversationId: string, lastSeenAt: Date | null): Promise<void> {
  if (lastSeenAt && Date.now() - lastSeenAt.getTime() < 30_000) return;
  await prisma.supportConversation.update({ where: { id: conversationId }, data: { lastSeenAt: new Date() } });
}

export async function listMessages(conversationId: string, afterId?: string) {
  let afterCreatedAt: Date | undefined;
  if (afterId) {
    const anchor = await prisma.supportMessage.findFirst({ where: { id: afterId, conversationId }, select: { createdAt: true } });
    afterCreatedAt = anchor?.createdAt;
  }
  return prisma.supportMessage.findMany({
    where: { conversationId, ...(afterCreatedAt ? { createdAt: { gt: afterCreatedAt } } : {}) },
    orderBy: { createdAt: 'asc' },
    take: 200,
    select: { id: true, sender: true, text: true, createdAt: true },
  });
}

interface ConversationForRelay {
  id: string;
  name: string | null;
  email: string | null;
  pageUrl: string | null;
  userId: string | null;
}

async function describeVisitor(conv: ConversationForRelay): Promise<string> {
  let name = conv.name;
  let email = conv.email;
  if (conv.userId) {
    const user = await prisma.user.findUnique({ where: { id: conv.userId }, select: { email: true, displayName: true, plan: true } });
    if (user) {
      name = name || user.displayName;
      email = email || user.email;
      return `${name || 'Без имени'} | ${email} | ${user.plan} | аккаунт`;
    }
  }
  return `${name || 'Без имени'} | ${email || 'без email'} | гость`;
}

async function telegramSend(text: string): Promise<number | null> {
  const { botToken, adminChatId } = config.support;
  if (!botToken || !adminChatId) {
    logger.warn('Support relay skipped: SUPPORT_BOT_TOKEN / SUPPORT_ADMIN_CHAT_ID not set');
    return null;
  }
  const resp = await fetch(`${TELEGRAM_API}/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: adminChatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
  });
  const data = await resp.json().catch(() => ({})) as { ok?: boolean; result?: { message_id?: number }; description?: string };
  if (!resp.ok || !data.ok) {
    throw new Error(`Telegram sendMessage failed: ${resp.status} ${data.description || ''}`.trim());
  }
  return data.result?.message_id ?? null;
}

/** Store a visitor message and relay it to the admin chat. Relay failure is logged, never surfaced as a lost message. */
export async function postUserMessage(conv: ConversationForRelay & { status: string }, text: string, isFirst: boolean) {
  const message = await prisma.supportMessage.create({
    data: { conversationId: conv.id, sender: 'USER', text },
  });
  await prisma.supportConversation.update({
    where: { id: conv.id },
    data: { status: 'OPEN', lastUserMessageAt: message.createdAt, lastSeenAt: new Date() },
  });

  try {
    const who = await describeVisitor(conv);
    const page = conv.pageUrl ? `\nстр: ${conv.pageUrl}` : '';
    const header = `🌐 Веб-чат ${conversationTag(conv.id)}${isFirst ? ' | 🆕 Новый' : ''}\n${who}${page}\n\n`;
    const telegramMessageId = await telegramSend(header + text);
    if (telegramMessageId) {
      await prisma.supportMessage.update({ where: { id: message.id }, data: { telegramMessageId: String(telegramMessageId) } });
    }
  } catch (err) {
    logger.error('Support relay to Telegram failed', {
      conversationId: conv.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return message;
}

/** Called by the support-bot process when the admin replies to a relayed web message. */
export async function postAgentReply(conversationId: string, text: string, telegramMessageId?: string | null) {
  const conv = await prisma.supportConversation.findUnique({ where: { id: conversationId } });
  if (!conv) return null;

  const message = await prisma.supportMessage.create({
    data: { conversationId, sender: 'AGENT', text, telegramMessageId: telegramMessageId || null },
  });
  await prisma.supportConversation.update({
    where: { id: conversationId },
    data: { lastAgentMessageAt: message.createdAt },
  });

  // Visitor left the page: deliver the answer by email as well, when we have one.
  const email = conv.email || (conv.userId
    ? (await prisma.user.findUnique({ where: { id: conv.userId }, select: { email: true } }))?.email
    : null);
  const offline = !conv.lastSeenAt || Date.now() - conv.lastSeenAt.getTime() > OFFLINE_AFTER_MS;
  if (email && offline) {
    sendSupportReplyEmail(email, text).catch((err) => {
      logger.warn('Support reply email failed', { conversationId, error: err instanceof Error ? err.message : String(err) });
    });
  }

  return message;
}

/** Constant-time check of the shared secret used by the support-bot process. */
export function isInternalSecretValid(provided: unknown): boolean {
  const expected = config.support.internalSecret;
  if (!expected || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
