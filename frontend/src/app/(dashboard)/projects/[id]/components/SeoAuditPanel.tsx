'use client';

import { useEffect, useState, useCallback } from 'react';
import { SearchCheck, Sparkles, Loader2, RefreshCw, AlertTriangle, AlertCircle, Info } from 'lucide-react';
import { api, type SeoAuditResult } from '@/lib/api';
import { showToast } from '@/lib/toast';

interface SeoAuditPanelProps {
  projectId: string;
  onStartAutoFix: () => void;
}

export function SeoAuditPanel({ projectId, onStartAutoFix }: SeoAuditPanelProps) {
  const [audit, setAudit] = useState<SeoAuditResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [fixing, setFixing] = useState(false);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getSeoAudit(projectId);
      setAudit(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось выполнить SEO-аудит', 'error');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleFixAll = async () => {
    setFixing(true);
    try {
      await api.fixSeoWithAmeli(projectId);
      showToast('Ameli начала исправлять SEO-проблемы', 'success');
      onStartAutoFix();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось запустить SEO-исправление', 'error');
    } finally {
      setFixing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (!audit) return null;

  const scoreColor =
    audit.score >= 80
      ? 'text-emerald-600 dark:text-emerald-400'
      : audit.score >= 50
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-red-600 dark:text-red-400';

  const fixableCount = audit.issues.filter((i) => i.autoFixable).length;

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          <div className={`text-4xl font-bold tabular-nums ${scoreColor}`}>
            {audit.score}
            <span className="text-base font-normal text-gray-400">/100</span>
          </div>
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <SearchCheck className="w-4 h-4 text-emerald-500" />
              SEO-аудит сайта
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
              Проверено страниц: {audit.checkedPages} &middot; Критичных: {audit.summary.critical} &middot; Предупреждений: {audit.summary.warning} &middot; В норме: {audit.summary.passed}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAudit()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Перепроверить
          </button>
          {fixableCount > 0 && (
            <button
              type="button"
              onClick={handleFixAll}
              disabled={fixing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              {fixing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              Исправить проблемы с Ameli (1 кр.)
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-6">
        {audit.issues.length === 0 ? (
          <p className="text-sm text-emerald-600 dark:text-emerald-400 text-center py-6">
            Отлично! Замечаний по базовому SEO не найдено.
          </p>
        ) : (
          <div className="space-y-3">
            {audit.issues.map((issue) => (
              <div
                key={issue.id}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-gray-50 dark:bg-gray-800/60 border border-gray-100 dark:border-gray-800"
              >
                {issue.severity === 'critical' ? (
                  <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                ) : issue.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                ) : (
                  <Info className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{issue.title}</span>
                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-gray-200/80 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                      {issue.page}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{issue.detail}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
