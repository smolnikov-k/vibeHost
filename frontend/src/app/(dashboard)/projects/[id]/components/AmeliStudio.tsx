'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import Link from 'next/link';
import { Centrifuge } from 'centrifuge';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Sparkles,
  Send,
  Loader2,
  RefreshCw,
  Monitor,
  Smartphone,
  MousePointerClick,
  Rocket,
  RotateCcw,
  Trash2,
  X,
  FileCode2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { api, type AmeliMessage, type AmeliState } from '@/lib/api';
import { showToast } from '@/lib/toast';

interface SelectedElementInfo {
  selector: string;
  tag?: string;
  text?: string;
  outerHtmlSnippet?: string;
}

interface AmeliStudioProps {
  projectId: string;
  onPublished: () => Promise<void>;
}

const QUICK_PROMPTS = [
  'Подключить Яндекс Метрику и цели на формы',
  'Улучшить SEO-теги, robots.txt и sitemap.xml',
  'Добавить форму заявки с отправкой в Telegram',
  'Улучшить адаптивность под мобильные экраны',
];

export function AmeliStudio({ projectId, onPublished }: AmeliStudioProps) {
  const [state, setState] = useState<AmeliState | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<'flash' | 'pro'>('flash');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedElement, setSelectedElement] = useState<SelectedElementInfo | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [liveActivity, setLiveActivity] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const centrifugeRef = useRef<Centrifuge | null>(null);

  const loadState = useCallback(async () => {
    try {
      const data = await api.getAmeliState(projectId);
      setState(data);
      setSending(data.session.status === 'RUNNING');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось загрузить редактор Ameli', 'error');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state?.messages.length, liveActivity]);

  // Listen for click-to-select messages from sandboxed preview iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'ameli-element-selected' && ev.data?.selector) {
        setSelectedElement({
          selector: String(ev.data.selector),
          tag: ev.data.tag ? String(ev.data.tag) : undefined,
          text: ev.data.text ? String(ev.data.text) : undefined,
          outerHtmlSnippet: ev.data.outerHtmlSnippet ? String(ev.data.outerHtmlSnippet) : undefined,
        });
        setSelectMode(false);
        iframeRef.current?.contentWindow?.postMessage({ type: 'ameli-toggle-select', enabled: false }, '*');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Connect to Centrifugo v6 for realtime events
  const sessionId = state?.session.id;
  useEffect(() => {
    if (!sessionId) return;
    let active = true;

    const connectWs = async () => {
      try {
        const rt = await api.getAmeliRealtimeToken(sessionId);
        if (!active) return;

        const client = new Centrifuge(rt.wsUrl, {
          token: rt.token,
          getToken: async () => {
            const refreshed = await api.getAmeliRealtimeToken(sessionId);
            return refreshed.token;
          },
        });

        client.on('connected', () => {
          if (active) setWsConnected(true);
        });
        client.on('disconnected', () => {
          if (active) setWsConnected(false);
        });

        client.on('publication', (ctx) => {
          if (ctx.channel !== rt.channel) return;
          const ev = ctx.data as Record<string, unknown>;
          if (!active || !ev) return;

          if (ev.type === 'run_started') {
            setSending(true);
            setLiveActivity('Ameli анализирует задачу...');
            const msg = ev.message as AmeliMessage | undefined;
            if (msg) {
              setState((prev) => {
                if (!prev) return prev;
                if (prev.messages.some((m) => m.id === msg.id)) return prev;
                return { ...prev, messages: [...prev.messages, msg] };
              });
            }
          } else if (ev.type === 'tool_start') {
            setLiveActivity(String(ev.summary || 'Выполняет действие...'));
          } else if (ev.type === 'draft_updated') {
            setPreviewNonce((n) => n + 1);
            if (ev.diff) {
              setState((prev) => (prev ? { ...prev, diff: ev.diff as AmeliState['diff'] } : prev));
            }
          } else if (ev.type === 'assistant_message' || ev.type === 'run_failed') {
            const msg = ev.message as AmeliMessage | undefined;
            if (msg) {
              setState((prev) => {
                if (!prev) return prev;
                if (prev.messages.some((m) => m.id === msg.id)) return prev;
                return { ...prev, messages: [...prev.messages, msg] };
              });
            }
            if (ev.type === 'run_failed') {
              setSending(false);
              setLiveActivity(null);
              void loadState();
            }
          } else if (ev.type === 'run_finished') {
            setSending(false);
            setLiveActivity(null);
            setPreviewNonce((n) => n + 1);
            void loadState();
          }
        });

        client.connect();
        centrifugeRef.current = client;
      } catch {
        setWsConnected(false);
      }
    };

    void connectWs();
    return () => {
      active = false;
      centrifugeRef.current?.disconnect();
      centrifugeRef.current = null;
    };
  }, [sessionId, loadState]);

  // Fallback polling only when running and WS is not connected
  useEffect(() => {
    if (!sending || wsConnected) return;
    const t = setInterval(() => {
      void loadState();
    }, 3500);
    return () => clearInterval(t);
  }, [sending, wsConnected, loadState]);

  const toggleSelectMode = () => {
    const next = !selectMode;
    setSelectMode(next);
    iframeRef.current?.contentWindow?.postMessage({ type: 'ameli-toggle-select', enabled: next }, '*');
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || sending) return;
    setSending(true);
    setLiveActivity('Запускаем Ameli...');
    if (!customText) setInput('');
    try {
      await api.sendAmeliChat(projectId, {
        message: text,
        mode,
        selectedElement: selectedElement || undefined,
      });
      setSelectedElement(null);
      if (!wsConnected) {
        await loadState();
      }
    } catch (err) {
      setSending(false);
      setLiveActivity(null);
      showToast(err instanceof Error ? err.message : 'Не удалось отправить запрос Ameli', 'error');
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const res = await api.publishAmeliDraft(projectId);
      showToast(`Версия v${res.version} опубликована`, 'success');
      await Promise.all([loadState(), onPublished()]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Ошибка публикации', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleDiscard = async () => {
    try {
      await api.discardAmeliDraft(projectId);
      setPreviewNonce((n) => n + 1);
      await loadState();
      showToast('Черновик сброшен к опубликованной версии', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось сбросить черновик', 'error');
    }
  };

  const handleResetChat = async () => {
    try {
      await api.resetAmeliChat(projectId);
      await loadState();
      showToast('Диалог очищен', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось очистить диалог', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (!state) return null;

  const changedCount =
    state.diff.added.length + state.diff.modified.length + state.diff.deleted.length;
  const iframeSrc = `${state.previewUrl}${state.previewUrl.includes('?') ? '&' : '?'}v=${previewNonce}`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Left: Chat */}
      <div className="lg:col-span-5 flex flex-col bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm h-[680px]">
        <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white truncate">
              ИИ-редактор Ameli
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs px-2 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-medium">
              {state.isAdmin ? 'Админ' : `${state.aiCredits} кр.`}
            </span>
            {!state.isAdmin && (
              <Link
                href="/billing"
                className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Пополнить
              </Link>
            )}
            <button
              onClick={handleResetChat}
              disabled={sending}
              title="Новый диалог"
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-40"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode switch */}
        <div className="px-4 py-2 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between gap-2 bg-gray-50/70 dark:bg-gray-800/40">
          <div className="inline-flex rounded-lg bg-gray-200/70 dark:bg-gray-800 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('flash')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                mode === 'flash'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              Быстро - {state.pricing.flash} кр.
            </button>
            <button
              type="button"
              onClick={() => setMode('pro')}
              className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                mode === 'pro'
                  ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-xs'
                  : 'text-gray-500 dark:text-gray-400'
              }`}
            >
              Профи - {state.pricing.pro} кр.
            </button>
          </div>
          <span className="text-[11px] text-gray-400">
            Файлов: {state.files.length}
          </span>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {state.messages.length === 0 ? (
            <div className="space-y-3 pt-4">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Напишите, что нужно изменить на сайте, создать или настроить. Все правки сначала попадают в черновик.
              </p>
              <div className="grid grid-cols-1 gap-2">
                {QUICK_PROMPTS.map((qp) => (
                  <button
                    key={qp}
                    type="button"
                    onClick={() => void handleSend(qp)}
                    disabled={sending}
                    className="text-left text-xs px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 text-gray-700 dark:text-gray-300 transition-colors"
                  >
                    {qp}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            state.messages.map((msg) => (
              <div
                key={msg.id}
                className={`rounded-xl px-3.5 py-2.5 text-sm ${
                  msg.role === 'user'
                    ? 'bg-emerald-600 text-white ml-8'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 mr-4'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <div className="prose prose-sm dark:prose-invert max-w-none">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                  </div>
                )}

                {msg.changedFiles && msg.changedFiles.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-gray-200/70 dark:border-gray-700 flex flex-wrap gap-1">
                    {msg.changedFiles.map((f) => (
                      <span
                        key={f}
                        className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300"
                      >
                        <FileCode2 className="w-3 h-3 text-emerald-500" />
                        {f}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 rounded-xl">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>{liveActivity || 'Ameli работает над сайтом...'}</span>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Selected element pill */}
        {selectedElement && (
          <div className="mx-3 mb-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-emerald-800 dark:text-emerald-200">
              Выбран элемент: <code>{selectedElement.selector}</code>
            </span>
            <button
              type="button"
              onClick={() => setSelectedElement(null)}
              className="text-emerald-600 hover:text-emerald-800"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="p-3 border-t border-gray-200 dark:border-gray-800 flex items-end gap-2"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            rows={2}
            placeholder="Опишите правку или задачу (например: смени заголовок, добавь счётчик Метрики 12345678)..."
            className="flex-1 resize-none rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="p-2.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </div>

      {/* Right: Sandboxed Live Preview */}
      <div className="lg:col-span-7 flex flex-col bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm h-[680px]">
        <div className="p-3 border-b border-gray-200 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`p-1.5 rounded-lg ${
                viewport === 'desktop'
                  ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white'
                  : 'text-gray-400 hover:text-gray-700'
              }`}
              title="Десктоп"
            >
              <Monitor className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`p-1.5 rounded-lg ${
                viewport === 'mobile'
                  ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white'
                  : 'text-gray-400 hover:text-gray-700'
              }`}
              title="Телефон"
            >
              <Smartphone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={toggleSelectMode}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                selectMode
                  ? 'bg-emerald-600 text-white'
                  : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
              }`}
            >
              <MousePointerClick className="w-3.5 h-3.5" />
              {selectMode ? 'Кликните на элемент' : 'Выбрать элемент'}
            </button>
            <button
              type="button"
              onClick={() => setPreviewNonce((n) => n + 1)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
              title="Обновить превью"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {changedCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                <AlertCircle className="w-3.5 h-3.5" />
                Изменений в черновике: {changedCount}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Совпадает с сайтом
              </span>
            )}

            {changedCount > 0 && (
              <button
                type="button"
                onClick={handleDiscard}
                disabled={publishing || sending}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Сбросить
              </button>
            )}

            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing || sending || state.files.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 transition-colors"
            >
              {publishing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
              Опубликовать
            </button>
          </div>
        </div>

        <div className="flex-1 bg-gray-100 dark:bg-gray-950 p-3 overflow-hidden flex items-center justify-center rounded-b-2xl">
          {state.files.length === 0 ? (
            <div className="text-center text-sm text-gray-400 max-w-xs">
              Черновик пока пуст. Опишите сайт в чате слева, и Ameli соберёт его за несколько секунд.
            </div>
          ) : (
            <iframe
              ref={iframeRef}
              src={iframeSrc}
              sandbox="allow-scripts allow-forms"
              title="Превью черновика"
              className={`bg-white rounded-xl border border-gray-200 dark:border-gray-800 shadow-sm h-full transition-all ${
                viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
              }`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
