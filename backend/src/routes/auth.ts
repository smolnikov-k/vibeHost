import { Router, Response } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import DOMPurify from 'isomorphic-dompurify';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import { deleteProjectFiles } from '../services/deploy.service';
import { sendPasswordResetEmail, sendVerificationEmail, sendWelcomeEmail } from '../services/email.service';
import { sendEmailOnce } from '../services/email-events.service';
import { forgotPasswordLimiter, loginLimiter, registerLimiter, resetPasswordLimiter, verifyEmailLimiter, resendVerificationLimiter } from '../middleware/rateLimit';
import logger from '../services/logger';
import { linkReferralOnRegister } from '../services/referral';

const router = Router();

/** SMTP round-trip budget for the verification email inside a request. */
const VERIFICATION_EMAIL_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Email send timed out after ${ms}ms`)), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

function sendError(res: Response, status: number, error: string, requestId: string, extra: Record<string, unknown> = {}): void {
  res.status(status).json({ error, ...extra, requestId });
}

router.post('/register', registerLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const { email, password, displayName, referralCode } = req.body;

    if (!email || !password) {
      sendError(res, 400, 'Email и пароль обязательны', requestId);
      return;
    }
    if (!displayName || typeof displayName !== 'string' || displayName.trim().length < 2) {
      sendError(res, 400, 'Укажите имя (минимум 2 символа)', requestId);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      sendError(res, 400, 'Некорректный формат email', requestId);
      return;
    }
    if (password.length < 8) {
      sendError(res, 400, 'Пароль должен содержать минимум 8 символов', requestId);
      return;
    }
    if (!/[a-zA-Zа-яА-ЯёЁ]/.test(password) || !/\d/.test(password)) {
      sendError(res, 400, 'Пароль должен содержать хотя бы одну букву и одну цифру', requestId);
      return;
    }

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      sendError(res, 409, 'Email уже зарегистрирован', requestId);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Generate email verification code + token
    const verifyCode = String(crypto.randomInt(100000, 999999));
    const verifyToken = crypto.randomBytes(32).toString('hex');
    // Store code as "code:token" so we can verify both from one field
    const verifyExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        displayName: displayName ? DOMPurify.sanitize(displayName, { ALLOWED_TAGS: [] }).trim() || null : null,
        emailVerifyCode: `${verifyCode}:${verifyToken}`,
        emailVerifyExpires: verifyExpires,
        storageLimit: BigInt(config.free.maxTotalStorage),
      },
    });

    const token = jwt.sign({ userId: user.id, email: user.email, tokenVersion: user.tokenVersion }, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtExpiresIn });

    linkReferralOnRegister(user.id, referralCode).catch((err) => {
      logger.warn('linkReferralOnRegister failed (outer)', {
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    // Verification email: wait for the SMTP result (bounded) so the client is told the truth.
    // The account is created either way; on failure the user can request the code again.
    const verifyUrl = `${config.frontendUrl}/verify-email?token=${verifyToken}`;
    const emailSent = await withTimeout(sendEmailOnce({
      dedupeKey: `verify:user:${user.id}`,
      eventType: 'email_verification',
      recipientEmail: email,
      userId: user.id,
      category: 'transactional',
      payload: { code: verifyCode },
    }, () => sendVerificationEmail(email, verifyCode, verifyUrl)).then(() => true), VERIFICATION_EMAIL_TIMEOUT_MS)
      .catch((err) => {
        logger.warn('Verification email send failed', {
          requestId,
          email,
          error: err instanceof Error ? err.message : String(err),
        });
        return false;
      });

    // Welcome email (idempotent fire-and-forget)
    sendEmailOnce({
      dedupeKey: `welcome:user:${user.id}`,
      eventType: 'welcome',
      recipientEmail: email,
      userId: user.id,
      category: 'lifecycle',
      payload: { displayName: displayName || null },
    }, () => sendWelcomeEmail(email, displayName || email.split('@')[0])).catch((err) => {
      logger.warn('Welcome email send failed', {
        requestId,
        email,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    res.cookie('vibe_token', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/',
      domain: process.env.NODE_ENV === 'production' ? '.hostingvibe.ru' : undefined,
    });

    res.json({ token, emailSent, user: {
      id: user.id, email: user.email, displayName: user.displayName, plan: user.plan,
      isAdmin: user.isAdmin, storageUsed: Number(user.storageUsed), storageLimit: Number(user.storageLimit), createdAt: user.createdAt,
      emailVerified: user.emailVerified,
    } });
  } catch (err) {
    logger.error('Register error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

router.post('/login', loginLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      sendError(res, 400, 'Email и пароль обязательны', requestId);
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      sendError(res, 401, 'Неверный email или пароль', requestId);
      return;
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      sendError(res, 401, 'Неверный email или пароль', requestId);
      return;
    }

    if (user.isBanned) {
      sendError(res, 403, 'Аккаунт заблокирован', requestId);
      return;
    }

    const token = jwt.sign({ userId: user.id, email: user.email, tokenVersion: user.tokenVersion }, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtExpiresIn });

    // Update last active timestamp (fire-and-forget)
    prisma.user.update({ where: { id: user.id }, data: { lastActiveAt: new Date() } }).catch((err) => {
      logger.warn('Failed to update lastActiveAt', {
        requestId,
        userId: user.id,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    res.cookie('vibe_token', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
      path: '/',
      domain: process.env.NODE_ENV === 'production' ? '.hostingvibe.ru' : undefined,
    });

    res.json({ token, user: {
      id: user.id, email: user.email, displayName: user.displayName, plan: user.plan,
      isAdmin: user.isAdmin, storageUsed: Number(user.storageUsed), storageLimit: Number(user.storageLimit), createdAt: user.createdAt,
      emailVerified: user.emailVerified,
    } });
  } catch (err) {
    logger.error('Login error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

router.get('/me', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    if (!req.userId) {
      sendError(res, 401, 'Требуется авторизация', requestId);
      return;
    }
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: {
        id: true,
        email: true,
        displayName: true,
        phone: true,
        plan: true,
        isAdmin: true,
        storageUsed: true,
        storageLimit: true,
        emailVerified: true,
        avatarUrl: true,
        createdAt: true,
        _count: { select: { projects: true } },
      },
    });
    if (!user) {
      sendError(res, 404, 'Пользователь не найден', requestId);
      return;
    }
    res.json({
      ...user,
      storageUsed: Number(user.storageUsed),
      storageLimit: Number(user.storageLimit),
    });
  } catch (err) {
    logger.error('Me error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

/**
 * GET /api/auth/support-identity - capyops identity_token for the support widget.
 * Signature: base64url(json) + "." + base64url(HMAC-SHA256(payload_b64, secret)) -
 * matches backend/capyops/support/service.py verify_identity_token.
 * Without a session - 401. The secret stays in env and never reaches the client.
 */
router.get('/support-identity', authMiddleware, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const secret = process.env.WIDGET_SIGNING_SECRET_VIBEHOSTING || '';
    if (!secret) {
      sendError(res, 503, 'identity signing is not configured', requestId);
      return;
    }
    const user = await prisma.user.findUnique({
      where: { id: req.userId! },
      select: { id: true, email: true, displayName: true, plan: true },
    });
    if (!user) {
      sendError(res, 401, 'Unauthorized', requestId);
      return;
    }
    const payload = {
      sub: String(user.id),
      user_id: String(user.id),
      email: user.email,
      name: user.displayName || user.email,
      service_id: 'vibehosting',
      plan: user.plan,
      exp: Math.floor(Date.now() / 1000) + 600,
    };
    const payload_b64 = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
    const sig_b64 = crypto.createHmac('sha256', secret).update(payload_b64, 'utf-8').digest('base64url');
    res.json({ capyops_identity_token: `${payload_b64}.${sig_b64}` });
  } catch (err) {
    logger.error('Support identity error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Verify email — by code or token
router.post('/verify-email', verifyEmailLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const { code, token: verifyToken } = req.body;

    if (!code && !verifyToken) {
      sendError(res, 400, 'Укажите код или токен подтверждения', requestId);
      return;
    }

    // Determine which user to look up
    let user;
    if (verifyToken && typeof verifyToken === 'string') {
      // Token-based verification (link click)
      user = await prisma.user.findFirst({
        where: {
          emailVerifyCode: { contains: `:${verifyToken}` },
          emailVerifyExpires: { gt: new Date() },
          emailVerified: false,
        },
      });
    } else if (code && typeof code === 'string') {
      // Code-based verification — need userId from auth
      if (!req.userId) {
        sendError(res, 401, 'Требуется авторизация для подтверждения по коду', requestId);
        return;
      }
      user = await prisma.user.findUnique({ where: { id: req.userId } });
      if (!user || user.emailVerified) {
        res.json({ success: true });
        return;
      }
      // Validate code
      const storedCode = user.emailVerifyCode?.split(':')[0];
      if (storedCode !== code.trim() || !user.emailVerifyExpires || user.emailVerifyExpires < new Date()) {
        sendError(res, 400, 'Неверный или просроченный код', requestId);
        return;
      }
    }

    if (!user) {
      sendError(res, 400, 'Неверный или просроченный код/токен', requestId);
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyCode: null, emailVerifyExpires: null },
    });

    res.json({ success: true });
  } catch (err) {
    logger.error('Verify email error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Resend verification email
router.post('/resend-verification', resendVerificationLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    if (!req.userId) {
      sendError(res, 401, 'Требуется авторизация', requestId);
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) {
      sendError(res, 404, 'Пользователь не найден', requestId);
      return;
    }

    if (user.emailVerified) {
      res.json({ success: true, message: 'Email уже подтверждён' });
      return;
    }

    // Generate new code + token
    const verifyCode = String(crypto.randomInt(100000, 999999));
    const verifyToken = crypto.randomBytes(32).toString('hex');
    const verifyExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerifyCode: `${verifyCode}:${verifyToken}`,
        emailVerifyExpires: verifyExpires,
        storageLimit: BigInt(config.free.maxTotalStorage),
      },
    });

    const verifyUrl = `${config.frontendUrl}/verify-email?token=${verifyToken}`;
    try {
      await withTimeout(sendVerificationEmail(user.email, verifyCode, verifyUrl), VERIFICATION_EMAIL_TIMEOUT_MS);
    } catch (err) {
      logger.warn('Resend verification email failed', {
        requestId,
        email: user.email,
        error: err instanceof Error ? err.message : String(err),
      });
      sendError(res, 502, 'Не удалось отправить письмо. Попробуйте ещё раз через минуту или напишите в поддержку', requestId);
      return;
    }

    res.json({ success: true, message: 'Код отправлен повторно' });
  } catch (err) {
    logger.error('Resend verification error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Forgot password — generate reset token
router.post('/forgot-password', forgotPasswordLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const { email } = req.body;
    if (!email) {
      sendError(res, 400, 'Email обязателен', requestId);
      return;
    }

    const user = await prisma.user.findUnique({ where: { email } });
    // Always return success to prevent email enumeration
    if (!user) {
      res.json({ message: 'Если аккаунт с таким email существует, ссылка для сброса отправлена' });
      return;
    }

    // Invalidate previous tokens
    await prisma.passwordReset.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });

    // Generate secure token (URL-safe); store hash in DB, send raw token in email
    const tokenRaw = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(tokenRaw).digest('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    const resetRecord = await prisma.passwordReset.create({
      data: { userId: user.id, token: tokenHash, expiresAt },
    });

    // Send reset email with raw token (idempotent fire-and-forget, don't leak success/failure)
    sendEmailOnce({
      dedupeKey: `password_reset:reset:${resetRecord.id}`,
      eventType: 'password_reset',
      recipientEmail: email,
      userId: user.id,
      category: 'transactional',
      payload: { resetId: resetRecord.id },
    }, () => sendPasswordResetEmail(email, tokenRaw)).catch((err) => {
      logger.warn('Password reset email send failed', {
        requestId,
        email,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    res.json({ message: 'Если аккаунт с таким email существует, ссылка для сброса отправлена' });
  } catch (err) {
    logger.error('Forgot password error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Reset password with token
router.post('/reset-password', resetPasswordLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      sendError(res, 400, 'Токен и новый пароль обязательны', requestId);
      return;
    }
    if (password.length < 8) {
      sendError(res, 400, 'Пароль должен содержать минимум 8 символов', requestId);
      return;
    }
    if (!/[a-zA-Zа-яА-ЯёЁ]/.test(password) || !/\d/.test(password)) {
      sendError(res, 400, 'Пароль должен содержать хотя бы одну букву и одну цифру', requestId);
      return;
    }

    // Hash the incoming token to compare with stored hash
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const resetRecord = await prisma.passwordReset.findUnique({
      where: { token: tokenHash },
      include: { user: true },
    });

    if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt < new Date()) {
      sendError(res, 400, 'Недействительная или просроченная ссылка', requestId);
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Update password, increment tokenVersion and mark token as used
    await prisma.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await prisma.passwordReset.update({
      where: { id: resetRecord.id },
      data: { usedAt: new Date() },
    });

    res.json({ message: 'Пароль успешно изменён' });
  } catch (err) {
    logger.error('Reset password error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Change password
router.post('/change-password', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    if (!req.userId) {
      sendError(res, 401, 'Требуется авторизация', requestId);
      return;
    }

    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      sendError(res, 400, 'Текущий и новый пароль обязательны', requestId);
      return;
    }
    if (newPassword.length < 8) {
      sendError(res, 400, 'Новый пароль должен содержать минимум 8 символов', requestId);
      return;
    }
    if (!/[a-zA-Zа-яА-ЯёЁ]/.test(newPassword) || !/\d/.test(newPassword)) {
      sendError(res, 400, 'Новый пароль должен содержать хотя бы одну букву и одну цифру', requestId);
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) {
      sendError(res, 404, 'Пользователь не найден', requestId);
      return;
    }

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      sendError(res, 401, 'Неверный текущий пароль', requestId);
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });

    res.json({ message: 'Пароль успешно изменён' });
  } catch (err) {
    logger.error('Change password error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Update profile
router.put('/profile', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    if (!req.userId) {
      sendError(res, 401, 'Требуется авторизация', requestId);
      return;
    }

    const { displayName, phone } = req.body;
    if (displayName !== undefined && typeof displayName !== 'string') {
      sendError(res, 400, 'Некорректное имя', requestId);
      return;
    }
    if (phone !== undefined && typeof phone !== 'string') {
      sendError(res, 400, 'Некорректный телефон', requestId);
      return;
    }

    const trimmed = displayName ? DOMPurify.sanitize(displayName, { ALLOWED_TAGS: [] }).trim() || null : null;
    if (trimmed && trimmed.length > 50) {
      sendError(res, 400, 'Имя не более 50 символов', requestId);
      return;
    }

    const phoneTrimmed = phone?.replace(/[^+\d]/g, '') || null;
    if (phoneTrimmed && (phoneTrimmed.length < 10 || phoneTrimmed.length > 15)) {
      sendError(res, 400, 'Телефон должен содержать от 10 до 15 цифр', requestId);
      return;
    }

    const updateData: Record<string, unknown> = {};
    if (displayName !== undefined) updateData.displayName = trimmed;
    if (phone !== undefined) updateData.phone = phoneTrimmed;

    const user = await prisma.user.update({
      where: { id: req.userId },
      data: updateData,
      select: { id: true, email: true, displayName: true, phone: true, plan: true, isAdmin: true, storageUsed: true, storageLimit: true, createdAt: true },
    });

    res.json({
      ...user,
      storageUsed: Number(user.storageUsed),
      storageLimit: Number(user.storageLimit),
    });
  } catch (err) {
    logger.error('Update profile error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});

// Logout — clear httpOnly auth cookie
router.post('/logout', (_req: AuthRequest, res: Response) => {
  res.cookie('vibe_token', '', {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 0,
    path: '/',
    domain: process.env.NODE_ENV === 'production' ? '.hostingvibe.ru' : undefined,
  });
  res.json({ message: 'Вы вышли из системы' });
});

// Delete account (152-ФЗ compliance)
router.delete('/account', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    if (!req.userId) {
      sendError(res, 401, 'Требуется авторизация', requestId);
      return;
    }

    const { password } = req.body;
    if (!password) {
      sendError(res, 400, 'Введите пароль для подтверждения', requestId);
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: { projects: true },
    });
    if (!user) {
      sendError(res, 404, 'Пользователь не найден', requestId);
      return;
    }

    // Verify password
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      sendError(res, 401, 'Неверный пароль', requestId);
      return;
    }

    // Delete all project files from disk (best-effort)
    for (const project of user.projects) {
      try {
        deleteProjectFiles(project.slug);
      } catch (err) {
        logger.error('Delete account file cleanup failed', {
          requestId,
          projectId: project.id,
          slug: project.slug,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Delete user (cascades: projects, deployments, domains, passwordResets)
    await prisma.user.delete({ where: { id: user.id } });

    res.json({ message: 'Аккаунт удалён' });
  } catch (err) {
    logger.error('Delete account error', { requestId, error: err });
    res.status(500).json({ error: 'Ошибка сервера', requestId });
  }
});


// === Yandex ID OAuth ===

interface YandexOAuthCookiePayload {
  state: string;
  codeVerifier: string;
  next: string;
  ref?: string;
  exp: number;
}

function readRawCookie(req: AuthRequest, name: string): string | undefined {
  if (req.cookies && typeof req.cookies[name] === 'string') {
    return req.cookies[name];
  }
  const raw = req.headers.cookie;
  if (!raw) return undefined;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

function signOAuthCookie(payload: YandexOAuthCookiePayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyOAuthCookie(raw: string | undefined): YandexOAuthCookiePayload | null {
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const data = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expectedSig = crypto.createHmac('sha256', config.jwtSecret).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as YandexOAuthCookiePayload;
    if (!parsed || typeof parsed.state !== 'string' || typeof parsed.codeVerifier !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeNextPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/projects';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.length > 200) {
    return '/projects';
  }
  return raw;
}

function appendQueryParam(path: string, key: string, value: string): string {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

router.get('/providers', (_req: AuthRequest, res: Response) => {
  res.json({
    yandex: Boolean(config.yandexOAuth.clientId && config.yandexOAuth.clientSecret),
  });
});

router.get('/yandex', (req: AuthRequest, res: Response) => {
  if (!config.yandexOAuth.clientId || !config.yandexOAuth.clientSecret) {
    res.redirect('/login?error=yandex_not_configured');
    return;
  }

  const state = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const next = sanitizeNextPath(req.query.next);
  const ref = typeof req.query.ref === 'string' && req.query.ref.trim()
    ? req.query.ref.trim().slice(0, 64)
    : undefined;

  const signed = signOAuthCookie({
    state,
    codeVerifier,
    next,
    ref,
    exp: Date.now() + 10 * 60 * 1000,
  });

  res.cookie('vibe_yandex_oauth', signed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000,
    path: '/api/auth/yandex',
  });

  const authUrl = new URL('https://oauth.yandex.ru/authorize');
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', config.yandexOAuth.clientId);
  authUrl.searchParams.set('redirect_uri', config.yandexOAuth.redirectUri);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  const scopes = config.yandexOAuth.scopes.trim();
  if (scopes) {
    authUrl.searchParams.set('scope', scopes);
  }

  res.redirect(authUrl.toString());
});

router.get('/yandex/callback', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  res.cookie('vibe_yandex_oauth', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 0,
    path: '/api/auth/yandex',
  });

  try {
    if (req.query.error) {
      res.redirect('/login?error=yandex_cancelled');
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieData = verifyOAuthCookie(readRawCookie(req, 'vibe_yandex_oauth'));

    if (!code || !state || !cookieData) {
      res.redirect('/login?error=yandex_invalid_state');
      return;
    }

    const stateBuf = Buffer.from(state, 'utf8');
    const expectedBuf = Buffer.from(cookieData.state, 'utf8');
    if (stateBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(stateBuf, expectedBuf)) {
      res.redirect('/login?error=yandex_invalid_state');
      return;
    }

    if (!config.yandexOAuth.clientId || !config.yandexOAuth.clientSecret) {
      res.redirect('/login?error=yandex_not_configured');
      return;
    }

    const tokenBody = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: config.yandexOAuth.clientId,
      client_secret: config.yandexOAuth.clientSecret,
      code_verifier: cookieData.codeVerifier,
      redirect_uri: config.yandexOAuth.redirectUri,
    });

    const tokenRes = await fetch('https://oauth.yandex.ru/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
      signal: AbortSignal.timeout(10_000),
    });

    if (!tokenRes.ok) {
      logger.warn('Yandex OAuth token exchange failed', { requestId, status: tokenRes.status });
      res.redirect('/login?error=yandex_failed');
      return;
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) {
      res.redirect('/login?error=yandex_failed');
      return;
    }

    const profileRes = await fetch('https://login.yandex.ru/info?format=json', {
      headers: { Authorization: `OAuth ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });

    if (!profileRes.ok) {
      logger.warn('Yandex OAuth profile fetch failed', { requestId, status: profileRes.status });
      res.redirect('/login?error=yandex_failed');
      return;
    }

    const profile = (await profileRes.json()) as {
      id?: string;
      default_email?: string;
      emails?: string[];
      display_name?: string;
      real_name?: string;
      first_name?: string;
      last_name?: string;
      default_phone?: { number?: string };
      default_avatar_id?: string;
      is_avatar_empty?: boolean;
    };

    const yandexId = String(profile.id || '').trim();
    const rawEmail = String(profile.default_email || profile.emails?.[0] || '').trim().toLowerCase();
    if (!yandexId || !rawEmail) {
      res.redirect('/login?error=yandex_no_email');
      return;
    }

    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
    const displayName = (profile.display_name || profile.real_name || fullName || rawEmail.split('@')[0])
      .trim()
      .slice(0, 100);
    const phone = profile.default_phone?.number ? String(profile.default_phone.number).slice(0, 30) : null;
    const avatarUrl = profile.default_avatar_id && !profile.is_avatar_empty
      ? `https://avatars.yandex.net/get-yapic/${profile.default_avatar_id}/islands-200`
      : null;

    let isNewUser = false;
    let user = await prisma.user.findUnique({ where: { yandexId } });

    if (user) {
      if (user.isBanned) {
        res.redirect('/login?error=banned');
        return;
      }
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          lastActiveAt: new Date(),
          avatarUrl: avatarUrl || user.avatarUrl,
          phone: user.phone || phone,
        },
      });
    } else {
      const existing = await prisma.user.findUnique({ where: { email: rawEmail } });
      if (existing) {
        if (existing.isBanned) {
          res.redirect('/login?error=banned');
          return;
        }
        const preHijackPatch = !existing.emailVerified
          ? {
              passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12),
              tokenVersion: { increment: 1 },
            }
          : {};
        user = await prisma.user.update({
          where: { id: existing.id },
          data: {
            yandexId,
            emailVerified: true,
            displayName: existing.displayName || displayName,
            avatarUrl: avatarUrl || existing.avatarUrl,
            phone: existing.phone || phone,
            lastActiveAt: new Date(),
            ...preHijackPatch,
          },
        });
      } else {
        isNewUser = true;
        const randomPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
        user = await prisma.user.create({
          data: {
            email: rawEmail,
            passwordHash: randomPasswordHash,
            displayName,
            phone,
            yandexId,
            avatarUrl,
            emailVerified: true,
            lastActiveAt: new Date(),
          },
        });

        if (cookieData.ref) {
          try {
            await linkReferralOnRegister(user.id, cookieData.ref);
          } catch (refErr) {
            logger.warn('Yandex OAuth referral link failed', { requestId, userId: user.id, error: refErr });
          }
        }

        sendEmailOnce({
          dedupeKey: `welcome:user:${user.id}`,
          eventType: 'welcome',
          recipientEmail: user.email,
          userId: user.id,
          category: 'lifecycle',
          payload: { displayName: user.displayName || null },
        }, () => sendWelcomeEmail(user!.email, user!.displayName || user!.email.split('@')[0])).catch((emailErr) => {
          logger.warn('Yandex OAuth welcome email failed', { requestId, userId: user!.id, error: emailErr });
        });
      }
    }

    const token = jwt.sign(
      { userId: user.id, tv: user.tokenVersion },
      config.jwtSecret,
      { expiresIn: '7d' }
    );

    res.cookie('vibe_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
      domain: process.env.NODE_ENV === 'production' ? '.hostingvibe.ru' : undefined,
    });

    const target = isNewUser ? appendQueryParam(cookieData.next, 'ym_reg', '1') : cookieData.next;
    res.redirect(target);
  } catch (err) {
    logger.error('Yandex OAuth callback error', { requestId, error: err instanceof Error ? err.message : String(err) });
    res.redirect('/login?error=yandex_failed');
  }
});

export default router;
