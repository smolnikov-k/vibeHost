import { Router, Response } from 'express';
import { prisma } from '../lib/prisma';
import { config } from '../config';
import { AuthRequest } from '../middleware/auth';
import { ameliChatLimiter } from '../middleware/rateLimit';
function sendError(res: Response, status: number, error: string, requestId: string) {
  res.status(status).json({ error, requestId });
}
import { getPlanLimits } from '../utils/limits';
import { mintCentrifugoToken } from '../services/centrifugo.service';
import {
  computeDraftDiff,
  ensureDraft,
  listWorkspaceFiles,
  publishDraft,
  resetDraft,
  signDraftPreviewToken,
} from '../services/ameli/workspace.service';
import { runSeoAudit } from '../services/ameli/seo-audit.service';
import { prepareDraftFromFailedArchive } from '../services/ameli/zip-autofix.service';
import {
  AmeliMode,
  getOrCreateSession,
  startAmeliRun,
} from '../services/ameli/agent.service';
import logger from '../services/logger';

export const ameliRootRouter = Router();
const router = Router();

// GET /api/ameli/realtime-token?sessionId=...
ameliRootRouter.get('/realtime-token', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const sessionId = String(req.query.sessionId || '').trim();
    if (!sessionId) {
      sendError(res, 400, 'Параметр sessionId обязателен', requestId);
      return;
    }
    const session = await prisma.ameliSession.findFirst({
      where: { id: sessionId, userId: req.userId },
      select: { id: true },
    });
    if (!session) {
      sendError(res, 404, 'Сессия Ameli не найдена', requestId);
      return;
    }
    const channel = `ameli:${session.id}`;
    const token = mintCentrifugoToken(req.userId!, [channel]);
    res.json({
      wsUrl: config.centrifugo.wsUrl,
      token,
      channel,
    });
  } catch (err) {
    logger.error('Centrifugo token error', { requestId, error: err });
    sendError(res, 500, 'Не удалось выдать токен реалтайм-подключения', requestId);
  }
});

// GET /api/projects/:id/ameli/state
router.get('/:id/ameli/state', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      include: { user: { select: { aiCredits: true, plan: true, isAdmin: true } } },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }

    const draftDir = ensureDraft(project.id, project.slug);
    const session = await getOrCreateSession(project.id, req.userId!);
    const messages = await prisma.ameliMessage.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: 'asc' },
      take: 60,
    });
    const diff = computeDraftDiff(project.id, project.slug);
    const files = listWorkspaceFiles(draftDir);
    const previewToken = signDraftPreviewToken(project.id, req.userId!);

    res.json({
      session: {
        id: session.id,
        status: session.status,
        model: session.model,
        hasDraftChanges: diff.hasChanges,
        lastError: session.lastError,
      },
      messages,
      diff,
      files,
      previewUrl: `/api/internal/ameli-preview/${encodeURIComponent(previewToken)}/`,
      aiCredits: project.user.aiCredits,
      isAdmin: project.user.isAdmin,
      pricing: {
        flash: config.ameli.flashCreditCost,
        pro: config.ameli.proCreditCost,
      },
    });
  } catch (err) {
    logger.error('Ameli state error', { requestId, error: err });
    sendError(res, 500, 'Ошибка загрузки состояния Ameli', requestId);
  }
});

// POST /api/projects/:id/ameli/chat
router.post('/:id/ameli/chat', ameliChatLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const { message, mode, selectedElement } = req.body as {
      message?: string;
      mode?: AmeliMode;
      selectedElement?: { selector?: string; tag?: string; text?: string; outerHtmlSnippet?: string };
    };

    const cleanMsg = (message || '').trim();
    if (!cleanMsg || cleanMsg.length > 4000) {
      sendError(res, 400, 'Введите сообщение (до 4000 символов)', requestId);
      return;
    }

    let fullPrompt = cleanMsg;
    if (selectedElement?.selector) {
      fullPrompt = [
        cleanMsg,
        '',
        `Выбранный элемент на странице:`,
        `- Селектор: ${selectedElement.selector}`,
        selectedElement.tag ? `- Тег: <${selectedElement.tag}>` : '',
        selectedElement.text ? `- Текст: "${selectedElement.text}"` : '',
        selectedElement.outerHtmlSnippet ? `- HTML: ${selectedElement.outerHtmlSnippet}` : '',
      ].filter(Boolean).join('\n');
    }

    const result = await startAmeliRun({
      projectId,
      userId: req.userId!,
      userPrompt: fullPrompt,
      displayPrompt: cleanMsg,
      mode: mode === 'pro' ? 'pro' : 'flash',
    });

    res.status(202).json(result);
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode || 400;
    const msg = err instanceof Error ? err.message : 'Не удалось запустить Ameli';
    sendError(res, status, msg, requestId);
  }
});

// POST /api/projects/:id/ameli/generate
router.post('/:id/ameli/generate', ameliChatLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const { prompt, mode, metrikaId } = req.body as {
      prompt?: string;
      mode?: AmeliMode;
      metrikaId?: string;
    };

    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt || cleanPrompt.length > 4000) {
      sendError(res, 400, 'Опишите, какой сайт нужно создать (до 4000 символов)', requestId);
      return;
    }

    if (typeof metrikaId === 'string' && metrikaId.replace(/\D/g, '')) {
      await prisma.project.updateMany({
        where: { id: projectId, userId: req.userId },
        data: { metrikaId: metrikaId.replace(/\D/g, '') },
      });
    }

    const fullPrompt = [
      `Создай полноценный, современный и готовый к публикации статический сайт с нуля по описанию пользователя:`,
      cleanPrompt,
      '',
      `Обязательно создай:`,
      `1. index.html (и при необходимости дополнительные страницы/стили/скрипты) с чистым адаптивным дизайном, формой заявки под VibeForms (обычный <form> без action на .php), корректными <title>, <meta description>, <h1>, OpenGraph, JSON-LD, viewport.`,
      `2. favicon.svg.`,
      `3. robots.txt и sitemap.xml.`,
      `После создания проверь сайт через run_seo_audit и при необходимости доработай недочёты.`,
    ].join('\n');

    const result = await startAmeliRun({
      projectId,
      userId: req.userId!,
      userPrompt: fullPrompt,
      displayPrompt: `Создать сайт: ${cleanPrompt}`,
      mode: mode === 'flash' ? 'flash' : 'pro',
    });

    res.status(202).json(result);
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode || 400;
    const msg = err instanceof Error ? err.message : 'Не удалось запустить генерацию';
    sendError(res, status, msg, requestId);
  }
});

// POST /api/projects/:id/ameli/autofix/:deploymentId
router.post('/:id/ameli/autofix/:deploymentId', ameliChatLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const deploymentId = String(req.params.deploymentId);

    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      include: { user: true },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }

    const deployment = await prisma.deployment.findFirst({
      where: { id: deploymentId, projectId },
    });
    if (!deployment) {
      sendError(res, 404, 'Деплой не найден', requestId);
      return;
    }

    const limits = getPlanLimits(project.user.plan, project.user.isAdmin);
    const prep = prepareDraftFromFailedArchive(
      project.id,
      deployment.id,
      limits.maxSiteSize,
      deployment.buildLog,
    );

    const prompt = [
      `Пользователь загрузил архив, но деплой завершился ошибкой: "${deployment.errorMessage || 'ошибка валидации'}".`,
      `Мы уже распаковали безопасные файлы в черновик. Диагностика:`,
      prep.diagnosisSummary,
      `Файлы в черновике: ${prep.extractedFiles.slice(0, 60).join(', ') || 'нет'}.`,
      prep.skippedForbidden.length > 0
        ? `Исключённые серверные файлы:\n` + prep.skippedForbidden.map((s) => `- ${s.path}: ${s.reason}${s.excerpt ? `\nФрагмент:\n${s.excerpt.slice(0, 800)}` : ''}`).join('\n')
        : '',
      prep.buildLogExcerpt ? `Фрагмент лога сборки:\n${prep.buildLogExcerpt.slice(-1500)}` : '',
      '',
      `Задача:`,
      `1. Проверь файлы через list_files / read_file.`,
      `2. Если в корне нет index.html, но есть подходящий HTML-файл (например ${prep.htmlCandidates[0] || 'home.html'}), скопируй/переименуй его в index.html и поправь относительные ссылки при необходимости.`,
      `3. Если были .php-обработчики форм, переведи <form> в HTML на встроенный VibeForms (через configure_vibe_forms или patch_file), чтобы заявки работали и приходили в Telegram.`,
      `4. Проверь, что сайт готов к публикации и открой его в превью.`,
    ].filter(Boolean).join('\n');

    const result = await startAmeliRun({
      projectId,
      userId: req.userId!,
      userPrompt: prompt,
      displayPrompt: `Починить архив деплоя v${deployment.version} (${deployment.errorMessage || 'ошибка'})`,
      mode: 'flash',
    });

    res.status(202).json({ ...result, preparation: prep });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode || 400;
    const msg = err instanceof Error ? err.message : 'Не удалось подготовить автоисправление архива';
    sendError(res, status, msg, requestId);
  }
});

// GET /api/projects/:id/ameli/seo-audit (free)
router.get('/:id/ameli/seo-audit', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      select: { id: true, slug: true, metrikaId: true },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }
    const audit = runSeoAudit(project.id, project.slug, project.metrikaId);
    res.json(audit);
  } catch (err) {
    logger.error('SEO audit error', { requestId, error: err });
    sendError(res, 500, 'Ошибка SEO-аудита', requestId);
  }
});

// POST /api/projects/:id/ameli/seo-fix
router.post('/:id/ameli/seo-fix', ameliChatLimiter, async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      select: { id: true, slug: true, metrikaId: true },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }

    ensureDraft(project.id, project.slug);
    const audit = runSeoAudit(project.id, project.slug, project.metrikaId);
    const fixable = audit.issues.filter((i) => i.autoFixable);
    if (fixable.length === 0) {
      sendError(res, 400, 'Автоисправимых SEO-проблем не найдено', requestId);
      return;
    }

    const prompt = [
      `Проведи SEO-оптимизацию черновика. Текущая оценка: ${audit.score}/100.`,
      `Найденные проблемы:`,
      ...fixable.map((i) => `- [${i.severity}] (${i.page}) ${i.title}: ${i.detail}`),
      '',
      `Исправь все пункты: добавь/улучши <title>, <meta description>, один <h1> на страницу, alt у <img>, viewport, canonical, OpenGraph, JSON-LD, а также создай robots.txt и sitemap.xml, если их нет. В конце заново запусти run_seo_audit и сообщи новую оценку.`,
    ].join('\n');

    const result = await startAmeliRun({
      projectId,
      userId: req.userId!,
      userPrompt: prompt,
      displayPrompt: `Исправить SEO-проблемы (${fixable.length} шт., текущая оценка ${audit.score}/100)`,
      mode: 'flash',
    });

    res.status(202).json(result);
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode || 400;
    const msg = err instanceof Error ? err.message : 'Не удалось запустить SEO-исправление';
    sendError(res, status, msg, requestId);
  }
});

// POST /api/projects/:id/ameli/publish
router.post('/:id/ameli/publish', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const result = await publishDraft(projectId, req.userId!);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Ошибка публикации черновика';
    sendError(res, 400, msg, requestId);
  }
});

// POST /api/projects/:id/ameli/discard
router.post('/:id/ameli/discard', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      select: { id: true, slug: true },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }
    resetDraft(project.id, project.slug);
    await prisma.ameliSession.updateMany({
      where: { projectId: project.id, userId: req.userId },
      data: { hasDraftChanges: false },
    });
    res.json({ ok: true });
  } catch (err) {
    logger.error('Discard draft error', { requestId, error: err });
    sendError(res, 500, 'Ошибка сброса черновика', requestId);
  }
});

// POST /api/projects/:id/ameli/reset-chat
router.post('/:id/ameli/reset-chat', async (req: AuthRequest, res: Response) => {
  const requestId = req.requestId || 'unknown';
  try {
    const projectId = String(req.params.id);
    const project = await prisma.project.findFirst({
      where: { id: projectId, userId: req.userId },
      select: { id: true, slug: true },
    });
    if (!project) {
      sendError(res, 404, 'Проект не найден', requestId);
      return;
    }
    const existing = await prisma.ameliSession.findFirst({
      where: { projectId: project.id, userId: req.userId },
      orderBy: { updatedAt: 'desc' },
    });
    if (existing && existing.status === 'RUNNING') {
      sendError(res, 409, 'Дождитесь завершения текущего ответа Ameli', requestId);
      return;
    }
    if (existing) {
      await prisma.ameliMessage.deleteMany({ where: { sessionId: existing.id } });
      await prisma.ameliSession.update({
        where: { id: existing.id },
        data: { status: 'IDLE', lastError: null },
      });
    }
    res.json({ ok: true });
  } catch (err) {
    logger.error('Reset chat error', { requestId, error: err });
    sendError(res, 500, 'Ошибка очистки диалога', requestId);
  }
});

export default router;
