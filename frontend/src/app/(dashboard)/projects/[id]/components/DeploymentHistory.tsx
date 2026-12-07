'use client';

import { Clock, RotateCcw, Sparkles } from 'lucide-react';
import { formatBytes } from '@/lib/utils';
import { formatDate, statusColors, type Deployment } from './shared';

interface DeploymentHistoryProps {
  deployments: Deployment[];
  onRollback: (version: number) => Promise<void>;
  onAutoFix?: (deploymentId: string) => Promise<void>;
}

export function DeploymentHistory({ deployments, onRollback, onAutoFix }: DeploymentHistoryProps) {
  return (
    <div className="mt-6 bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm p-6">
      <h2 className="text-base font-semibold text-gray-900 dark:text-white mb-4 flex items-center gap-2">
        <Clock className="w-4 h-4 text-emerald-500" />
        История деплоев
      </h2>

      {deployments.length === 0 ? (
        <p className="text-sm text-gray-400 py-4 text-center">Нет деплоев</p>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto">
          {deployments.map((dep) => (
            <div
              key={dep.id}
              className="flex items-center justify-between gap-3 p-3 rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-100 dark:border-gray-700"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-gray-900 dark:text-white">v{dep.version}</span>
                  <span className={`text-xs px-1.5 py-0.5 rounded ${statusColors[dep.status] || ''}`}>
                    {dep.status}
                  </span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  {formatDate(dep.createdAt)} &middot; {formatBytes(Number(dep.sizeBytes))}
                </p>
                {dep.errorMessage && (
                  <p className="text-xs text-red-500 mt-0.5">{dep.errorMessage}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {dep.status === 'FAILED' && dep.canAutoFix && onAutoFix && (
                  <button
                    onClick={() => void onAutoFix(dep.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                  >
                    <Sparkles className="w-3 h-3" />
                    Починить архив с Ameli
                  </button>
                )}

                {dep.status === 'SUPERSEDED' && (
                  <button
                    onClick={() => onRollback(dep.version)}
                    className="text-xs text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Откатить
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
