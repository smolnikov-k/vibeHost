import { Router, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { isSmtpConfigured, verifySmtpConnection } from '../services/email.service';

const router = Router();

router.get('/health', async (_req: Request, res: Response) => {
  const checks: Record<string, string> = {};
  let liveSites = { total: 0, onDisk: 0, missing: 0 };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = 'ok';
  } catch {
    checks.database = 'error';
  }

  try {
    const stat = fs.statSync(config.sitesDir);
    checks.storage = stat.isDirectory() ? 'ok' : 'error';
  } catch {
    checks.storage = 'error';
  }

  try {
    const liveProjects = await prisma.project.findMany({
      where: { status: 'LIVE' },
      select: { slug: true },
    });
    let missing = 0;
    for (const p of liveProjects) {
      if (!fs.existsSync(path.join(config.sitesDir, p.slug, 'index.html'))) {
        missing++;
      }
    }
    liveSites = {
      total: liveProjects.length,
      onDisk: liveProjects.length - missing,
      missing,
    };
    checks.sites_integrity = missing === 0 ? 'ok' : 'error';
  } catch {
    checks.sites_integrity = 'error';
  }

  checks.smtp = !isSmtpConfigured() ? 'not_configured' : (await verifySmtpConnection() ? 'ok' : 'error');

  const status = Object.values(checks).every(value => value === 'ok' || value === 'not_configured')
    ? 'ok'
    : 'degraded';

  res.status(status === 'ok' ? 200 : 503).json({
    status,
    service: 'vibe-hosting',
    checks,
    liveSites,
    timestamp: new Date().toISOString(),
  });
});

export default router;
