import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { spawnSync } from 'child_process';
import { config } from '../../config';
import { getDraftDir } from './workspace.service';

export interface AutoFixPreparation {
  diagnosisSummary: string;
  extractedFiles: string[];
  skippedForbidden: Array<{ path: string; reason: string; excerpt?: string }>;
  htmlCandidates: string[];
  hasPackageJson: boolean;
  buildLogExcerpt?: string;
}

function findFailedArchive(deploymentId: string): string | null {
  const dir = config.ameli.failedUploadsDir;
  if (!fs.existsSync(dir)) return null;
  const match = fs.readdirSync(dir).find((f) => f.startsWith(deploymentId));
  return match ? path.join(dir, match) : null;
}

function removeSymlinks(dir: string): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (fs.lstatSync(full).isSymbolicLink()) {
      fs.unlinkSync(full);
    } else if (entry.isDirectory()) {
      removeSymlinks(full);
    }
  }
}

function findSingleRootPrefix(dir: string): string {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !config.ignoredFiles.includes(e.name) && e.name !== '__MACOSX');
  if (entries.length === 1 && entries[0].isDirectory()) {
    const sub = path.join(dir, entries[0].name);
    const subEntries = fs.readdirSync(sub);
    if (subEntries.length > 0) {
      return entries[0].name;
    }
  }
  return '';
}

export function prepareDraftFromFailedArchive(
  projectId: string,
  deploymentId: string,
  maxSiteSize: number,
  buildLog?: string | null,
): AutoFixPreparation {
  const archivePath = findFailedArchive(deploymentId);
  if (!archivePath) {
    throw new Error('Исходный архив этого деплоя не найден или уже удалён (хранится 24 часа). Загрузите архив повторно.');
  }

  const tempDir = path.join('/tmp', `vibe-autofix-${deploymentId}-${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const isTarGz = archivePath.endsWith('.tar.gz') || archivePath.endsWith('.tgz');
    if (isTarGz) {
      const tarRes = spawnSync('tar', ['xzf', archivePath, '-C', tempDir, '--no-same-permissions'], { timeout: 60_000, stdio: 'pipe' });
      if (tarRes.status !== 0) {
        throw new Error('Не удалось распаковать tar.gz архив');
      }
    } else {
      const zip = new AdmZip(archivePath);
      const entries = zip.getEntries();
      if (entries.length > config.maxFileCount) {
        throw new Error(`Слишком много файлов в архиве (${entries.length} > ${config.maxFileCount})`);
      }
      let totalSize = 0;
      for (const e of entries) {
        if (e.isDirectory) continue;
        if (e.entryName.includes('..') || path.isAbsolute(e.entryName)) continue;
        totalSize += e.header.size;
        if (totalSize > maxSiteSize) {
          throw new Error('Размер распакованного архива превышает лимит вашего тарифа');
        }
      }
      zip.extractAllTo(tempDir, true);
    }

    removeSymlinks(tempDir);

    // Flatten nested single root folder (e.g. my-site/ or dist/) if present
    let sourceRoot = tempDir;
    const prefix1 = findSingleRootPrefix(sourceRoot);
    if (prefix1) {
      sourceRoot = path.join(sourceRoot, prefix1);
      const prefix2 = findSingleRootPrefix(sourceRoot);
      if (prefix2 && !fs.existsSync(path.join(sourceRoot, 'index.html'))) {
        sourceRoot = path.join(sourceRoot, prefix2);
      }
    }

    // Check if dist/ build/ or out/ has index.html while root does not
    let usedDistSubdir = '';
    if (!fs.existsSync(path.join(sourceRoot, 'index.html'))) {
      for (const outName of ['dist', 'build', 'out']) {
        const cand = path.join(sourceRoot, outName);
        if (fs.existsSync(path.join(cand, 'index.html'))) {
          sourceRoot = cand;
          usedDistSubdir = outName;
          break;
        }
      }
    }

    const draftDir = getDraftDir(projectId);
    if (fs.existsSync(draftDir)) {
      fs.rmSync(draftDir, { recursive: true, force: true });
    }
    fs.mkdirSync(draftDir, { recursive: true });

    const extractedFiles: string[] = [];
    const skippedForbidden: Array<{ path: string; reason: string; excerpt?: string }> = [];
    const htmlCandidates: string[] = [];
    let hasPackageJson = false;
    let totalBytes = 0;

    const walkAndCopy = (curr: string) => {
      for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
        if (config.ignoredFiles.includes(entry.name) || entry.name === '__MACOSX' || entry.name === 'node_modules') {
          continue;
        }
        const full = path.join(curr, entry.name);
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink()) continue;

        if (st.isDirectory()) {
          walkAndCopy(full);
        } else if (st.isFile()) {
          const rel = path.relative(sourceRoot, full).replace(/\\/g, '/');
          const ext = path.extname(entry.name).toLowerCase();

          if (config.forbiddenExtensions.includes(ext)) {
            let excerpt: string | undefined;
            if ((ext === '.php' || ext === '.py') && st.size <= 32 * 1024) {
              try {
                excerpt = fs.readFileSync(full, 'utf-8').slice(0, 2000);
              } catch { /* ignore */ }
            }
            skippedForbidden.push({
              path: rel,
              reason: `Запрещённый серверный файл (${ext})`,
              excerpt,
            });
            continue;
          }

          if (totalBytes + st.size > maxSiteSize) {
            continue;
          }
          totalBytes += st.size;

          const dest = path.join(draftDir, rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(full, dest);
          extractedFiles.push(rel);

          if (rel === 'package.json') hasPackageJson = true;
          if (/\.html?$/i.test(entry.name)) htmlCandidates.push(rel);
        }
      }
    };

    walkAndCopy(sourceRoot);

    const notes: string[] = [];
    if (prefix1) notes.push(`Поднята вложенная папка "${prefix1}/" в корень проекта.`);
    if (usedDistSubdir) notes.push(`Использована папка сборки "${usedDistSubdir}/".`);
    if (skippedForbidden.length > 0) {
      notes.push(`Исключены запрещённые серверные файлы: ${skippedForbidden.map((s) => s.path).join(', ')}.`);
    }
    if (!extractedFiles.includes('index.html')) {
      notes.push(`В корне отсутствует index.html. Найдены HTML-файлы: ${htmlCandidates.join(', ') || 'нет'}.`);
    }

    return {
      diagnosisSummary: notes.join(' ') || 'Архив распакован в черновик для проверки.',
      extractedFiles: extractedFiles.sort(),
      skippedForbidden,
      htmlCandidates: htmlCandidates.sort(),
      hasPackageJson,
      buildLogExcerpt: buildLog ? buildLog.slice(-3000) : undefined,
    };
  } finally {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}
