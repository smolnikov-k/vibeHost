import { describe, it, expect, vi, beforeEach } from 'vitest';
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import http from 'http';

const { mockPrisma, mockTrackPageView } = vi.hoisted(() => {
  const mockPrisma = {
    user: { findUnique: vi.fn() },
    domain: { findFirst: vi.fn() },
  };
  const mockTrackPageView = vi.fn();
  return { mockPrisma, mockTrackPageView };
});

vi.mock('redis', () => ({
  createClient: () => ({
    connect: () => Promise.reject(new Error('redis mocked off')),
    on: vi.fn(),
  }),
}));

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../config', () => ({
  config: {
    jwtSecret: 'test-jwt-secret-key',
    jwtExpiresIn: '7d',
    redisUrl: 'redis://localhost:6379/4',
    corsOrigins: ['https://hostingvibe.ru', 'https://www.hostingvibe.ru'],
    frontendUrl: 'https://hostingvibe.ru',
    smtp: { host: '127.0.0.1' },
    free: { maxTotalStorage: 104857600 },
  },
}));
vi.mock('../services/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../services/analytics.service', () => ({
  trackPageView: mockTrackPageView,
  getProjectAnalytics: vi.fn(),
}));
vi.mock('../services/deploy.service', () => ({
  deleteProjectFiles: vi.fn(),
}));
vi.mock('../services/email.service', () => ({
  sendPasswordResetEmail: vi.fn(),
  sendVerificationEmail: vi.fn(),
  sendWelcomeEmail: vi.fn(),
}));
vi.mock('../services/email-events.service', () => ({
  sendEmailOnce: vi.fn(),
}));
vi.mock('../services/referral', () => ({
  linkReferralOnRegister: vi.fn(),
}));

import { deployLimiter, DEPLOY_LIMIT_FREE, DEPLOY_LIMIT_PRO } from '../middleware/rateLimit';
import { publicTrackRouter } from '../routes/analytics';
import authRoutes from '../routes/auth';
import pixelRoutes from '../routes/pixel';

function buildApp(): http.Server {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const uid = req.headers['x-test-user'];
    if (typeof uid === 'string') {
      (req as Request & { userId?: string }).userId = uid;
    }
    next();
  });

  app.post('/api/projects/:id/deploy', deployLimiter, (req: Request, res: Response) => {
    if (req.body?.fail) {
      res.status(400).json({ error: 'bad archive' });
      return;
    }
    res.json({ ok: true });
  });

  app.use('/api/track', publicTrackRouter);
  app.use('/api/auth', authRoutes);
  app.use('/api', pixelRoutes);

  return app as unknown as http.Server;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockTrackPageView.mockResolvedValue(true);
});

describe('deployLimiter plan-aware and user-keyed limits', () => {
  it('blocks FREE user on 6th successful deploy with 429', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ plan: 'FREE', isAdmin: false });
    const app = buildApp();

    for (let i = 0; i < DEPLOY_LIMIT_FREE; i++) {
      const res = await request(app)
        .post('/api/projects/p1/deploy')
        .set('x-test-user', 'free-user-1')
        .send({});
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .post('/api/projects/p1/deploy')
      .set('x-test-user', 'free-user-1')
      .send({});
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toContain('5 в час');
  });

  it('allows PRO user past FREE limit (6th and 7th deploys succeed)', async () => {
    expect(DEPLOY_LIMIT_PRO).toBeGreaterThanOrEqual(30);
    mockPrisma.user.findUnique.mockResolvedValue({ plan: 'PRO', isAdmin: false });
    const app = buildApp();

    for (let i = 0; i < 7; i++) {
      const res = await request(app)
        .post('/api/projects/p1/deploy')
        .set('x-test-user', 'pro-user-1')
        .send({});
      expect(res.status).toBe(200);
    }
  });

  it('isolates deploy limits per user even when sharing the same IP', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ plan: 'FREE', isAdmin: false });
    const app = buildApp();
    const sharedIp = '109.61.198.208';

    for (let i = 0; i < DEPLOY_LIMIT_FREE; i++) {
      await request(app)
        .post('/api/projects/p1/deploy')
        .set('x-forwarded-for', sharedIp)
        .set('x-test-user', 'shared-ip-user-a')
        .send({});
    }

    const blockedA = await request(app)
      .post('/api/projects/p1/deploy')
      .set('x-forwarded-for', sharedIp)
      .set('x-test-user', 'shared-ip-user-a')
      .send({});
    expect(blockedA.status).toBe(429);

    const allowedB = await request(app)
      .post('/api/projects/p2/deploy')
      .set('x-forwarded-for', sharedIp)
      .set('x-test-user', 'shared-ip-user-b')
      .send({});
    expect(allowedB.status).toBe(200);
  });

  it('does not count 400 validation errors toward deploy quota', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ plan: 'FREE', isAdmin: false });
    const app = buildApp();

    for (let i = 0; i < 3; i++) {
      const failed = await request(app)
        .post('/api/projects/p1/deploy')
        .set('x-test-user', 'free-user-skip-err')
        .send({ fail: true });
      expect(failed.status).toBe(400);
    }

    for (let i = 0; i < DEPLOY_LIMIT_FREE; i++) {
      const ok = await request(app)
        .post('/api/projects/p1/deploy')
        .set('x-test-user', 'free-user-skip-err')
        .send({});
      expect(ok.status).toBe(200);
    }
  });
});

describe('publicTrackRouter CORS and routing', () => {
  it('handles OPTIONS /api/track for *.hostingvibe.ru with credentials', async () => {
    const app = buildApp();
    const res = await request(app)
      .options('/api/track')
      .set('Origin', 'https://mirochka.hostingvibe.ru')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://mirochka.hostingvibe.ru');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('handles OPTIONS /api/track for verified custom domain', async () => {
    mockPrisma.domain.findFirst.mockResolvedValue({ id: 'dom-1' });
    const app = buildApp();
    const res = await request(app)
      .options('/api/track')
      .set('Origin', 'https://market.sova-retro.ru')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://market.sova-retro.ru');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('omits CORS headers on OPTIONS /api/track for untrusted origin', async () => {
    mockPrisma.domain.findFirst.mockResolvedValue(null);
    const app = buildApp();
    const res = await request(app)
      .options('/api/track')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('tracks POST /api/track from user site origin and returns ok', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/track')
      .set('Origin', 'https://mirochka.hostingvibe.ru')
      .send({ slug: 'mirochka', path: '/' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(res.headers['access-control-allow-origin']).toBe('https://mirochka.hostingvibe.ru');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(mockTrackPageView).toHaveBeenCalledWith(expect.objectContaining({
      slug: 'mirochka',
      path: '/',
    }));
  });
});

describe('auth cookie SameSite policy', () => {
  it('sets SameSite=Lax on vibe_token cookie', async () => {
    const app = buildApp();
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).toBe(200);
    const setCookie = res.headers['set-cookie'];
    expect(Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie)).toContain('SameSite=Lax');
    expect(Array.isArray(setCookie) ? setCookie.join(';') : String(setCookie)).not.toContain('SameSite=Strict');
  });
});


describe('vibe-analytics.js Shadow DOM badge and CORS headers', () => {
  it('serves vibe-analytics.js with cross-origin headers and Shadow DOM badge snippet', async () => {
    const app = buildApp();
    const res = await request(app).get('/api/vibe-analytics.js');
    expect(res.status).toBe(200);
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(res.text).toContain('attachShadow');
    expect(res.text).toContain('delegatesFocus:true');
    expect(res.text).toContain('showBadge');
  });
});
