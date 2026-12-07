import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { webhookRouter as billingWebhookRouter } from '../routes/billing';
import { errorHandler } from './error-handler';
import { registerProtectedRoutes } from './protected-routes';
import { registerPublicRoutes } from './public-routes';
import { requestIdMiddleware } from './request-id';
import { configureSecurity } from './security';
import internalPreviewRoutes from '../routes/internal-preview';
import ameliPreviewRoutes from '../routes/ameli-preview';
import webhookBlogRoutes from '../routes/webhook-blog';
import { apiLimiter } from '../middleware/rateLimit';
import { maintenanceMiddleware } from '../middleware/maintenance';

type AppInstance = ReturnType<typeof express>;

export function createApp(): AppInstance {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(maintenanceMiddleware);

  // Preview route BEFORE Helmet — editor iframe needs no CSP
  // Only preview traffic belongs to this limiter; site-auth runs for every static asset.
  app.use('/api/internal/preview', apiLimiter);
  app.use('/api/internal/ameli-preview', apiLimiter);
  app.use('/api/internal', ameliPreviewRoutes);
  app.use('/api', internalPreviewRoutes);

  configureSecurity(app);

  app.use('/api/billing/webhook', express.json({ limit: '100kb' }));
  app.use('/api/billing/webhook', billingWebhookRouter);

  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  registerPublicRoutes(app);

  // Blog webhook — no auth, uses X-Webhook-Secret
  app.use('/api/webhook', webhookBlogRoutes);

  registerProtectedRoutes(app);

  // Catch-all for unmatched /api/* routes — return 404 instead of falling through
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint not found' });
  });

  app.use(errorHandler);

  return app;
}
