import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

const { tmpRoot, mockPrisma } = vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret';
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
  const osMod = require('os');
  const pathMod = require('path');
  const root = pathMod.join(osMod.tmpdir(), `vibe-reconciler-test-${process.pid}`);
  return {
    tmpRoot: root,
    mockPrisma: {
      project: { findMany: vi.fn() },
    },
  };
});

vi.mock('../lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('../utils/shell', () => ({ setNginxPermissions: vi.fn() }));
vi.mock('../services/logger', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { config } from '../config';
import { reconcileLiveSites } from '../services/site-reconciler.service';
import { resolveSafeChildDir } from '../utils/safe-fs';

describe('storage safety & site reconciler', () => {
  beforeEach(() => {
    fs.mkdirSync(config.sitesDir, { recursive: true });
    fs.mkdirSync(config.backupsDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
    vi.clearAllMocks();
  });

  it('never points Vitest config dirs to production /var/www/vibe-hosting', () => {
    expect(config.sitesDir.startsWith('/var/www/vibe-hosting')).toBe(false);
    expect(config.backupsDir.startsWith('/var/www/vibe-hosting')).toBe(false);
    expect(config.uploadDir.startsWith('/var/www/vibe-hosting')).toBe(false);
  });

  it('self-heals a missing LIVE site from its backup directory', async () => {
    const slug = 'healed-site';
    const backupV1 = path.join(config.backupsDir, slug, 'v1');
    fs.mkdirSync(backupV1, { recursive: true });
    fs.writeFileSync(path.join(backupV1, 'index.html'), '<html><body>Healed</body></html>');

    mockPrisma.project.findMany.mockResolvedValue([
      { id: 'p1', slug, currentVersion: 1 },
    ]);

    const res = await reconcileLiveSites();
    expect(res).toEqual({ totalLive: 1, onDisk: 1, healed: 1, missing: 0 });
    expect(fs.readFileSync(path.join(config.sitesDir, slug, 'index.html'), 'utf-8')).toContain('Healed');
  });

  it('rejects empty, traversal, and root paths in resolveSafeChildDir', () => {
    for (const bad of ['', '.', '..', 'a/b', '../sites']) {
      expect(() => resolveSafeChildDir(config.sitesDir, bad)).toThrow();
    }
    expect(resolveSafeChildDir(config.sitesDir, 'good-slug')).toBe(path.join(config.sitesDir, 'good-slug'));
  });

  it('ignores .env.example and .env.production in config.ignoredFiles', () => {
    expect(config.ignoredFiles).toContain('.env.example');
    expect(config.ignoredFiles).toContain('.env.production');
  });
});
