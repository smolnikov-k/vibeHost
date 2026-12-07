'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Inbox, Loader2, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

function formatDateTime(d: string) {
  return new Date(d).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminFormsPage() {
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async (p = page, q = query) => {
    setLoading(true);
    try {
      const data = await api.getAdminForms(p, q.trim() || undefined);
      setSubmissions(data.submissions || []);
      setTotalPages(data.pagination?.totalPages || 1);
      setTotal(data.pagination?.total || 0);
    } catch { /* ignore */ }
    setLoading(false);
  }, [page, query]);

  useEffect(() => {
    load(page, query);
  }, [page]);

  const handleSearch = () => {
    setPage(1);
    load(1, query);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api.deleteAdminForm(deleteId);
      setDeleteId(null);
      await load(page, query);
    } catch { /* ignore */ }
    setDeleting(false);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Inbox className="w-6 h-6 text-emerald-400" />
          Заявки с форм ({total})
        </h1>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Проект, slug, email или форма..."
              className="pl-9 pr-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-sm text-gray-200 focus:border-emerald-500 outline-none w-64"
            />
          </div>
          <button
            onClick={handleSearch}
            className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500"
          >
            Найти
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
        </div>
      ) : submissions.length === 0 ? (
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-10 text-center text-gray-500">
          Заявок не найдено
        </div>
      ) : (
        <div className="space-y-3">
          {submissions.map((s) => (
            <div key={s.id} className="bg-gray-800 rounded-xl border border-gray-700 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link href={`/admin/projects/${s.project?.id || s.projectId}`} className="text-emerald-400 hover:underline font-medium">
                      {s.project?.title || s.project?.slug || s.projectId}
                    </Link>
                    {s.project?.slug && <span className="text-xs font-mono text-gray-500">({s.project.slug})</span>}
                    {s.formName && <span className="px-2 py-0.5 rounded bg-gray-700 text-xs text-gray-300">{s.formName}</span>}
                    {s.sentToTg && <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-xs">TG</span>}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {s.project?.user?.email || '---'} - IP: {s.ip || '---'} - {formatDateTime(s.createdAt)}
                  </div>
                </div>
                <button
                  onClick={() => setDeleteId(s.id)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-gray-700/50"
                  title="Удалить заявку"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <pre className="p-3 rounded-lg bg-gray-900 text-xs text-gray-200 overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(s.data, null, 2)}
              </pre>
            </div>
          ))}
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

      <ConfirmDialog
        isOpen={deleteId !== null}
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        title="Удалить заявку"
        message="Заявка будет безвозвратно удалена из базы."
        confirmLabel="Удалить"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
