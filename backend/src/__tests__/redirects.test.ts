import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.hoisted(() => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-redirects';
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://test:test@localhost:5432/test';
});
import fs from 'fs';
import os from 'os';
import path from 'path';
import { config } from '../config';
import {
  parseRedirectsFile,
  carryForwardRedirectsIfMissing,
  syncProjectRedirects,
  removeProjectRedirects,
  getRedirectsMapDir,
} from '../services/redirects.service';

describe('redirects.service', () => {
  const origSitesDir = config.sitesDir;
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-redirects-test-'));
    (config as { sitesDir: string }).sitesDir = path.join(tmpRoot, 'sites');
    fs.mkdirSync(config.sitesDir, { recursive: true });
  });

  afterEach(() => {
    (config as { sitesDir: string }).sitesDir = origSitesDir;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('parses valid 301 and 302 rules with comments and blank lines', () => {
    const res = parseRedirectsFile(`
      # SEO redirects
      /blog/index.html /blog/ 301

      /old.html /new/
      /promo /temp-promo 302
    `);
    expect(res.errors).toHaveLength(0);
    expect(res.rules).toEqual([
      { source: '/blog/index.html', target: '/blog/', status: 301, line: 3 },
      { source: '/old.html', target: '/new/', status: 301, line: 5 },
      { source: '/promo', target: '/temp-promo', status: 302, line: 6 },
    ]);
  });

  it('rejects invalid status, anchors, queries, self-loops, mutual loops, and duplicates', () => {
    const res = parseRedirectsFile([
      '/a.html /b/ 307',
      '/c.html /d/#sec 301',
      '/e.html /f/?x=1 301',
      '/same.html /same.html 301',
      '/x /y 301',
      '/y /x 301',
      '/dup /t1 301',
      '/dup /t2 301',
      '/_redirects /home 301',
    ].join('\n'));
    expect(res.errors.length).toBe(7);
    expect(res.rules.map((r) => r.source)).toEqual(['/x', '/dup']);
  });

  it('carries forward _redirects only when missing in target', () => {
    const src = path.join(tmpRoot, 'src');
    const dst1 = path.join(tmpRoot, 'dst1');
    const dst2 = path.join(tmpRoot, 'dst2');
    fs.mkdirSync(src);
    fs.mkdirSync(dst1);
    fs.mkdirSync(dst2);

    fs.writeFileSync(path.join(src, '_redirects'), '/a /b 301\n');
    fs.writeFileSync(path.join(dst2, '_redirects'), '/c /d 301\n');

    expect(carryForwardRedirectsIfMissing(src, dst1)).toBe(true);
    expect(fs.readFileSync(path.join(dst1, '_redirects'), 'utf-8')).toBe('/a /b 301\n');

    expect(carryForwardRedirectsIfMissing(src, dst2)).toBe(false);
    expect(fs.readFileSync(path.join(dst2, '_redirects'), 'utf-8')).toBe('/c /d 301\n');
  });

  it('writes and removes nginx map files in test environment', () => {
    const siteDir = path.join(config.sitesDir, 'demo-site');
    fs.mkdirSync(siteDir, { recursive: true });
    fs.writeFileSync(
      path.join(siteDir, '_redirects'),
      '/old.html /new/ 301\n/tmp.html /tmp/ 302\n',
    );

    const synced = syncProjectRedirects('demo-site', siteDir);
    expect(synced.rulesCount).toBe(2);

    const mapDir = getRedirectsMapDir();
    expect(fs.readFileSync(path.join(mapDir, 'demo-site_301.map'), 'utf-8')).toBe(
      '"demo-site:/old.html" "/new/";\n',
    );
    expect(fs.readFileSync(path.join(mapDir, 'demo-site_302.map'), 'utf-8')).toBe(
      '"demo-site:/tmp.html" "/tmp/";\n',
    );

    removeProjectRedirects('demo-site');
    expect(fs.existsSync(path.join(mapDir, 'demo-site_301.map'))).toBe(false);
    expect(fs.existsSync(path.join(mapDir, 'demo-site_302.map'))).toBe(false);
  });
});
