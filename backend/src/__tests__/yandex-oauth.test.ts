import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import http from 'http';
import request from 'supertest';

vi.mock('redis', () => ({
  createClient: () => ({
    connect: () => Promise.reject(new Error('redis mocked off')),
    on: vi.fn(),
  }),
}));

vi.mock('../lib/prisma', () => ({
  prisma: {
    user: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

vi.mock('../config', () => ({
  config: {
    jwtSecret: 'test-jwt-secret-key',
    jwtExpiresIn: '7d',
    redisUrl: 'redis://localhost:6379/4',
    corsOrigins: ['https://hostingvibe.ru'],
    frontendUrl: 'https://hostingvibe.ru',
    smtp: { host: '127.0.0.1' },
    free: { maxTotalStorage: 104857600 },
    yandexOAuth: {
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      redirectUri: 'https://hostingvibe.ru/api/auth/yandex/callback',
      scopes: 'login:email login:info login:avatar',
    },
  },
}));

vi.mock('../services/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import authRoutes from '../routes/auth';

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);

describe('Yandex OAuth endpoints', () => {
  it('GET /api/auth/providers returns yandex: true when configured', async () => {
    const res = await request(app as unknown as http.Server).get('/api/auth/providers');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ yandex: true });
  });

  it('GET /api/auth/yandex redirects to oauth.yandex.ru with PKCE S256 and sets HttpOnly cookie', async () => {
    const res = await request(app as unknown as http.Server).get('/api/auth/yandex?next=/billing');
    expect(res.status).toBe(302);
    const location = res.headers.location;
    expect(location).toBeDefined();
    const url = new URL(location);
    expect(url.origin + url.pathname).toBe('https://oauth.yandex.ru/authorize');
    expect(url.searchParams.get('client_id')).toBe('test-client-id');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(url.searchParams.get('state')).toBeTruthy();

    const cookies = res.headers['set-cookie'] as unknown as string[] | undefined;
    expect(cookies?.some((c) => c.startsWith('vibe_yandex_oauth=') && c.includes('HttpOnly'))).toBe(true);
  });

  it('GET /api/auth/yandex/callback rejects mismatched/missing state cookie', async () => {
    const res = await request(app as unknown as http.Server).get('/api/auth/yandex/callback?code=abc&state=wrong');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login?error=yandex_invalid_state');
  });
});
