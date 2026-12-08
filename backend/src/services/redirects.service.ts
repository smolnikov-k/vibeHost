import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { config } from '../config';
import logger from './logger';

export const REDIRECTS_FILENAME = '_redirects';
export const MAX_REDIRECTS_FILE_BYTES = 64 * 1024;
export const MAX_REDIRECT_RULES = 500;

export interface RedirectRule {
  source: string;
  target: string;
  status: 301 | 302;
  line: number;
}

export interface RedirectParseError {
  line: number;
  message: string;
}

export interface ParseRedirectsResult {
  rules: RedirectRule[];
  errors: RedirectParseError[];
}

const FORBIDDEN_CHARS_RE = /[\s;{}\"'\\?#\x00-\x1f\x7f]/;
const SLUG_RE = /^[a-z0-9-]+$/i;

function isTestEnv(): boolean {
  return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
}

export function getRedirectsMapDir(): string {
  if (isTestEnv()) {
    return path.join(config.sitesDir, '..', 'nginx-redirects');
  }
  return '/etc/nginx/vibe-redirects';
}

export function parseRedirectsFile(content: string): ParseRedirectsResult {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (new TextEncoder().encode(normalized).length > MAX_REDIRECTS_FILE_BYTES) {
    return {
      rules: [],
      errors: [{ line: 1, message: `Файл _redirects превышает лимит ${MAX_REDIRECTS_FILE_BYTES} байт` }],
    };
  }

  const lines = normalized.split('\n');
  const rules: RedirectRule[] = [];
  const errors: RedirectParseError[] = [];
  const seenSources = new Set<string>();
  const edges = new Map<string, string>();

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith('#')) continue;

    const parts = rawLine.split(/\s+/);
    if (parts.length < 2 || parts.length > 3) {
      errors.push({ line: lineNum, message: 'Ожидается формат: <откуда> <куда> [301|302]' });
      continue;
    }

    const [source, target, statusRaw] = parts;
    let status: 301 | 302 = 301;
    if (statusRaw !== undefined) {
      if (statusRaw === '301') status = 301;
      else if (statusRaw === '302') status = 302;
      else {
        errors.push({ line: lineNum, message: `Неподдерживаемый статус "${statusRaw}" (допустимы 301 или 302)` });
        continue;
      }
    }

    if (!source.startsWith('/')) {
      errors.push({ line: lineNum, message: `Исходный путь "${source}" должен начинаться с /` });
      continue;
    }
    if (source.length > 200) {
      errors.push({ line: lineNum, message: 'Исходный путь слишком длинный (максимум 200 символов)' });
      continue;
    }
    if (FORBIDDEN_CHARS_RE.test(source)) {
      errors.push({ line: lineNum, message: `Исходный путь "${source}" содержит недопустимые символы` });
      continue;
    }
    if (source === '/_redirects') {
      errors.push({ line: lineNum, message: 'Нельзя переопределять /_redirects' });
      continue;
    }

    if (!target.startsWith('/')) {
      errors.push({ line: lineNum, message: `Целевой путь "${target}" должен начинаться с /` });
      continue;
    }
    if (target.length > 512) {
      errors.push({ line: lineNum, message: 'Целевой путь слишком длинный (максимум 512 символов)' });
      continue;
    }
    if (FORBIDDEN_CHARS_RE.test(target)) {
      errors.push({ line: lineNum, message: `Целевой путь "${target}" содержит недопустимые символы (? и # не допускаются в цели)` });
      continue;
    }

    if (source === target) {
      errors.push({ line: lineNum, message: `Циклический редирект на самого себя: ${source}` });
      continue;
    }

    if (seenSources.has(source)) {
      errors.push({ line: lineNum, message: `Дублирующийся исходный путь: ${source}` });
      continue;
    }

    if (edges.get(target) === source) {
      errors.push({ line: lineNum, message: `Взаимный цикл редиректов между ${source} и ${target}` });
      continue;
    }

    if (rules.length >= MAX_REDIRECT_RULES) {
      errors.push({ line: lineNum, message: `Превышен лимит правил (${MAX_REDIRECT_RULES})` });
      break;
    }

    seenSources.add(source);
    edges.set(source, target);
    rules.push({ source, target, status, line: lineNum });
  }

  return { rules, errors };
}

export function carryForwardRedirectsIfMissing(sourceDir: string, targetDir: string): boolean {
  const srcFile = path.join(sourceDir, REDIRECTS_FILENAME);
  const dstFile = path.join(targetDir, REDIRECTS_FILENAME);
  if (!fs.existsSync(srcFile) || fs.existsSync(dstFile)) {
    return false;
  }
  const st = fs.lstatSync(srcFile);
  if (!st.isFile() || st.isSymbolicLink()) {
    return false;
  }
  fs.copyFileSync(srcFile, dstFile);
  return true;
}

function reloadNginxOrRollback(backups: Array<{ filePath: string; prevContent: string | null }>): void {
  if (isTestEnv()) return;

  const testRes = spawnSync('nginx', ['-t'], { encoding: 'utf-8' });
  if (testRes.status !== 0) {
    for (const b of backups) {
      if (b.prevContent === null) {
        if (fs.existsSync(b.filePath)) fs.unlinkSync(b.filePath);
      } else {
        fs.writeFileSync(b.filePath, b.prevContent, 'utf-8');
      }
    }
    throw new Error(`nginx -t failed: ${testRes.stderr || testRes.stdout}`);
  }

  const reloadRes = spawnSync('systemctl', ['reload', 'nginx'], { encoding: 'utf-8' });
  if (reloadRes.status !== 0) {
    throw new Error(`nginx reload failed: ${reloadRes.stderr || reloadRes.stdout}`);
  }
}

export function syncProjectRedirects(slug: string, siteDir: string): { rulesCount: number } {
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Invalid slug for redirects: ${slug}`);
  }

  const mapDir = getRedirectsMapDir();
  fs.mkdirSync(mapDir, { recursive: true });

  const file301 = path.join(mapDir, `${slug}_301.map`);
  const file302 = path.join(mapDir, `${slug}_302.map`);
  const prev301 = fs.existsSync(file301) ? fs.readFileSync(file301, 'utf-8') : null;
  const prev302 = fs.existsSync(file302) ? fs.readFileSync(file302, 'utf-8') : null;

  const redirectsPath = path.join(siteDir, REDIRECTS_FILENAME);
  let rules: RedirectRule[] = [];

  if (fs.existsSync(redirectsPath) && fs.lstatSync(redirectsPath).isFile()) {
    const raw = fs.readFileSync(redirectsPath, 'utf-8');
    const parsed = parseRedirectsFile(raw);
    if (parsed.errors.length > 0) {
      logger.warn('Redirects file has validation errors; skipping invalid lines', {
        slug,
        errors: parsed.errors.slice(0, 10),
      });
    }
    rules = parsed.rules;
  }

  const lines301 = rules
    .filter((r) => r.status === 301)
    .map((r) => `"${slug}:${r.source}" "${r.target}";`);
  const lines302 = rules
    .filter((r) => r.status === 302)
    .map((r) => `"${slug}:${r.source}" "${r.target}";`);

  const next301 = lines301.length > 0 ? lines301.join('\n') + '\n' : null;
  const next302 = lines302.length > 0 ? lines302.join('\n') + '\n' : null;

  const changed301 = next301 !== prev301;
  const changed302 = next302 !== prev302;

  if (!changed301 && !changed302) {
    return { rulesCount: rules.length };
  }

  if (next301 === null) {
    if (fs.existsSync(file301)) fs.unlinkSync(file301);
  } else {
    const tmp = `${file301}.tmp`;
    fs.writeFileSync(tmp, next301, 'utf-8');
    fs.renameSync(tmp, file301);
  }

  if (next302 === null) {
    if (fs.existsSync(file302)) fs.unlinkSync(file302);
  } else {
    const tmp = `${file302}.tmp`;
    fs.writeFileSync(tmp, next302, 'utf-8');
    fs.renameSync(tmp, file302);
  }

  reloadNginxOrRollback([
    { filePath: file301, prevContent: prev301 },
    { filePath: file302, prevContent: prev302 },
  ]);

  return { rulesCount: rules.length };
}

export function removeProjectRedirects(slug: string): void {
  if (!SLUG_RE.test(slug)) return;
  const mapDir = getRedirectsMapDir();
  const file301 = path.join(mapDir, `${slug}_301.map`);
  const file302 = path.join(mapDir, `${slug}_302.map`);
  const prev301 = fs.existsSync(file301) ? fs.readFileSync(file301, 'utf-8') : null;
  const prev302 = fs.existsSync(file302) ? fs.readFileSync(file302, 'utf-8') : null;

  let removed = false;
  if (fs.existsSync(file301)) {
    fs.unlinkSync(file301);
    removed = true;
  }
  if (fs.existsSync(file302)) {
    fs.unlinkSync(file302);
    removed = true;
  }

  if (removed) {
    reloadNginxOrRollback([
      { filePath: file301, prevContent: prev301 },
      { filePath: file302, prevContent: prev302 },
    ]);
  }
}
