import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { config } from '../../config';
import { getPlanLimits } from '../../utils/limits';
import { setNginxPermissions } from '../../utils/shell';
import { carryForwardRedirectsIfMissing, syncProjectRedirects } from '../redirects.service';
import { resolveSafeChildDir } from '../../utils/safe-fs';
import { acquireProjectOperationLock } from '../project-operation-lock';
import {
  cleanupOldBackups,
  injectVibeAnalyticsScript,
  injectVibeFormsScript,
  injectVibePatchesScript,
  injectYandexMetrika,
} from '../deploy.service';
import logger from '../logger';

export const ALLOWED_TEXT_EXTENSIONS = new Set([
  '.html', '.htm', '.css', '.js', '.mjs', '.json',
  '.svg', '.xml', '.txt', '.md', '.webmanifest', '.csv',
]);

export const ALLOWED_TEXT_FILENAMES = new Set(['_redirects']);

const MAX_READ_BYTES = 40 * 1024;
const MAX_LIST_ENTRIES = 500;

export function getDraftDir(projectId: string): string {
  const safeId = projectId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId || safeId !== projectId) {
    throw new Error('Некорректный идентификатор проекта');
  }
  return path.resolve(config.ameli.draftsDir, safeId);
}

export function resolveWorkspacePath(draftDir: string, relPath: string, opts?: { allowNonText?: boolean }): string {
  if (!relPath || typeof relPath !== 'string') {
    throw new Error('Путь к файлу не указан');
  }
  if (relPath.includes('\0') || relPath.startsWith('/') || relPath.startsWith('\\')) {
    throw new Error('Недопустимый путь к файлу');
  }
  const normalized = relPath.replace(/\\/g, '/').replace(/^\.\//, '');
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error('Недопустимый путь к файлу');
    }
    if (seg === '.git' || seg === '.env' || seg === 'node_modules') {
      throw new Error(`Доступ к ${seg} запрещён`);
    }
  }

  const base = path.resolve(draftDir);
  const resolved = path.resolve(base, normalized);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('Выход за пределы рабочего каталога запрещён');
  }

  const ext = path.extname(resolved).toLowerCase();
  if (config.forbiddenExtensions.includes(ext)) {
    throw new Error(`Запрещённый тип файла: ${ext}`);
  }
  const baseName = path.basename(resolved);
  if (!opts?.allowNonText && !ALLOWED_TEXT_EXTENSIONS.has(ext) && !ALLOWED_TEXT_FILENAMES.has(baseName)) {
    throw new Error(`Расширение ${ext || 'без расширения'} не поддерживается для текстового редактирования`);
  }

  // Ensure no symlink exists anywhere on the path
  let cursor = base;
  for (const seg of segments) {
    cursor = path.join(cursor, seg);
    if (fs.existsSync(cursor)) {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error('Символические ссылки запрещены');
      }
    }
  }

  return resolved;
}

function copyDirNoSymlinks(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    const stat = fs.lstatSync(srcPath);
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      copyDirNoSymlinks(srcPath, destPath);
    } else if (stat.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (config.forbiddenExtensions.includes(ext)) continue;
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function ensureDraft(projectId: string, slug: string): string {
  const draftDir = getDraftDir(projectId);
  if (fs.existsSync(draftDir)) {
    return draftDir;
  }
  fs.mkdirSync(draftDir, { recursive: true });
  const liveDir = path.join(config.sitesDir, slug);
  if (fs.existsSync(liveDir)) {
    copyDirNoSymlinks(liveDir, draftDir);
  }
  return draftDir;
}

export function resetDraft(projectId: string, slug: string): string {
  const draftDir = getDraftDir(projectId);
  if (fs.existsSync(draftDir)) {
    fs.rmSync(draftDir, { recursive: true, force: true });
  }
  return ensureDraft(projectId, slug);
}

export function getDirStats(dir: string): { sizeBytes: number; fileCount: number } {
  let sizeBytes = 0;
  let fileCount = 0;
  if (!fs.existsSync(dir)) return { sizeBytes, fileCount };
  const walk = (curr: string) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) {
        sizeBytes += st.size;
        fileCount += 1;
      }
    }
  };
  walk(dir);
  return { sizeBytes, fileCount };
}

export interface WorkspaceFileEntry {
  path: string;
  sizeBytes: number;
}

export function listWorkspaceFiles(draftDir: string, subDir?: string): WorkspaceFileEntry[] {
  const startDir = subDir ? resolveWorkspacePath(draftDir, subDir, { allowNonText: true }) : path.resolve(draftDir);
  if (!fs.existsSync(startDir)) return [];
  const entries: WorkspaceFileEntry[] = [];
  const walk = (curr: string) => {
    if (entries.length >= MAX_LIST_ENTRIES) return;
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      if (entries.length >= MAX_LIST_ENTRIES) return;
      const full = path.join(curr, entry.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile()) {
        entries.push({
          path: path.relative(draftDir, full).replace(/\\/g, '/'),
          sizeBytes: st.size,
        });
      }
    }
  };
  walk(startDir);
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

export function readWorkspaceFile(
  draftDir: string,
  relPath: string,
  startLine = 1,
  endLine?: number,
): { path: string; totalLines: number; content: string; truncated: boolean } {
  const full = resolveWorkspacePath(draftDir, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`Файл ${relPath} не найден`);
  }
  const raw = fs.readFileSync(full, 'utf-8');
  const lines = raw.split(/\r?\n/);
  const s = Math.max(1, startLine);
  const e = endLine ? Math.min(lines.length, endLine) : lines.length;
  const slice = lines.slice(s - 1, e).map((line: string, idx: number) => `${s + idx}: ${line}`);
  let content = slice.join('\n');
  let truncated = false;
  if (new TextEncoder().encode(content).length > MAX_READ_BYTES) {
    content = content.slice(0, MAX_READ_BYTES) + '\n... [обрезано до 40 КБ]';
    truncated = true;
  }
  return { path: relPath, totalLines: lines.length, content, truncated };
}

export function writeWorkspaceFile(
  draftDir: string,
  relPath: string,
  content: string,
  maxSiteSize: number,
): { path: string; sizeBytes: number } {
  const full = resolveWorkspacePath(draftDir, relPath);
  const newBytes = new TextEncoder().encode(content).length;
  const currentStats = getDirStats(draftDir);
  const oldBytes = fs.existsSync(full) ? fs.statSync(full).size : 0;
  if (currentStats.sizeBytes - oldBytes + newBytes > maxSiteSize) {
    throw new Error('Превышен лимит размера сайта для вашего тарифа');
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf-8');
  return { path: relPath, sizeBytes: newBytes };
}

export function patchWorkspaceFile(
  draftDir: string,
  relPath: string,
  target: string,
  replacement: string,
): { path: string; replacements: number } {
  const full = resolveWorkspacePath(draftDir, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`Файл ${relPath} не найден`);
  }
  if (!target) {
    throw new Error('Параметр target не может быть пустым');
  }
  const original = fs.readFileSync(full, 'utf-8');
  if (!original.includes(target)) {
    throw new Error(`Фрагмент target не найден в ${relPath}. Сначала прочитайте файл через read_file.`);
  }
  const updated = original.split(target).join(replacement);
  fs.writeFileSync(full, updated, 'utf-8');
  return { path: relPath, replacements: original.split(target).length - 1 };
}

export function deleteWorkspaceFile(draftDir: string, relPath: string): { path: string; deleted: boolean } {
  const full = resolveWorkspacePath(draftDir, relPath, { allowNonText: true });
  if (!fs.existsSync(full)) {
    return { path: relPath, deleted: false };
  }
  fs.unlinkSync(full);
  return { path: relPath, deleted: true };
}

export function stripInjectedScripts(html: string): string {
  return html
    .replace(/<script[^>]*vibe-forms\.js[^>]*><\/script>\s*/gi, '')
    .replace(/<script[^>]*vibe-patches\.js[^>]*><\/script>\s*/gi, '')
    .replace(/<script[^>]*vibe-analytics\.js[^>]*><\/script>\s*/gi, '')
    .replace(/<!-- Yandex\.Metrika counter -->[\s\S]*?<!-- \/Yandex\.Metrika counter -->\s*/gi, '');
}

function hashFileNormalized(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    const clean = stripInjectedScripts(fs.readFileSync(filePath, 'utf-8')).trim();
    return crypto.createHash('sha256').update(clean).digest('hex');
  }
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function collectHashMap(dir: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!fs.existsSync(dir)) return map;
  const walk = (curr: string) => {
    for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
      const full = path.join(curr, entry.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) {
        const rel = path.relative(dir, full).replace(/\\/g, '/');
        map.set(rel, hashFileNormalized(full));
      }
    }
  };
  walk(dir);
  return map;
}

export interface DraftDiffResult {
  hasChanges: boolean;
  added: string[];
  modified: string[];
  deleted: string[];
  fileCount: number;
  sizeBytes: number;
}

export function computeDraftDiff(projectId: string, slug: string): DraftDiffResult {
  const draftDir = getDraftDir(projectId);
  const liveDir = path.join(config.sitesDir, slug);
  const draftMap = collectHashMap(draftDir);
  const liveMap = collectHashMap(liveDir);

  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];

  for (const [file, hash] of draftMap.entries()) {
    if (!liveMap.has(file)) added.push(file);
    else if (liveMap.get(file) !== hash) modified.push(file);
  }
  for (const file of liveMap.keys()) {
    if (!draftMap.has(file)) deleted.push(file);
  }

  const stats = getDirStats(draftDir);
  return {
    hasChanges: added.length > 0 || modified.length > 0 || deleted.length > 0,
    added: added.sort(),
    modified: modified.sort(),
    deleted: deleted.sort(),
    fileCount: stats.fileCount,
    sizeBytes: stats.sizeBytes,
  };
}

export async function publishDraft(projectId: string, userId: string): Promise<{
  deploymentId: string;
  version: number;
  url: string;
}> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId },
    include: {
      user: true,
      domains: { where: { verified: true, sslStatus: 'ACTIVE' }, select: { hostname: true }, take: 1 },
    },
  });
  if (!project) throw new Error('Проект не найден');

  const draftDir = getDraftDir(projectId);
  if (!fs.existsSync(path.join(draftDir, 'index.html'))) {
    throw new Error('В черновике отсутствует index.html');
  }

  const limits = getPlanLimits(project.user.plan, project.user.isAdmin);
  const { sizeBytes, fileCount } = getDirStats(draftDir);
  if (sizeBytes > limits.maxSiteSize) {
    throw new Error('Размер черновика превышает лимит тарифа');
  }
  if (fileCount > config.maxFileCount) {
    throw new Error('Слишком много файлов в проекте');
  }

  const lock = await acquireProjectOperationLock(projectId);
  if (!lock.acquired) {
    throw new Error('Операция с проектом уже выполняется. Подождите несколько секунд.');
  }

  const stagingDir = path.join('/tmp', `vibe-ameli-pub-${projectId}-${Date.now()}`);
  try {
    copyDirNoSymlinks(draftDir, stagingDir);

    const siteDir = resolveSafeChildDir(config.sitesDir, project.slug);
    carryForwardRedirectsIfMissing(siteDir, stagingDir);
    if (fs.existsSync(siteDir)) {
      const backupDir = path.join(config.backupsDir, project.slug, `v${project.currentVersion}`);
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(path.dirname(backupDir), { recursive: true });
        fs.renameSync(siteDir, backupDir);
      } else {
        fs.rmSync(siteDir, { recursive: true, force: true });
      }
    }

    fs.renameSync(stagingDir, siteDir);

    try { injectVibeFormsScript(siteDir, project.slug, project.metrikaId); } catch {}
    try { injectVibePatchesScript(siteDir, project.slug); } catch {}
    try { injectVibeAnalyticsScript(siteDir, project.slug); } catch {}
    if (project.metrikaId) {
      try { injectYandexMetrika(siteDir, project.metrikaId); } catch {}
    }
    try { setNginxPermissions(siteDir); } catch {}
    try { syncProjectRedirects(project.slug, siteDir); } catch (err) { logger.warn('syncProjectRedirects failed', { slug: project.slug, error: err instanceof Error ? err.message : String(err) }); }

    const newVersion = project.currentVersion + 1;
    const deployment = await prisma.$transaction(async (tx) => {
      await tx.deployment.updateMany({
        where: { projectId: project.id, status: 'LIVE' },
        data: { status: 'SUPERSEDED' },
      });

      const dep = await tx.deployment.create({
        data: {
          projectId: project.id,
          version: newVersion,
          status: 'LIVE',
          sizeBytes,
          fileCount,
        },
      });

      await tx.project.update({
        where: { id: project.id },
        data: {
          status: 'LIVE',
          sizeBytes,
          fileCount,
          currentVersion: { increment: 1 },
          publishedAt: new Date(),
        },
      });

      const agg = await tx.project.aggregate({
        where: { userId },
        _sum: { sizeBytes: true },
      });
      await tx.user.update({
        where: { id: userId },
        data: { storageUsed: Number(agg._sum.sizeBytes || 0) },
      });

      await tx.ameliSession.updateMany({
        where: { projectId: project.id },
        data: { hasDraftChanges: false },
      });

      return dep;
    });

    const currentBackupDir = path.join(config.backupsDir, project.slug, `v${newVersion}`);
    if (!fs.existsSync(currentBackupDir)) {
      try {
        fs.cpSync(siteDir, currentBackupDir, { recursive: true, dereference: false });
      } catch { /* non-critical */ }
    }
    cleanupOldBackups(project.slug, newVersion, limits.maxVersions);

    const customDomain = project.domains[0]?.hostname;
    const url = customDomain ? `https://${customDomain}` : `https://${project.slug}.hostingvibe.ru`;

    logger.info('Ameli draft published', { projectId, slug: project.slug, version: newVersion });
    return { deploymentId: deployment.id, version: newVersion, url };
  } finally {
    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }
    await lock.release();
  }
}

export function signDraftPreviewToken(projectId: string, userId: string): string {
  return jwt.sign(
    { scope: 'ameli_draft_preview', projectId, userId },
    config.jwtSecret,
    { algorithm: 'HS256', expiresIn: '30m' },
  );
}

export function verifyDraftPreviewToken(token: string): { projectId: string; userId: string } | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as {
      scope?: string;
      projectId?: string;
      userId?: string;
    };
    if (payload.scope !== 'ameli_draft_preview' || !payload.projectId || !payload.userId) {
      return null;
    }
    return { projectId: payload.projectId, userId: payload.userId };
  } catch {
    return null;
  }
}
