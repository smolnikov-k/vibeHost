import { Router, Request, Response, NextFunction } from 'express';
import { trackPageView, getProjectAnalytics } from '../services/analytics.service';
import { AuthRequest } from '../middleware/auth';
import { apiLimiter } from '../middleware/rateLimit';
import { prisma } from '../lib/prisma';
import logger from '../services/logger';

// CORS for public analytics beacon: only *.hostingvibe.ru and verified custom domains.
// Exact origin + Access-Control-Allow-Credentials: true is required because sendBeacon uses credentials mode "include".
async function trackCors(req: Request, res: Response, next: NextFunction): Promise<void> {
  const origin = req.headers.origin;
  if (origin) {
    let allowed = false;
    try {
      const url = new URL(origin);
      if (url.hostname === 'hostingvibe.ru' || url.hostname.endsWith('.hostingvibe.ru')) {
        allowed = true;
      } else {
        const domain = await prisma.domain.findFirst({
          where: { hostname: url.hostname, verified: true },
          select: { id: true },
        });
        if (domain) allowed = true;
      }
    } catch { /* invalid origin URL */ }

    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Vary', 'Origin');
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

// Public: pixel tracking (no auth required)
const publicTrackRouter = Router();

publicTrackRouter.use(trackCors);

publicTrackRouter.post('/', apiLimiter, async (req: Request, res: Response) => {
  try {
    const { slug, path } = req.body || {};
    if (!slug || typeof slug !== 'string') {
      res.status(400).json({ error: 'slug is required' });
      return;
    }

    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim()
      || req.socket.remoteAddress || '0.0.0.0';

    const tracked = await trackPageView({
      slug,
      path: typeof path === 'string' ? path : '/',
      ip,
      userAgent: req.headers['user-agent'],
      referrer: typeof req.body.referrer === 'string' ? req.body.referrer : undefined,
    });

    res.json({ ok: tracked });
  } catch (err) {
    logger.error('Track endpoint error', { error: (err as Error).message });
    res.json({ ok: false });
  }
});

// Protected: project analytics (requires auth, mounted after authMiddleware)
const analyticsRouter = Router();

analyticsRouter.get('/:id/analytics', async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const project = await prisma.project.findFirst({
      where: { id: req.params.id, userId },
      select: { id: true },
    });
    if (!project) {
      res.status(404).json({ error: 'Проект не найден' });
      return;
    }

    const days = Math.min(Math.max(parseInt(req.query.days as string) || 30, 1), 90);
    const analytics = await getProjectAnalytics(project.id, days);
    res.json(analytics);
  } catch (err) {
    logger.error('Analytics fetch error', { error: (err as Error).message });
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default analyticsRouter;
export { publicTrackRouter };
