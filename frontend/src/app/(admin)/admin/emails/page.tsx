'use client';

import { useEffect, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Mail, Search } from 'lucide-react';
import { api } from '@/lib/api';

const statusBadge: Record<string, string> = {
  SENT: 'bg-emerald-500/20 text-emerald-400',
  PENDING: 'bg-amber-500/20 text-amber-400',
  SKIPPED: 'bg-gray-700 text-gray-400',
  FAILED: 'bg-red-500/20 text-red-400',
};

function formatDateTime(d: string | null) {
  if (!d) return '---';
  return new Date(d).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminEmailsPage() {
  const [events, setEvents] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [eventTypes, setEventTypes] = useState<{ eventType: string; count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('');
  const [eventType, setEventType] = useState('');
  const [q, setQ] = useState('');

  const load = useCallback(async (p = page, st = status, et = eventType, qq = q) => {
    setLoading(true);
    try {
      const res = await api.getAdminEmails(p, st || undefined, et || undefined, qq.trim() || undefined);
      setEvents(res.events || []);
      setStats(res.stats || {});
      setEventTypes(res.eventTypes || []);
      setTotalPages(res.pagination?.totalPages || 1);
      setTotal(res.pagination?.total || 0);
    } catch { /* ignore */ }
    setLoading(false);
  }, [page, status, eventType, q]);

  useEffect(() => {
    load(page, status, eventType, q);
  }, [page, status, eventType]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-white flex items-center gap-2 mb-6">
        <Mail className="w-6 h-6 text-emerald-400" />
        Email-события ({total})
      </h1>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Всего</div>
          <div className="text-xl font-bold text-white mt-1">{stats.total ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Отправлено</div>
          <div className="text-xl font-bold text-emerald-400 mt-1">{stats.sent ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Ошибки</div>
          <div className="text-xl font-bold text-red-400 mt-1">{stats.failed ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">В очереди</div>
          <div className="text-xl font-bold text-amber-400 mt-1">{stats.pending ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Пропущено</div>
          <div className="text-xl font-bold text-gray-400 mt-1">{stats.skipped ?? 0}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="relative">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setPage(1);
                load(1, status, eventType, q);
              }
            }}
            placeholder="Email или тип события..."
            className="pl-9 pr-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-200 focus:border-emerald-500 outline-none w-60"
          />
        </div>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-300"
        >
          <option value="">Статус: Все</option>
          <option value="SENT">SENT</option>
          <option value="FAILED">FAILED</option>
          <option value="PENDING">PENDING</option>
          <option value="SKIPPED">SKIPPED</option>
        </select>
        <select
          value={eventType}
          onChange={(e) => { setEventType(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-300"
        >
          <option value="">Тип: Все</option>
          {eventTypes.map((et) => (
            <option key={et.eventType} value={et.eventType}>
              {et.eventType} ({et.count})
            </option>
          ))}
        </select>
        <button
          onClick={() => { setPage(1); load(1, status, eventType, q); }}
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500"
        >
          Найти
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
        </div>
      ) : (
        <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-700 text-gray-400">
                <th className="px-4 py-3 text-left font-medium">Получатель</th>
                <th className="px-4 py-3 text-left font-medium">Событие</th>
                <th className="px-4 py-3 text-center font-medium">Статус</th>
                <th className="px-4 py-3 text-center font-medium">Попытки</th>
                <th className="px-4 py-3 text-left font-medium">Ошибка</th>
                <th className="px-4 py-3 text-right font-medium">Дата</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id} className="border-b border-gray-700/50 hover:bg-gray-700/30">
                  <td className="px-4 py-3 text-gray-200">{ev.recipientEmail}</td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-300">
                    {ev.eventType}
                    <span className="ml-1.5 text-gray-500">({ev.category})</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${statusBadge[ev.status] || 'bg-gray-700 text-gray-400'}`}>
                      {ev.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center text-gray-400">{ev.attempts}</td>
                  <td className="px-4 py-3 text-xs text-red-400 max-w-xs truncate">{ev.lastError || '---'}</td>
                  <td className="px-4 py-3 text-right text-gray-500">{formatDateTime(ev.sentAt || ev.createdAt)}</td>
                </tr>
              ))}
              {events.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-500">Событий не найдено</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-6">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="p-2 rounded-lg bg-gray-800 border border-gray-700 text-gray-400 hover:border-emerald-500 disabled:opacity-30"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm text-gray-500 px-3">{page} / {totalPages}</span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="p-2 rounded-lg bg-gray-800 border border-gray-700 text-gray-400 hover:border-emerald-500 disabled:opacity-30"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
