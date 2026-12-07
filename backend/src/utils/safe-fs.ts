import fs from 'fs';
import path from 'path';

const SAFE_CHILD_RE = /^[a-z0-9][a-z0-9._-]{0,120}$/i;
const PROTECTED_ROOTS = new Set([
  '/var/www/vibe-hosting',
  '/var/www/vibe-hosting/sites',
  '/var/www/vibe-hosting/backups',
]);

/**
 * Resolves a single child directory inside `rootDir` and rejects empty names,
 * traversal, nested paths, or any path equal to a protected storage root.
 */
export function resolveSafeChildDir(rootDir: string, childName: string): string {
  if (typeof childName !== 'string' || !SAFE_CHILD_RE.test(childName) || childName === '.' || childName === '..') {
    throw new Error(`Unsafe directory name rejected: ${String(childName)}`);
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedChild = path.resolve(resolvedRoot, childName);
  if (
    path.dirname(resolvedChild) !== resolvedRoot ||
    resolvedChild === resolvedRoot ||
    PROTECTED_ROOTS.has(resolvedChild)
  ) {
    throw new Error(`Refusing unsafe path outside root: ${resolvedChild}`);
  }
  return resolvedChild;
}

export function safeRemoveChildDir(rootDir: string, childName: string): void {
  const target = resolveSafeChildDir(rootDir, childName);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}
