import fs from 'fs';
import path from 'path';
import { prisma } from '../../lib/prisma';
import { config } from '../../config';
import { getPlanLimits } from '../../utils/limits';
import logger from '../logger';
import { publishCentrifugo } from '../centrifugo.service';
import {
  computeDraftDiff,
  deleteWorkspaceFile,
  ensureDraft,
  listWorkspaceFiles,
  patchWorkspaceFile,
  readWorkspaceFile,
  writeWorkspaceFile,
} from './workspace.service';
import { runSeoAudit } from './seo-audit.service';

export type AmeliMode = 'flash' | 'pro';

interface ToolCallRecord {
  name: string;
  summary: string;
  ok: boolean;
}

interface LlmToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: LlmToolCall[];
  tool_call_id?: string;
}

const MAX_TOOL_ROUNDS = 10;
const LLM_TIMEOUT_MS = 180_000;
const TURN_TIMEOUT_MS = 300_000;

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'Показать список файлов и их размер в черновом пространстве проекта.',
      parameters: {
        type: 'object',
        properties: {
          sub_dir: { type: 'string', description: 'Необязательная подпапка, например assets' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Прочитать текстовый файл черновика с нумерацией строк (до 40 КБ).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Относительный путь, например index.html' },
          start_line: { type: 'integer' },
          end_line: { type: 'integer' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Создать или полностью перезаписать текстовый файл черновика (.html, .css, .js, .json, .svg, .xml, .txt, _redirects).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Относительный путь файла' },
          content: { type: 'string', description: 'Полное содержимое файла в UTF-8' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'patch_file',
      description: 'Точечно заменить точный фрагмент текста в существующем файле черновика.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Относительный путь файла' },
          target: { type: 'string', description: 'Точный существующий фрагмент из файла' },
          replacement: { type: 'string', description: 'Новый фрагмент' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Удалить ненужный или лишний файл из черновика.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Относительный путь файла' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_seo_audit',
      description: 'Запустить автоматический SEO-аудит текущего черновика и получить список проблем и оценку.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'update_project_settings',
      description: 'Обновить настройки проекта в VibeHosting: название, описание или ID счётчика Яндекс Метрики (metrikaId).',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'Название проекта' },
          description: { type: 'string', description: 'Короткое описание проекта' },
          metrika_id: { type: 'string', description: 'Только цифры номера счётчика Яндекс Метрики (например 107147478) или пустая строка для отключения' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_webmaster_file',
      description: 'Создать файл подтверждения прав для Яндекс Вебмастера или Google Search Console (yandex_*.html или google*.html).',
      parameters: {
        type: 'object',
        properties: {
          filename: { type: 'string', description: 'Имя файла, например yandex_23362521327965a4.html' },
          content: { type: 'string', description: 'Содержимое HTML-файла подтверждения' },
        },
        required: ['filename', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'configure_vibe_forms',
      description: 'Проверить HTML-файл и перевести формы с PHP/сторонних обработчиков на встроенные VibeForms (автоматическая отправка заявок в Telegram владельца).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Путь к HTML-файлу, например index.html' },
        },
        required: ['path'],
      },
    },
  },
];

function summarizeTool(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'list_files': return 'Просматривает файлы проекта';
    case 'read_file': return `Читает ${String(args.path || 'файл')}`;
    case 'write_file': return `Записывает ${String(args.path || 'файл')}`;
    case 'patch_file': return `Редактирует ${String(args.path || 'файл')}`;
    case 'delete_file': return `Удаляет ${String(args.path || 'файл')}`;
    case 'run_seo_audit': return 'Запускает SEO-аудит';
    case 'update_project_settings': return 'Обновляет настройки и Метрику';
    case 'create_webmaster_file': return `Создаёт ${String(args.filename || 'файл Вебмастера')}`;
    case 'configure_vibe_forms': return `Настраивает VibeForms в ${String(args.path || 'HTML')}`;
    default: return name;
  }
}

function buildSystemPrompt(project: {
  title: string;
  slug: string;
  metrikaId: string | null;
  domain?: string | null;
}): string {
  const siteUrl = project.domain ? `https://${project.domain}` : `https://${project.slug}.hostingvibe.ru`;
  return [
    `Ты - Ameli, встроенный ИИ-разработчик, SEO-специалист и веб-мастер внутри платформы VibeHosting.`,
    `Текущий проект: "${project.title}" (адрес ${siteUrl}, slug "${project.slug}", Yandex Metrika ID: ${project.metrikaId || 'не задан'}).`,
    `Среда VibeHosting:`,
    `- Это хостинг статических сайтов (HTML, CSS, JS, SVG, JSON, XML, картинки). Серверные .php, .py, .sh, .exe запрещены.`,
    `- Формы: на всех опубликованных сайтах VibeHosting автоматически подключает скрипт VibeForms - любые обычные <form> (без action на .php) автоматически перехватываются и отправляют заявки владельцу в Telegram и кабинет. Если в сайте была форма с action="*.php" (send.php/mail.php), замени action на "#" или убери action, добавь понятные поля name/phone/email/message и сообщи об этом пользователю.`,
    `- Яндекс Метрика: если в настройках проекта задан metrika_id (через update_project_settings), платформа автоматически вставит счётчик на все HTML-страницы при публикации. Если пользователь просит добавить цели Метрики, добавляй вызовы if (typeof ym === "function") ym(ID, "reachGoal", "goal_name") на кнопки/формы.`,
    `- Вебмастер: для подтверждения прав используй create_webmaster_file.`,
    `Правила качества кода и дизайна:`,
    `- Все правки делаются в черновом пространстве (draft). Боевой сайт обновится только после нажатия кнопки "Опубликовать".`,
    `- Для точечных правок используй read_file + patch_file, сохраняя существующий дизайн. При создании сайта с нуля делай современный, чистый, адаптивный дизайн с продуманной типографикой, контрастом, мобильной вёрсткой, реальными русскоязычными текстами (без Lorem Ipsum), базовыми SEO-тегами, favicon SVG, robots.txt и sitemap.xml.`,
    `- В текстах интерфейса и сайта НИКОГДА не ставь надзаголовки (eyebrow/kicker/overline) над заголовками и используй только обычный дефис "-", без длинных тире.`,
    `- В конце ответа кратко перечисли, что изменено, и напомни проверить превью справа и нажать "Опубликовать". Отвечай по-русски.`,
  ].join('\n');
}

async function callCapyAi(messages: LlmMessage[], model: string): Promise<{
  content: string | null;
  tool_calls?: LlmToolCall[];
}> {
  if (!config.ameli.apiKey) {
    throw new Error('CAPY_AI_API_KEY не настроен на сервере');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.ameli.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.ameli.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools: TOOLS,
        tool_choice: 'auto',
        temperature: 0.4,
      }),
      signal: controller.signal,
    });

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`Capy AI HTTP ${res.status}: ${rawText.slice(0, 240)}`);
    }
    const data = JSON.parse(rawText) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: LlmToolCall[];
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) {
      throw new Error('Пустой ответ от Capy AI');
    }
    return {
      content: msg.content ?? null,
      tool_calls: msg.tool_calls,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getOrCreateSession(projectId: string, userId: string) {
  let session = await prisma.ameliSession.findFirst({
    where: { projectId, userId },
    orderBy: { updatedAt: 'desc' },
  });
  if (!session) {
    session = await prisma.ameliSession.create({
      data: { projectId, userId },
    });
  }
  return session;
}

export function getCreditCost(mode: AmeliMode): number {
  return mode === 'pro' ? config.ameli.proCreditCost : config.ameli.flashCreditCost;
}

export function getModelName(mode: AmeliMode): string {
  return mode === 'pro' ? config.ameli.proModel : config.ameli.flashModel;
}

export async function startAmeliRun(params: {
  projectId: string;
  userId: string;
  userPrompt: string;
  displayPrompt?: string;
  mode: AmeliMode;
}): Promise<{ sessionId: string; messageId: string; creditsCharged: number }> {
  const { projectId, userId, userPrompt, displayPrompt, mode } = params;

  const project = await prisma.project.findFirst({
    where: { id: projectId, userId },
    include: {
      user: true,
      domains: { where: { verified: true, sslStatus: 'ACTIVE' }, select: { hostname: true }, take: 1 },
    },
  });
  if (!project) {
    throw new Error('Проект не найден');
  }

  const session = await getOrCreateSession(projectId, userId);
  if (session.status === 'RUNNING' && Date.now() - session.updatedAt.getTime() < 5 * 60 * 1000) {
    throw new Error('Ameli уже выполняет задачу для этого проекта. Дождитесь завершения.');
  }

  const cost = project.user.isAdmin ? 0 : getCreditCost(mode);
  const model = getModelName(mode);

  if (cost > 0) {
    const deducted = await prisma.user.updateMany({
      where: { id: userId, aiCredits: { gte: cost } },
      data: { aiCredits: { decrement: cost } },
    });
    if (deducted.count === 0) {
      const err = new Error(`Недостаточно ИИ-кредитов (нужно ${cost}). Пополните баланс в разделе «Тарифы».`) as Error & { statusCode?: number };
      err.statusCode = 402;
      throw err;
    }
  }

  const draftDir = ensureDraft(project.id, project.slug);
  const limits = getPlanLimits(project.user.plan, project.user.isAdmin);

  const userMsg = await prisma.ameliMessage.create({
    data: {
      sessionId: session.id,
      role: 'user',
      content: displayPrompt || userPrompt,
    },
  });

  await prisma.ameliSession.update({
    where: { id: session.id },
    data: {
      status: 'RUNNING',
      model,
      lastError: null,
    },
  });

  const channel = `ameli:${session.id}`;
  void publishCentrifugo(channel, {
    type: 'run_started',
    sessionId: session.id,
    model,
    message: {
      id: userMsg.id,
      role: 'user',
      content: userMsg.content,
      createdAt: userMsg.createdAt.toISOString(),
    },
  });

  // Run agent asynchronously so HTTP request returns immediately
  void executeAgentLoop({
    sessionId: session.id,
    project: {
      id: project.id,
      slug: project.slug,
      title: project.title,
      metrikaId: project.metrikaId,
      domain: project.domains[0]?.hostname || null,
    },
    userId,
    draftDir,
    maxSiteSize: limits.maxSiteSize,
    model,
    cost,
    userPrompt,
    channel,
  });

  return { sessionId: session.id, messageId: userMsg.id, creditsCharged: cost };
}

async function executeAgentLoop(params: {
  sessionId: string;
  project: { id: string; slug: string; title: string; metrikaId: string | null; domain: string | null };
  userId: string;
  draftDir: string;
  maxSiteSize: number;
  model: string;
  cost: number;
  userPrompt: string;
  channel: string;
}): Promise<void> {
  const { sessionId, project, userId, draftDir, maxSiteSize, model, cost, userPrompt, channel } = params;
  const startedAt = Date.now();
  const changedFiles = new Set<string>();
  const toolHistory: ToolCallRecord[] = [];
  let mutatedAny = false;
  let currentMetrikaId = project.metrikaId;

  try {
    const priorMessages = await prisma.ameliMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: 'desc' },
      take: 14,
    });
    const chronological = priorMessages.reverse();

    const llmMessages: LlmMessage[] = [
      {
        role: 'system',
        content: buildSystemPrompt({
          title: project.title,
          slug: project.slug,
          metrikaId: currentMetrikaId,
          domain: project.domain,
        }),
      },
    ];

    // Add prior turns (excluding the just-inserted user message at the end, then append full userPrompt)
    for (let i = 0; i < chronological.length - 1; i++) {
      const m = chronological[i];
      if (m.role === 'user' || m.role === 'assistant') {
        llmMessages.push({ role: m.role, content: m.content });
      }
    }
    llmMessages.push({ role: 'user', content: userPrompt });

    let finalAnswer = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (Date.now() - startedAt > TURN_TIMEOUT_MS) {
        throw new Error('Превышено время выполнения задачи (4 минуты)');
      }

      const reply = await callCapyAi(llmMessages, model);
      const toolCalls = reply.tool_calls;

      if (!toolCalls || toolCalls.length === 0) {
        finalAnswer = (reply.content || '').trim() || 'Готово. Проверьте изменения в превью.';
        break;
      }

      llmMessages.push({
        role: 'assistant',
        content: reply.content || null,
        tool_calls: toolCalls,
      });

      for (const tc of toolCalls) {
        const fnName = tc.function.name;
        let args: Record<string, unknown> = {};
        try {
          args = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
        } catch {
          args = {};
        }

        const summary = summarizeTool(fnName, args);
        await publishCentrifugo(channel, {
          type: 'tool_start',
          sessionId,
          tool: fnName,
          summary,
        });

        let toolResult: unknown;
        let ok = true;
        try {
          switch (fnName) {
            case 'list_files': {
              toolResult = listWorkspaceFiles(draftDir, typeof args.sub_dir === 'string' ? args.sub_dir : undefined);
              break;
            }
            case 'read_file': {
              toolResult = readWorkspaceFile(
                draftDir,
                String(args.path || ''),
                typeof args.start_line === 'number' ? args.start_line : 1,
                typeof args.end_line === 'number' ? args.end_line : undefined,
              );
              break;
            }
            case 'write_file': {
              const p = String(args.path || '');
              toolResult = writeWorkspaceFile(draftDir, p, String(args.content ?? ''), maxSiteSize);
              changedFiles.add(p);
              mutatedAny = true;
              break;
            }
            case 'patch_file': {
              const p = String(args.path || '');
              toolResult = patchWorkspaceFile(draftDir, p, String(args.target ?? ''), String(args.replacement ?? ''));
              changedFiles.add(p);
              mutatedAny = true;
              break;
            }
            case 'delete_file': {
              const p = String(args.path || '');
              toolResult = deleteWorkspaceFile(draftDir, p);
              changedFiles.add(p);
              mutatedAny = true;
              break;
            }
            case 'run_seo_audit': {
              toolResult = runSeoAudit(project.id, project.slug, currentMetrikaId);
              break;
            }
            case 'update_project_settings': {
              const updateData: { title?: string; description?: string | null; metrikaId?: string | null } = {};
              if (typeof args.title === 'string' && args.title.trim()) {
                updateData.title = args.title.trim().slice(0, 120);
              }
              if (typeof args.description === 'string') {
                updateData.description = args.description.trim().slice(0, 500) || null;
              }
              if (typeof args.metrika_id === 'string') {
                const digits = args.metrika_id.replace(/\D/g, '');
                updateData.metrikaId = digits || null;
                currentMetrikaId = updateData.metrikaId;
              }
              if (Object.keys(updateData).length > 0) {
                await prisma.project.update({ where: { id: project.id }, data: updateData });
                mutatedAny = true;
              }
              toolResult = { ok: true, updated: updateData };
              break;
            }
            case 'create_webmaster_file': {
              const filename = String(args.filename || '').trim();
              if (!/^(yandex_[a-f0-9]{8,32}|google[a-f0-9]{8,32})\.html$/i.test(filename)) {
                throw new Error('Имя файла должно соответствовать формату yandex_<hex>.html или google<hex>.html');
              }
              toolResult = writeWorkspaceFile(draftDir, filename, String(args.content ?? ''), maxSiteSize);
              changedFiles.add(filename);
              mutatedAny = true;
              break;
            }
            case 'configure_vibe_forms': {
              const p = String(args.path || 'index.html');
              const readRes = readWorkspaceFile(draftDir, p);
              const fullPath = path.join(draftDir, p);
              let html = fs.readFileSync(fullPath, 'utf-8');
              const replacedPhp = /action\s*=\s*["'][^"']*\.php[^"']*["']/gi.test(html);
              if (replacedPhp) {
                html = html.replace(/action\s*=\s*["'][^"']*\.php[^"']*["']/gi, 'action="#"');
                fs.writeFileSync(fullPath, html, 'utf-8');
                changedFiles.add(p);
                mutatedAny = true;
              }
              toolResult = {
                path: p,
                phpActionsCleaned: replacedPhp,
                note: 'VibeHosting автоматически подключает vibe-forms.js при публикации. Обычные <form> отправляют заявки в Telegram владельца.',
                linesChecked: readRes.totalLines,
              };
              break;
            }
            default:
              throw new Error(`Неизвестный инструмент: ${fnName}`);
          }
        } catch (toolErr) {
          ok = false;
          toolResult = { error: toolErr instanceof Error ? toolErr.message : String(toolErr) };
        }

        toolHistory.push({ name: fnName, summary, ok });
        await publishCentrifugo(channel, {
          type: 'tool_done',
          sessionId,
          tool: fnName,
          summary,
          ok,
        });

        llmMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolResult),
        });
      }

      if (round === MAX_TOOL_ROUNDS - 1 && !finalAnswer) {
        finalAnswer = 'Изменения внесены в черновик. Проверьте превью справа и при необходимости уточните детали.';
      }
    }

    const diff = computeDraftDiff(project.id, project.slug);
    const changedList = Array.from(changedFiles);

    const assistantMsg = await prisma.ameliMessage.create({
      data: {
        sessionId,
        role: 'assistant',
        content: finalAnswer,
        toolCalls: toolHistory as unknown as object,
        changedFiles: changedList,
        creditsCharged: cost,
        modelUsed: model,
      },
    });

    await prisma.ameliSession.update({
      where: { id: sessionId },
      data: {
        status: 'IDLE',
        hasDraftChanges: diff.hasChanges,
        lastError: null,
      },
    });

    if (changedList.length > 0) {
      await publishCentrifugo(channel, {
        type: 'draft_updated',
        sessionId,
        diff,
      });
    }

    await publishCentrifugo(channel, {
      type: 'assistant_message',
      sessionId,
      message: {
        id: assistantMsg.id,
        role: 'assistant',
        content: assistantMsg.content,
        toolCalls: toolHistory,
        changedFiles: changedList,
        creditsCharged: cost,
        modelUsed: model,
        createdAt: assistantMsg.createdAt.toISOString(),
      },
    });

    await publishCentrifugo(channel, {
      type: 'run_finished',
      sessionId,
      diff,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    logger.error('Ameli agent run failed', { sessionId, projectId: project.id, error: errMsg });

    // Refund credits if LLM failed before any file/settings mutation
    let refunded = false;
    if (!mutatedAny && cost > 0) {
      await prisma.user.update({
        where: { id: userId },
        data: { aiCredits: { increment: cost } },
      }).catch(() => {});
      refunded = true;
    }

    await prisma.ameliSession.update({
      where: { id: sessionId },
      data: {
        status: 'FAILED',
        lastError: errMsg,
      },
    }).catch(() => {});

    const errAssistant = await prisma.ameliMessage.create({
      data: {
        sessionId,
        role: 'assistant',
        content: `Не удалось завершить задачу: ${errMsg}${refunded ? '. ИИ-кредиты возвращены на баланс.' : ''}`,
        toolCalls: toolHistory as unknown as object,
        changedFiles: Array.from(changedFiles),
        creditsCharged: refunded ? 0 : cost,
        modelUsed: model,
      },
    }).catch(() => null);

    await publishCentrifugo(channel, {
      type: 'run_failed',
      sessionId,
      error: errMsg,
      refunded,
      message: errAssistant ? {
        id: errAssistant.id,
        role: 'assistant',
        content: errAssistant.content,
        toolCalls: toolHistory,
        changedFiles: Array.from(changedFiles),
        creditsCharged: errAssistant.creditsCharged,
        modelUsed: model,
        createdAt: errAssistant.createdAt.toISOString(),
      } : null,
    });
  }
}
