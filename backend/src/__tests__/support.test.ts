import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import http from 'http';

const { mockPrisma, mockFetch } = vi.hoisted(() => {
  const mockPrisma = {
    supportConversation: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    supportMessage: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    user: { findUnique: vi.fn() },
  };
  const mockFetch = vi.fn();
  return { mockPrisma, mockFetch };
});

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../config', () => ({
  config: {
    frontendUrl: 'https://test.example.com',
    support: { botToken: 'bot-token', adminChatId: '111', internalSecret: 'shared-secret' },
  },
}));
vi.mock('../services/email.service', () => ({ sendSupportReplyEmail: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../services/logger', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../middleware/rateLimit', () => ({
  supportMessageLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import supportRoutes from '../routes/support';
import { isValidVisitorKey, isInternalSecretValid } from '../services/support.service';
import { sendSupportReplyEmail } from '../services/email.service';

const VISITOR_KEY = 'a'.repeat(32);
const CONV = { id: 'cmuconv0000000000000001', visitorKey: VISITOR_KEY, userId: null, name: 'Тест', email: 't@example.com', status: 'OPEN', pageUrl: '/pricing', lastSeenAt: new Date() };

function buildApp(): http.Server {
  const app = express();
  app.use(express.json());
  app.use('/api/support', supportRoutes);
  // supertest accepts the Express handler at runtime; the local express typings are not callable, hence the cast
  return app as unknown as http.Server;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, result: { message_id: 42 } }) });
  mockPrisma.supportConversation.update.mockImplementation(async ({ data }: { data: object }) => ({ ...CONV, ...data }));
  mockPrisma.supportMessage.create.mockImplementation(async ({ data }: { data: object }) => ({ id: 'msg1', createdAt: new Date(), ...data }));
  mockPrisma.supportMessage.update.mockResolvedValue({});
});

describe('support validators', () => {
  it('accepts only opaque visitor keys of 16-64 url-safe chars', () => {
    expect(isValidVisitorKey(VISITOR_KEY)).toBe(true);
    expect(isValidVisitorKey('short')).toBe(false);
    expect(isValidVisitorKey('x'.repeat(65))).toBe(false);
    expect(isValidVisitorKey('has space here!!')).toBe(false);
    expect(isValidVisitorKey(123)).toBe(false);
  });

  it('checks the internal secret in constant time and rejects empty/mismatched values', () => {
    expect(isInternalSecretValid('shared-secret')).toBe(true);
    expect(isInternalSecretValid('shared-secre')).toBe(false);
    expect(isInternalSecretValid('')).toBe(false);
    expect(isInternalSecretValid(undefined)).toBe(false);
  });
});

describe('POST /api/support/messages', () => {
  it('rejects a malformed visitor key and empty text', async () => {
    const app = buildApp();
    expect((await request(app).post('/api/support/messages').send({ visitorKey: 'nope', text: 'hi' })).status).toBe(400);
    expect((await request(app).post('/api/support/messages').send({ visitorKey: VISITOR_KEY, text: '   ' })).status).toBe(400);
    expect((await request(app).post('/api/support/messages').send({ visitorKey: VISITOR_KEY, text: 'x'.repeat(2001) })).status).toBe(400);
    expect(mockPrisma.supportMessage.create).not.toHaveBeenCalled();
  });

  it('creates the conversation on first message, stores it and relays to the Telegram admin chat', async () => {
    mockPrisma.supportConversation.findUnique.mockResolvedValue(null);
    mockPrisma.supportConversation.create.mockResolvedValue(CONV);
    const res = await request(buildApp()).post('/api/support/messages')
      .send({ visitorKey: VISITOR_KEY, text: 'Помогите с доменом', name: 'Тест', email: 't@example.com', pageUrl: '/pricing' });

    expect(res.status).toBe(201);
    expect(res.body.conversation.id).toBe(CONV.id);
    expect(res.body.message.sender).toBe('USER');
    expect(mockPrisma.supportConversation.create).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://api.telegram.org/botbot-token/sendMessage');
    const payload = JSON.parse((init as { body: string }).body);
    expect(payload.chat_id).toBe('111');
    expect(payload.text).toContain(`#web-${CONV.id}`);
    expect(payload.text).toContain('🆕 Новый');
    expect(payload.text).toContain('Помогите с доменом');
    // telegram message id is kept so the reply bridge can reference it
    expect(mockPrisma.supportMessage.update).toHaveBeenCalledWith(expect.objectContaining({ data: { telegramMessageId: '42' } }));
  });

  it('still stores the message when Telegram is down (relay failure is logged, not surfaced)', async () => {
    mockPrisma.supportConversation.findUnique.mockResolvedValue(CONV);
    mockFetch.mockRejectedValue(new Error('ECONNRESET'));
    const res = await request(buildApp()).post('/api/support/messages').send({ visitorKey: VISITOR_KEY, text: 'Ещё вопрос' });
    expect(res.status).toBe(201);
    expect(mockPrisma.supportMessage.create).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/support/messages', () => {
  it('returns an empty conversation for unknown keys and the history for known ones', async () => {
    mockPrisma.supportConversation.findUnique.mockResolvedValueOnce(null);
    const empty = await request(buildApp()).get(`/api/support/messages?visitorKey=${VISITOR_KEY}`);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ conversation: null, messages: [] });

    mockPrisma.supportConversation.findUnique.mockResolvedValueOnce({ ...CONV, lastSeenAt: new Date(Date.now() - 60_000) });
    mockPrisma.supportMessage.findMany.mockResolvedValue([{ id: 'm1', sender: 'USER', text: 'a', createdAt: new Date() }]);
    const full = await request(buildApp()).get(`/api/support/messages?visitorKey=${VISITOR_KEY}`);
    expect(full.status).toBe(200);
    expect(full.body.messages).toHaveLength(1);
    // polling marks the visitor as online (throttled: lastSeenAt older than 30s)
    expect(mockPrisma.supportConversation.update).toHaveBeenCalledWith(expect.objectContaining({ data: { lastSeenAt: expect.any(Date) } }));
  });
});

describe('POST /api/support/internal/reply', () => {
  it('requires the shared secret', async () => {
    const res = await request(buildApp()).post('/api/support/internal/reply')
      .set('X-Support-Secret', 'wrong').send({ conversationId: CONV.id, text: 'hi' });
    expect(res.status).toBe(401);
    expect(mockPrisma.supportMessage.create).not.toHaveBeenCalled();
  });

  it('stores the agent reply and emails it only when the visitor is offline', async () => {
    // online visitor: no email
    mockPrisma.supportConversation.findUnique.mockResolvedValueOnce({ ...CONV, lastSeenAt: new Date() });
    let res = await request(buildApp()).post('/api/support/internal/reply')
      .set('X-Support-Secret', 'shared-secret').send({ conversationId: CONV.id, text: 'Ответ', telegramMessageId: '7' });
    expect(res.status).toBe(201);
    expect(mockPrisma.supportMessage.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sender: 'AGENT', text: 'Ответ', telegramMessageId: '7' }) }));
    expect(sendSupportReplyEmail).not.toHaveBeenCalled();

    // visitor gone for 10 minutes: reply also goes by email
    mockPrisma.supportConversation.findUnique.mockResolvedValueOnce({ ...CONV, lastSeenAt: new Date(Date.now() - 10 * 60_000) });
    res = await request(buildApp()).post('/api/support/internal/reply')
      .set('X-Support-Secret', 'shared-secret').send({ conversationId: CONV.id, text: 'Ответ 2' });
    expect(res.status).toBe(201);
    expect(sendSupportReplyEmail).toHaveBeenCalledWith('t@example.com', 'Ответ 2');
  });

  it('returns 404 for an unknown conversation', async () => {
    mockPrisma.supportConversation.findUnique.mockResolvedValueOnce(null);
    const res = await request(buildApp()).post('/api/support/internal/reply')
      .set('X-Support-Secret', 'shared-secret').send({ conversationId: 'cmuunknown000000000000', text: 'x' });
    expect(res.status).toBe(404);
  });
});
