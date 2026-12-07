'use client';

import { useEffect, useState, useCallback } from 'react';
import { Loader2, ExternalLink, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

const sslColors: Record<string, string> = {
  ACTIVE: 'bg-emerald-500/20 text-emerald-400',
  PENDING: 'bg-amber-500/20 text-amber-400',
  PROVISIONING: 'bg-blue-500/20 text-blue-400',
  FAILED: 'bg-red-500/20 text-red-400',
  EXPIRED: 'bg-red-500/20 text-red-400',
};

export default function AdminDomainsPage() {
  const [domains, setDomains] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; hostname: string } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api.getAdminDomains()
      .then((data) => setDomains(data.domains || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleRecheck = async (d: any) => {
    setActing(d.id);
    setNotice(null);
    try {
      const res = await api.recheckAdminDomain(d.id, d.sslStatus === 'ACTIVE');
      setNotice(`${d.hostname}: ${res.message}`);
      load();
    } catch (e: any) {
      setNotice(`${d.hostname}: ${e?.message || 'Ошибка проверки'}`);
    } finally {
      setActing(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setActing(deleteTarget.id);
    try {
      await api.deleteAdminDomain(deleteTarget.id);
      setNotice(`Домен ${deleteTarget.hostname} удалён`);
      setDeleteTarget(null);
      load();
    } catch { /* ignore */ }
    setActing(null);
  };

  function formatDate(d: string) {
    return new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-6">Домены ({domains.length})</h1>

      {notice && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-200">
          {notice}
        </div>
      )}

      <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th className="px-4 py-3 text-left font-medium">Hostname</th>
              <th className="px-4 py-3 text-left font-medium">Проект</th>
              <th className="px-4 py-3 text-left font-medium">Владелец</th>
              <th className="px-4 py-3 text-center font-medium">Verified</th>
              <th className="px-4 py-3 text-center font-medium">SSL</th>
              <th className="px-4 py-3 text-right font-medium">Создан</th>
              <th className="px-4 py-3 text-right font-medium">Действия</th>
            </tr>
          </thead>
          <tbody>
            {domains.map((d) => (
              <tr key={d.id} className="border-b border-gray-700/50 hover:bg-gray-700/30 transition-colors">
                <td className="px-4 py-3">
                  <a
                    href={`https://${d.hostname}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    {d.hostname} <ExternalLink className="w-3 h-3" />
                  </a>
                </td>
                <td className="px-4 py-3 text-gray-300">
                  {d.project?.slug || '---'}
                  {d.project?.title && <span className="text-gray-500 ml-1">({d.project.title})</span>}
                </td>
                <td className="px-4 py-3 text-xs text-gray-400">{d.user?.email || '---'}</td>
                <td className="px-4 py-3 text-center">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                    d.verified ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400'
                  }`}>
                    {d.verified ? 'Yes' : 'No'}
                  </span>
                </td>
                <td className="px-4 py-3 text-center">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${sslColors[d.sslStatus] || 'bg-gray-700 text-gray-400'}`}>
                    {d.sslStatus}
                  </span>
                </td>
                <td className="px-4 py-3 text-right text-gray-500">{formatDate(d.createdAt)}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => handleRecheck(d)}
                      disabled={acting === d.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gray-700 text-gray-200 text-xs hover:bg-gray-600 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${acting === d.id ? 'animate-spin' : ''}`} />
                      DNS/SSL
                    </button>
                    <button
                      onClick={() => setDeleteTarget({ id: d.id, hostname: d.hostname })}
                      disabled={acting === d.id}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-gray-700/50 disabled:opacity-50"
                      title="Удалить домен"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {domains.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-500">Нет доменов</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        title="Удалить домен"
        message={`Удалить домен ${deleteTarget?.hostname || ''} и отключить SSL/Nginx конфигурацию?`}
        confirmLabel="Удалить"
        variant="danger"
        loading={acting === deleteTarget?.id}
      />
    </div>
  );
}
