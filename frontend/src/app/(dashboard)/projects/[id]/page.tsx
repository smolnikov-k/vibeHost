'use client';

import { Suspense, useEffect, useState, useCallback } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2, Sparkles, SearchCheck, Layers } from 'lucide-react';
import Link from 'next/link';
import { api, type Project, type Deployment } from '@/lib/api';
import { showToast } from '@/lib/toast';
import { ProjectHeader } from './components/ProjectHeader';
import { DeployUploader } from './components/DeployUploader';
import { DeploymentHistory } from './components/DeploymentHistory';
import { VersionHistory } from './components/VersionHistory';
import { FileNavigator } from './components/FileNavigator';
import { ProjectSettings } from './components/ProjectSettings';
import { DangerZone } from './components/DangerZone';
import { AmeliStudio } from './components/AmeliStudio';
import { SeoAuditPanel } from './components/SeoAuditPanel';

function ProjectPageContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  const initialTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<'overview' | 'ameli' | 'seo'>(
    initialTab === 'ameli' || initialTab === 'seo' ? initialTab : 'overview'
  );

  const [project, setProject] = useState<Project | null>(null);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadProject = useCallback(async () => {
    try {
      const p = await api.getProject(id);
      setProject(p);
    } catch {
      setError('Не удалось загрузить проект');
      showToast('Не удалось загрузить проект', 'error');
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadDeployments = useCallback(async () => {
    try {
      const data = await api.getDeployments(id);
      setDeployments(data);
    } catch {
      showToast('Не удалось загрузить историю деплоев', 'error');
    }
  }, [id]);

  const reload = useCallback(async () => {
    await Promise.all([loadProject(), loadDeployments()]);
  }, [loadProject, loadDeployments]);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleDeployUpdate = useCallback(
    (deploymentId: string, data: { status: string; errorMessage?: string | null }) => {
      setDeployments((prev) =>
        prev.map((d) =>
          d.id === deploymentId
            ? { ...d, status: data.status as Deployment['status'], errorMessage: data.errorMessage || null }
            : d
        )
      );
      if (data.status === 'LIVE') loadProject();
    },
    [loadProject]
  );

  const handleRollback = useCallback(
    async (version: number) => {
      setError('');
      try {
        await api.rollback(id, version);
        await reload();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Ошибка отката');
      }
    },
    [id, reload]
  );


  const handleAutoFix = useCallback(async (deploymentId: string) => {
    try {
      await api.autoFixDeployWithAmeli(id, deploymentId);
      setActiveTab('ameli');
      showToast('Ameli начала исправлять архив', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось запустить автоисправление', 'error');
    }
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="text-center py-20">
        <p className="text-gray-500 dark:text-gray-400 text-sm">{error || 'Проект не найден'}</p>
        <Link href="/projects" className="text-sm text-emerald-600 hover:text-emerald-700 mt-2 inline-block">
          Назад к проектам
        </Link>
      </div>
    );
  }

  return (
    <div>
      <Link
        href="/projects"
        className="inline-flex items-center gap-1 text-sm text-gray-500 dark:text-gray-400 hover:text-emerald-600 transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Мои проекты
      </Link>

      <ProjectHeader project={project} projectId={id} />

      <div className="flex flex-wrap items-center gap-2 mb-6 border-b border-gray-200 dark:border-gray-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'overview'
              ? 'bg-emerald-600 text-white'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          <Layers className="w-4 h-4" />
          Обзор и деплой
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ameli')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'ameli'
              ? 'bg-emerald-600 text-white'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          Редактор Ameli
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('seo')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors ${
            activeTab === 'seo'
              ? 'bg-emerald-600 text-white'
              : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
          }`}
        >
          <SearchCheck className="w-4 h-4" />
          SEO-аудит
        </button>
      </div>

      {activeTab === 'ameli' && (
        <AmeliStudio projectId={id} onPublished={reload} />
      )}

      {activeTab === 'seo' && (
        <SeoAuditPanel projectId={id} onStartAutoFix={() => setActiveTab('ameli')} />
      )}

      {activeTab === 'overview' && (
        <>

      <DeployUploader
        projectId={id}
        onDeployUpdate={handleDeployUpdate}
        onReload={reload}
        error={error}
        setError={setError}
      />

      <DeploymentHistory deployments={deployments} onRollback={handleRollback} onAutoFix={handleAutoFix} />

      <VersionHistory projectId={id} onRollback={handleRollback} />

      {project.status === 'LIVE' && <FileNavigator projectId={id} />}

      <ProjectSettings
        key={project.updatedAt}
        project={project}
        projectId={id}
        onReload={reload}
        setError={setError}
      />

      <DangerZone
        projectId={id}
        projectSlug={project.slug}
        projectVersion={project.currentVersion}
        isLive={project.status === 'LIVE'}
        setError={setError}
      />
        </>
      )}
    </div>
  );
}

export default function ProjectPage() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 text-emerald-500 animate-spin" /></div>}>
      <ProjectPageContent />
    </Suspense>
  );
}
