import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth';
import { supportMessageLimiter } from '../middleware/rateLimit';
import logger from '../services/logger';
import {
  findConversation,
  getOrCreateConversation,
  isInternalSecretValid,
  isValidVisitorKey,
  listMessages,
  postAgentReply,
  postUserMessage,
  touchSeen,
} from '../services/support.service';

const router = Router();

const MAX_MESSAGE_LENGTH = 2000;

function fail(res: Response, status: number, error: string): void {
  res.status(status).json({ error });
}

function serializeConversation(conv: { id: string; status: string; name: string | null; email: string | null }) {
  return { id: conv.id, status: conv.status, name: conv.name, email: conv.email };
}

// POST /api/support/messages — visitor sends a message (creates the conversation on first use)
router.post('/messages', supportMessageLimiter, async (req: AuthRequest, res: Response) => {
  const { visitorKey, text, name, email, pageUrl } = (req.body ?? {}) as Record<string, unknown>;

  if (!isValidVisitorKey(visitorKey)) {
    fail(res, 400, 'Некорректный идентификатор чата');
    return;
  }
  const body = typeof text === 'string' ? text.trim() : '';
  if (!body) {
    fail(res, 400, 'Введите сообщение');
    return;
  }
  if (body.length > MAX_MESSAGE_LENGTH) {
    fail(res, 400, `Сообщение слишком длинное (максимум ${MAX_MESSAGE_LENGTH} символов)`);
    return;
  }
  if (email !== undefined && email !== null && email !== '' && typeof email !== 'string') {
    fail(res, 400, 'Некорректный email');
    return;
  }

  try {
    const existing = await findConversation(visitorKey);
    const conv = await getOrCreateConversation({
      visitorKey,
      userId: req.userId,
      name: typeof name === 'string' ? name : null,
      email: typeof email === 'string' ? email : null,
      pageUrl: typeof pageUrl === 'string' ? pageUrl : null,
      userAgent: (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null),
    });
    const message = await postUserMessage(conv, body, !existing);
    res.status(201).json({
      conversation: serializeConversation(conv),
      message: { id: message.id, sender: message.sender, text: message.text, createdAt: message.createdAt },
    });
  } catch (err) {
    logger.error('Support message error', { requestId: req.requestId, error: err instanceof Error ? err.message : String(err) });
    fail(res, 500, 'Не удалось отправить сообщение. Напишите нам в Telegram: @suuportvibebot');
  }
});

// GET /api/support/messages?visitorKey=…&after=<messageId> — poll for new messages
router.get('/messages', async (req: AuthRequest, res: Response) => {
  const visitorKey = req.query.visitorKey;
  const after = typeof req.query.after === 'string' && req.query.after ? req.query.after : undefined;

  if (!isValidVisitorKey(visitorKey)) {
    fail(res, 400, 'Некорректный идентификатор чата');
    return;
  }

  try {
    const conv = await findConversation(visitorKey);
    if (!conv) {
      res.json({ conversation: null, messages: [] });
      return;
    }
    const [messages] = await Promise.all([
      listMessages(conv.id, after),
      touchSeen(conv.id, conv.lastSeenAt),
    ]);
    res.json({ conversation: serializeConversation(conv), messages });
  } catch (err) {
    logger.error('Support poll error', { requestId: req.requestId, error: err instanceof Error ? err.message : String(err) });
    fail(res, 500, 'Ошибка сервера');
  }
});

// POST /api/support/internal/reply — support-bot relays an admin reply (shared secret, loopback only in practice)
router.post('/internal/reply', async (req: AuthRequest, res: Response) => {
  if (!isInternalSecretValid(req.headers['x-support-secret'])) {
    fail(res, 401, 'Unauthorized');
    return;
  }
  const { conversationId, text, telegramMessageId } = (req.body ?? {}) as Record<string, unknown>;
  const body = typeof text === 'string' ? text.trim() : '';
  if (typeof conversationId !== 'string' || !/^[a-z0-9]{10,40}$/i.test(conversationId) || !body) {
    fail(res, 400, 'conversationId and text are required');
    return;
  }

  try {
    const message = await postAgentReply(conversationId, body.slice(0, 4000), typeof telegramMessageId === 'string' ? telegramMessageId : null);
    if (!message) {
      fail(res, 404, 'Conversation not found');
      return;
    }
    res.status(201).json({ ok: true, messageId: message.id });
  } catch (err) {
    logger.error('Support internal reply error', { error: err instanceof Error ? err.message : String(err) });
    fail(res, 500, 'Internal error');
  }
});

export default router;
