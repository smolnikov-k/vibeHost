'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Centrifuge } from 'centrifuge';
import { MessageCircle, Send, X, Loader2 } from 'lucide-react';
import { useOptionalAuth } from '@/lib/auth';
import { getStoredCookieConsent } from '@/lib/consent';

/**
 * Native VibeHosting support chat connected to a configurable support backend
 * via NEXT_PUBLIC_SUPPORT_CHAT_URL (with Centrifugo realtime).
 */

type Sender = 'USER' | 'AGENT';
type SenderRole = 'customer' | 'ai' | 'human';

interface ChatMessage {
  id: string;
  sender: Sender;
  senderRole: SenderRole;
  text: string;
  createdAt: string;
}

interface CapyOpsMessageDto {
  id?: string;
  sender_type?: string;
  body?: string;
  created_at?: string | null;
}

interface CapyOpsSessionResponse {
  conversation_id: string;
  ticket_code?: string;
  session_token: string;
  owner_mode?: 'AI' | 'HUMAN' | string;
  incident_banner?: string | { title?: string } | null;
  messages?: CapyOpsMessageDto[];
  realtime?: {
    token?: string;
    ws_url?: string;
  };
}

const CAPYOPS_BASE = (process.env.NEXT_PUBLIC_SUPPORT_CHAT_URL || process.env.NEXT_PUBLIC_CAPYOPS_CHAT_URL || '').replace(/\/$/, '');
const SERVICE_ID = 'vibehosting';

const VK_STORAGE = 'capyops_vk_vibehosting';
const CID_STORAGE = 'capyops_cid_vibehosting';
const TOK_STORAGE = 'capyops_tok_vibehosting';
const SEEN_STORAGE = 'vibe_support_seen';

const POLL_OPEN_MS = 20_000;
const POLL_CLOSED_MS = 45_000;
/** Pages where the floating launcher button would get in the way of the work area */
const HIDDEN_PATH_PREFIXES = ['/admin', '/projects/'];

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

function makeVisitorKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return 'vk_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function ensureVisitorKey(): string {
  const existing = readStorage(VK_STORAGE);
  if (existing) return existing;
  const created = makeVisitorKey();
  writeStorage(VK_STORAGE, created);
  return created;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function mapCapyMessage(m: CapyOpsMessageDto): ChatMessage | null {
  if (!m || !m.id || typeof m.body !== 'string') return null;
  const role: SenderRole =
    m.sender_type === 'customer' ? 'customer' : m.sender_type === 'human' ? 'human' : 'ai';
  return {
    id: String(m.id),
    sender: role === 'customer' ? 'USER' : 'AGENT',
    senderRole: role,
    text: m.body,
    createdAt: m.created_at || new Date().toISOString(),
  };
}

function extractBannerText(banner: string | { title?: string } | null | undefined): string | null {
  if (!banner) return null;
  if (typeof banner === 'string') return banner.trim() || null;
  if (typeof banner === 'object' && typeof banner.title === 'string') return banner.title.trim() || null;
  return null;
}

export function SupportChat() {
  const pathname = usePathname();
  const user = useOptionalAuth()?.user ?? null;

  const [open, setOpen] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [ticketCode, setTicketCode] = useState<string | null>(null);
  const [ownerMode, setOwnerMode] = useState<'AI' | 'HUMAN'>('AI');
  const [statusLabel, setStatusLabel] = useState<string | null>(null);
  const [incidentBanner, setIncidentBanner] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [contactsSent, setContactsSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);
  const [consentPending, setConsentPending] = useState(false);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const centrifugeRef = useRef<Centrifuge | null>(null);
  const identityCacheRef = useRef<{ userId: string; token: string; expMs: number } | null>(null);
  const sessionPromiseRef = useRef<Promise<{ cid: string; tok: string } | null> | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  const markSeen = useCallback((list: ChatMessage[]) => {
    const last = list[list.length - 1];
    if (last) writeStorage(SEEN_STORAGE, last.id);
    setUnread(0);
  }, []);

  const mergeMessages = useCallback((incoming: ChatMessage[], replace = false) => {
    setMessages((prev) => {
      const base = replace ? [] : prev;
      const seen = new Set(base.map((m) => m.id));
      const next = [...base];
      for (const m of incoming) {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          next.push(m);
        }
      }
      if (openRef.current) {
        const last = next[next.length - 1];
        if (last) writeStorage(SEEN_STORAGE, last.id);
        setUnread(0);
      } else {
        const lastSeenId = readStorage(SEEN_STORAGE);
        const idx = lastSeenId ? next.findIndex((m) => m.id === lastSeenId) : -1;
        setUnread(next.slice(idx + 1).filter((m) => m.sender === 'AGENT').length);
      }
      return next;
    });
  }, []);

  const getIdentityToken = useCallback(async (): Promise<string | null> => {
    if (!user?.id) return null;
    const cached = identityCacheRef.current;
    if (cached && cached.userId === user.id && cached.expMs > Date.now()) {
      return cached.token;
    }
    try {
      const res = await fetch('/api/auth/support-identity', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { capyops_identity_token?: string };
      if (!data?.capyops_identity_token) return null;
      identityCacheRef.current = {
        userId: user.id,
        token: data.capyops_identity_token,
        expMs: Date.now() + 5 * 60 * 1000,
      };
      return data.capyops_identity_token;
    } catch {
      return null;
    }
  }, [user?.id]);

  const connectCentrifuge = useCallback(
    (cid: string, tok: string, wsUrl?: string, rtToken?: string) => {
      if (centrifugeRef.current) {
        try {
          centrifugeRef.current.disconnect();
        } catch {
          /* ignore */
        }
        centrifugeRef.current = null;
      }
      if (!wsUrl || !rtToken) return;
      try {
        const client = new Centrifuge(wsUrl, {
          token: rtToken,
          getToken: async () => {
            const r = await fetch(`${CAPYOPS_BASE}/public/chat/sessions/${cid}/realtime-token`, {
              headers: { 'X-Chat-Session': tok },
            });
            if (!r.ok) throw new Error('Realtime token error');
            const j = (await r.json()) as { token?: string };
            if (!j.token) throw new Error('Empty realtime token');
            return j.token;
          },
        });
        client.on('publication', (ctx) => {
          const payload = (ctx.data || {}) as {
            type?: string;
            message?: CapyOpsMessageDto;
            owner_mode?: string;
            label?: string;
          };
          if (payload.type === 'message' && payload.message) {
            const mapped = mapCapyMessage(payload.message);
            if (mapped) {
              mergeMessages([mapped], false);
            }
            if (payload.owner_mode === 'HUMAN' || payload.owner_mode === 'AI') {
              setOwnerMode(payload.owner_mode);
            }
          } else if (payload.type === 'status' && typeof payload.label === 'string' && payload.label.trim()) {
            setStatusLabel(payload.label.trim());
          }
        });
        client.connect();
        centrifugeRef.current = client;
      } catch {
        /* fallback polling still runs */
      }
    },
    [mergeMessages],
  );

  const startOrResumeSession = useCallback(
    async (opts?: { customName?: string; customEmail?: string }): Promise<{ cid: string; tok: string } | null> => {
      if (sessionPromiseRef.current && !opts?.customName && !opts?.customEmail) {
        return sessionPromiseRef.current;
      }
      const run = (async (): Promise<{ cid: string; tok: string } | null> => {
        try {
          const vk = ensureVisitorKey();
          const identityToken = await getIdentityToken();
          const currentTok = readStorage(TOK_STORAGE);
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (currentTok) headers['X-Chat-Session'] = currentTok;

          const res = await fetch(`${CAPYOPS_BASE}/public/chat/sessions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              service_id: SERVICE_ID,
              visitor_key: vk,
              identity_token: identityToken,
              name: opts?.customName || undefined,
              email: opts?.customEmail || undefined,
              page_url: typeof window !== 'undefined' ? window.location.href : undefined,
            }),
          });
          if (!res.ok) return null;

          const data = (await res.json()) as CapyOpsSessionResponse;
          if (!data.conversation_id || !data.session_token) return null;

          writeStorage(CID_STORAGE, data.conversation_id);
          writeStorage(TOK_STORAGE, data.session_token);
          setConversationId(data.conversation_id);
          setSessionToken(data.session_token);
          setTicketCode(data.ticket_code || null);
          if (data.owner_mode === 'HUMAN' || data.owner_mode === 'AI') {
            setOwnerMode(data.owner_mode);
          }
          setIncidentBanner(extractBannerText(data.incident_banner));

          const mapped = (data.messages || [])
            .map(mapCapyMessage)
            .filter((m): m is ChatMessage => m !== null);
          mergeMessages(mapped, true);

          if (opts?.customName || opts?.customEmail) {
            setContactsSent(true);
          }

          connectCentrifuge(
            data.conversation_id,
            data.session_token,
            data.realtime?.ws_url,
            data.realtime?.token,
          );
          return { cid: data.conversation_id, tok: data.session_token };
        } catch {
          return null;
        } finally {
          sessionPromiseRef.current = null;
        }
      })();

      if (!opts?.customName && !opts?.customEmail) {
        sessionPromiseRef.current = run;
      }
      return run;
    },
    [connectCentrifuge, getIdentityToken, mergeMessages],
  );

  const pollMessages = useCallback(async () => {
    if (!conversationId || !sessionToken) return;
    try {
      const res = await fetch(`${CAPYOPS_BASE}/public/chat/sessions/${conversationId}/messages`, {
        headers: { 'X-Chat-Session': sessionToken },
      });
      if (res.status === 401) {
        removeStorage(CID_STORAGE);
        removeStorage(TOK_STORAGE);
        await startOrResumeSession();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { owner_mode?: string; messages?: CapyOpsMessageDto[] };
      if (data.owner_mode === 'HUMAN' || data.owner_mode === 'AI') {
        setOwnerMode(data.owner_mode);
      }
      const mapped = (data.messages || [])
        .map(mapCapyMessage)
        .filter((m): m is ChatMessage => m !== null);
      mergeMessages(mapped, true);
    } catch {
      /* transient error */
    }
  }, [conversationId, sessionToken, mergeMessages, startOrResumeSession]);

  // Initial listeners, ?chat=1, cookie consent, and resume prior active conversation
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('chat') === '1') {
      setOpen(true);
    }
    const onOpenEvent = () => setOpen(true);
    window.addEventListener('vh:open-support-chat', onOpenEvent);

    setConsentPending(getStoredCookieConsent() === null);
    const onConsent = () => setConsentPending(false);
    window.addEventListener('vh:cookie-consent-changed', onConsent);

    if (readStorage(CID_STORAGE) && readStorage(TOK_STORAGE)) {
      void startOrResumeSession();
    }

    return () => {
      window.removeEventListener('vh:open-support-chat', onOpenEvent);
      window.removeEventListener('vh:cookie-consent-changed', onConsent);
      if (centrifugeRef.current) {
        try {
          centrifugeRef.current.disconnect();
        } catch {
          /* ignore */
        }
        centrifugeRef.current = null;
      }
    };
  }, [startOrResumeSession]);

  // Open panel -> start/resume session and focus input
  useEffect(() => {
    if (open) {
      if (!conversationId || !sessionToken) {
        void startOrResumeSession();
      } else {
        markSeen(messages);
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open, conversationId, sessionToken, startOrResumeSession, markSeen, messages]);

  // Upgrade session with identity_token when user logs in
  useEffect(() => {
    const currentUid = user?.id || null;
    if (currentUid && currentUid !== prevUserIdRef.current && conversationId) {
      void startOrResumeSession();
    }
    prevUserIdRef.current = currentUid;
  }, [user?.id, conversationId, startOrResumeSession]);

  // Fallback polling while session is active
  useEffect(() => {
    if (!conversationId || !sessionToken) return;
    const timer = setInterval(() => void pollMessages(), open ? POLL_OPEN_MS : POLL_CLOSED_MS);
    return () => clearInterval(timer);
  }, [conversationId, sessionToken, open, pollMessages]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, open]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError('');
    try {
      const trimmedName = name.trim();
      const trimmedEmail = email.trim();
      let cid = conversationId;
      let tok = sessionToken;

      if (!cid || !tok || (!user && !contactsSent && (trimmedName || trimmedEmail))) {
        const sess = await startOrResumeSession({
          customName: !user ? trimmedName : undefined,
          customEmail: !user ? trimmedEmail : undefined,
        });
        if (!sess) {
          throw new Error('Не удалось подключиться к чату поддержки');
        }
        cid = sess.cid;
        tok = sess.tok;
      }

      let res = await fetch(`${CAPYOPS_BASE}/public/chat/sessions/${cid}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Chat-Session': tok,
        },
        body: JSON.stringify({ body }),
      });

      if (res.status === 401) {
        removeStorage(CID_STORAGE);
        removeStorage(TOK_STORAGE);
        const sess = await startOrResumeSession({
          customName: !user ? trimmedName : undefined,
          customEmail: !user ? trimmedEmail : undefined,
        });
        if (!sess) {
          throw new Error('Сессия чата истекла - обновите страницу');
        }
        res = await fetch(`${CAPYOPS_BASE}/public/chat/sessions/${sess.cid}/messages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Chat-Session': sess.tok,
          },
          body: JSON.stringify({ body }),
        });
      }

      if (!res.ok) {
        throw new Error('Не удалось отправить сообщение');
      }

      const created = (await res.json()) as CapyOpsMessageDto;
      const mapped = mapCapyMessage(created);
      if (mapped) {
        mergeMessages([mapped], false);
        writeStorage(SEEN_STORAGE, mapped.id);
      }
      setText('');
      setContactsSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отправить сообщение');
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  if (!CAPYOPS_BASE) return null;

  const hideLauncher = Boolean(
    pathname && HIDDEN_PATH_PREFIXES.some((p) => pathname.startsWith(p) && pathname !== '/projects/new'),
  );
  if ((hideLauncher || consentPending) && !open) return null;

  const askContacts = !user && !contactsSent && messages.length === 0;
  const headerSub =
    statusLabel ||
    (ticketCode
      ? `${ticketCode} - ${ownerMode === 'HUMAN' ? 'Подключился оператор' : 'Отвечает ИИ-ассистент'}`
      : 'ИИ-ассистент и команда поддержки');

  return (
    <>
      {/* Launcher */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Закрыть чат поддержки' : 'Открыть чат поддержки'}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-gradient-to-br from-emerald-400 to-green-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-500/30 transition-transform hover:scale-105 focus:outline-none focus:ring-2 focus:ring-emerald-300"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
        <span className="hidden sm:inline">{open ? 'Закрыть' : 'Поддержка'}</span>
        {!open && unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-xs font-bold text-white">
            {unread}
          </span>
        )}
      </button>

      {/* Panel */}
      {open && (
        <div
          role="dialog"
          aria-label="Чат поддержки VibeHosting"
          className="fixed bottom-20 right-5 z-40 flex h-[520px] max-h-[75vh] w-[360px] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl dark:border-gray-700 dark:bg-gray-900"
        >
          <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 dark:border-gray-800 dark:bg-gray-800/60">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-green-500 text-white">
                <MessageCircle className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-gray-900 dark:text-white">Поддержка VibeHosting</div>
                <div className="truncate text-xs text-gray-500 dark:text-gray-400">{headerSub}</div>
              </div>
            </div>
          </div>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {incidentBanner && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                Внимание: {incidentBanner}
              </div>
            )}
            {messages.length === 0 && (
              <div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                Привет! Напишите, с чем помочь: деплой, домены, оплата, ошибки на сайте. Ответим прямо здесь.
              </div>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.sender === 'USER' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                    m.sender === 'USER'
                      ? 'rounded-br-md bg-emerald-600 text-white'
                      : 'rounded-bl-md bg-gray-100 text-gray-900 dark:bg-gray-800 dark:text-gray-100'
                  }`}
                >
                  {m.sender === 'AGENT' && (
                    <div className="mb-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {m.senderRole === 'human' ? 'Оператор' : 'Поддержка'}
                    </div>
                  )}
                  <div className="whitespace-pre-wrap break-words">{m.text}</div>
                  {m.createdAt && (
                    <div className={`mt-1 text-[10px] ${m.sender === 'USER' ? 'text-emerald-100' : 'text-gray-400'}`}>
                      {formatTime(m.createdAt)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-gray-100 p-3 dark:border-gray-800">
            {askContacts && (
              <div className="mb-2 grid grid-cols-2 gap-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Имя"
                  maxLength={80}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                />
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email для ответа"
                  type="email"
                  maxLength={254}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400 dark:border-gray-700 dark:bg-gray-900 dark:text-white"
                />
              </div>
            )}
            {error && (
              <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-950 dark:text-red-400">
                {error}
              </div>
            )}
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Ваше сообщение..."
                rows={2}
                maxLength={2000}
                className="max-h-32 flex-1 resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 dark:border-gray-700 dark:bg-gray-900 dark:text-white dark:focus:ring-emerald-900"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={sending || !text.trim()}
                aria-label="Отправить"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </button>
            </div>
            <div className="mt-2 text-center text-[11px] text-gray-400">
              Enter - отправить, Shift+Enter - новая строка
            </div>
          </div>
        </div>
      )}
    </>
  );
}
