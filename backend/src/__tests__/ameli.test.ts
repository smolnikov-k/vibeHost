import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import jwt from 'jsonwebtoken';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vibe-ameli-test-'));
const tmpDrafts = path.join(tmpRoot, 'drafts');
const tmpFailed = path.join(tmpRoot, 'failed');
const tmpSites = path.join(tmpRoot, 'sites');
const tmpBackups = path.join(tmpRoot, 'backups');

let resolveWorkspacePath: typeof import('../services/ameli/workspace.service').resolveWorkspacePath;
let writeWorkspaceFile: typeof import('../services/ameli/workspace.service').writeWorkspaceFile;
let patchWorkspaceFile: typeof import('../services/ameli/workspace.service').patchWorkspaceFile;
let computeDraftDiff: typeof import('../services/ameli/workspace.service').computeDraftDiff;
let signDraftPreviewToken: typeof import('../services/ameli/workspace.service').signDraftPreviewToken;
let verifyDraftPreviewToken: typeof import('../services/ameli/workspace.service').verifyDraftPreviewToken;
let runSeoAudit: typeof import('../services/ameli/seo-audit.service').runSeoAudit;
let prepareDraftFromFailedArchive: typeof import('../services/ameli/zip-autofix.service').prepareDraftFromFailedArchive;
let mintCentrifugoToken: typeof import('../services/centrifugo.service').mintCentrifugoToken;
let config: typeof import('../config').config;

function assertSafeTempDir(dir: string) {
  if (!dir.startsWith(os.tmpdir()) || dir.includes('/var/www')) {
    throw new Error(`Unsafe dir in test: ${dir}`);
  }
}

describe('Ameli Studio services', () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-1234567890';
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://localhost:5432/test';
    process.env.CENTRIFUGO_TOKEN_HMAC_SECRET = process.env.CENTRIFUGO_TOKEN_HMAC_SECRET || 'test-centrifugo-secret';
    process.env.DRAFTS_DIR = tmpDrafts;
    process.env.FAILED_UPLOADS_DIR = tmpFailed;
    process.env.SITES_DIR = tmpSites;
    process.env.BACKUPS_DIR = tmpBackups;

    vi.resetModules();

    const ws = await import('../services/ameli/workspace.service');
    resolveWorkspacePath = ws.resolveWorkspacePath;
    writeWorkspaceFile = ws.writeWorkspaceFile;
    patchWorkspaceFile = ws.patchWorkspaceFile;
    computeDraftDiff = ws.computeDraftDiff;
    signDraftPreviewToken = ws.signDraftPreviewToken;
    verifyDraftPreviewToken = ws.verifyDraftPreviewToken;

    const seo = await import('../services/ameli/seo-audit.service');
    runSeoAudit = seo.runSeoAudit;

    const zipFix = await import('../services/ameli/zip-autofix.service');
    prepareDraftFromFailedArchive = zipFix.prepareDraftFromFailedArchive;

    const cent = await import('../services/centrifugo.service');
    mintCentrifugoToken = cent.mintCentrifugoToken;

    const cfg = await import('../config');
    config = cfg.config;

    assertSafeTempDir(config.sitesDir);
    assertSafeTempDir(config.ameli.draftsDir);
    assertSafeTempDir(config.ameli.failedUploadsDir);

    fs.mkdirSync(tmpDrafts, { recursive: true });
    fs.mkdirSync(tmpFailed, { recursive: true });
    fs.mkdirSync(tmpSites, { recursive: true });
    fs.mkdirSync(tmpBackups, { recursive: true });
  });

  afterEach(() => {
    for (const dir of [tmpDrafts, tmpFailed, tmpSites, tmpBackups]) {
      assertSafeTempDir(dir);
      if (fs.existsSync(dir)) {
        for (const name of fs.readdirSync(dir)) {
          fs.rmSync(path.join(dir, name), { recursive: true, force: true });
        }
      }
    }
  });

  afterAll(() => {
    assertSafeTempDir(tmpRoot);
    if (fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('blocks path traversal, symlinks, and forbidden extensions', () => {
    const draftDir = path.join(tmpDrafts, 'proj1');
    fs.mkdirSync(draftDir, { recursive: true });

    expect(() => resolveWorkspacePath(draftDir, '../etc/passwd')).toThrow();
    expect(() => resolveWorkspacePath(draftDir, '/etc/passwd')).toThrow();
    expect(() => resolveWorkspacePath(draftDir, '.env')).toThrow();
    expect(() => resolveWorkspacePath(draftDir, 'send.php')).toThrow();
    expect(() => resolveWorkspacePath(draftDir, 'app.py')).toThrow();

    const targetFile = path.join(tmpRoot, 'outside.txt');
    fs.writeFileSync(targetFile, 'secret');
    const linkPath = path.join(draftDir, 'link.html');
    fs.symlinkSync(targetFile, linkPath);
    expect(() => resolveWorkspacePath(draftDir, 'link.html')).toThrow();
  });

  it('writes, patches, and computes draft diff', () => {
    const projectId = 'projdiff1';
    const slug = 'slugdiff1';
    const draftDir = path.join(tmpDrafts, projectId);
    const liveDir = path.join(tmpSites, slug);
    fs.mkdirSync(draftDir, { recursive: true });
    fs.mkdirSync(liveDir, { recursive: true });

    fs.writeFileSync(path.join(liveDir, 'index.html'), '<html><body><h1>Old</h1></body></html>');
    writeWorkspaceFile(draftDir, 'index.html', '<html><body><h1>Old</h1></body></html>', 1024 * 1024);

    let diff = computeDraftDiff(projectId, slug);
    expect(diff.hasChanges).toBe(false);

    patchWorkspaceFile(draftDir, 'index.html', '<h1>Old</h1>', '<h1>New</h1>');
    writeWorkspaceFile(draftDir, 'robots.txt', 'User-agent: *\nAllow: /\n', 1024 * 1024);

    diff = computeDraftDiff(projectId, slug);
    expect(diff.hasChanges).toBe(true);
    expect(diff.modified).toContain('index.html');
    expect(diff.added).toContain('robots.txt');
  });

  it('audits SEO issues and scores accurately', () => {
    const projectId = 'projseo1';
    const draftDir = path.join(tmpDrafts, projectId);
    fs.mkdirSync(draftDir, { recursive: true });
    fs.writeFileSync(
      path.join(draftDir, 'index.html'),
      '<html><head></head><body><img src="a.jpg"><p>Hello</p></body></html>',
    );

    const audit = runSeoAudit(projectId, 'slugseo1', null);
    expect(audit.checkedPages).toBe(1);
    expect(audit.score).toBeLessThan(60);
    expect(audit.issues.some((i) => i.id.startsWith('missing-title'))).toBe(true);
    expect(audit.issues.some((i) => i.id.startsWith('missing-desc'))).toBe(true);
    expect(audit.issues.some((i) => i.id.startsWith('missing-h1'))).toBe(true);
    expect(audit.issues.some((i) => i.id === 'missing-robots')).toBe(true);
    expect(audit.issues.some((i) => i.id === 'missing-sitemap')).toBe(true);
  });

  it('prepares draft from failed ZIP: flattens nested folder, excludes .php, detects main.html', () => {
    const deploymentId = 'depfix1';
    const projectId = 'projfix1';
    const zipPath = path.join(tmpFailed, `${deploymentId}.zip`);

    const zip = new AdmZip() as any;
    zip.addFile('my-site/main.html', Buffer.from('<html><body><form action="send.php"><input name="phone"></form></body></html>'));
    zip.addFile('my-site/send.php', Buffer.from('<?php mail("a@b.ru", "lead", $_POST["phone"]); ?>'));
    zip.writeZip(zipPath);

    const prep = prepareDraftFromFailedArchive(projectId, deploymentId, 10 * 1024 * 1024);
    expect(prep.extractedFiles).toContain('main.html');
    expect(prep.extractedFiles).not.toContain('send.php');
    expect(prep.skippedForbidden.length).toBe(1);
    expect(prep.skippedForbidden[0].path).toBe('send.php');
    expect(prep.skippedForbidden[0].excerpt).toContain('mail(');
    expect(prep.htmlCandidates).toContain('main.html');
  });

  it('signs and verifies draft preview token and centrifugo token', () => {
    const token = signDraftPreviewToken('proj1', 'user1');
    expect(verifyDraftPreviewToken(token)).toEqual({ projectId: 'proj1', userId: 'user1' });
    expect(verifyDraftPreviewToken(token + 'x')).toBeNull();

    const wrongScope = jwt.sign({ scope: 'other', projectId: 'proj1', userId: 'user1' }, config.jwtSecret);
    expect(verifyDraftPreviewToken(wrongScope)).toBeNull();

    const cToken = mintCentrifugoToken('user1', ['ameli:sess1']);
    const decoded = jwt.verify(cToken, config.centrifugo.tokenSecret) as { sub: string; channels: string[] };
    expect(decoded.sub).toBe('user1');
    expect(decoded.channels).toEqual(['ameli:sess1']);
  });
});
