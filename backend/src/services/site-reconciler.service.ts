import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { setNginxPermissions } from '../utils/shell';
import { syncProjectRedirects } from './redirects.service';
import logger from './logger';

export interface ReconcileResult {
  totalLive: number;
  onDisk: number;
  healed: number;
  missing: number;
}

export function findLatestBackupVersion(slug: string, preferredVersion?: number): number | null {
  const slugBackupDir = path.join(config.backupsDir, slug);
  if (!fs.existsSync(slugBackupDir)) return null;

  if (preferredVersion && preferredVersion >= 1) {
    const prefDir = path.join(slugBackupDir, `v${preferredVersion}`);
    if (fs.existsSync(path.join(prefDir, 'index.html'))) {
      return preferredVersion;
    }
  }

  let best: number | null = null;
  try {
    for (const entry of fs.readdirSync(slugBackupDir)) {
      const m = entry.match(/^v(\d+)$/);
      if (!m) continue;
      const ver = parseInt(m[1], 10);
      const idx = path.join(slugBackupDir, entry, 'index.html');
      if (fs.existsSync(idx) && (best === null || ver > best)) {
        best = ver;
      }
    }
  } catch {
    return null;
  }
  return best;
}

export function restoreSiteFromBackup(slug: string, version: number): boolean {
  const backupDir = path.join(config.backupsDir, slug, `v${version}`);
  if (!fs.existsSync(path.join(backupDir, 'index.html'))) {
    return false;
  }

  const siteDir = path.join(config.sitesDir, slug);
  const tmpDir = path.join(config.sitesDir, `.restore-${slug}-${Date.now()}`);
  fs.mkdirSync(config.sitesDir, { recursive: true });
  fs.cpSync(backupDir, tmpDir, { recursive: true, dereference: false });

  if (fs.existsSync(siteDir)) {
    fs.rmSync(siteDir, { recursive: true, force: true });
  }
  fs.renameSync(tmpDir, siteDir);
  try {
    setNginxPermissions(siteDir);
  } catch {
    /* non-critical */
  }
  try {
    syncProjectRedirects(slug, siteDir);
  } catch {
    /* non-critical */
  }
  return true;
}

export async function reconcileLiveSites(): Promise<ReconcileResult> {
  const liveProjects = await prisma.project.findMany({
    where: { status: 'LIVE' },
    select: { id: true, slug: true, currentVersion: true },
  });

  let onDisk = 0;
  let healed = 0;
  let missing = 0;

  for (const proj of liveProjects) {
    const indexPath = path.join(config.sitesDir, proj.slug, 'index.html');
    if (fs.existsSync(indexPath)) {
      onDisk++;
      continue;
    }

    const ver = findLatestBackupVersion(proj.slug, proj.currentVersion);
    if (ver !== null && restoreSiteFromBackup(proj.slug, ver)) {
      healed++;
      onDisk++;
      logger.warn(`Self-healed missing LIVE site ${proj.slug} from backup v${ver}`, {
        projectId: proj.id,
        slug: proj.slug,
        version: ver,
      });
    } else {
      missing++;
      logger.error(`LIVE site missing on disk with no recoverable backup: ${proj.slug}`, {
        projectId: proj.id,
        slug: proj.slug,
      });
    }
  }

  return {
    totalLive: liveProjects.length,
    onDisk,
    healed,
    missing,
  };
}
