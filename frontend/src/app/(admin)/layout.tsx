'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AuthProvider, useAuth } from '@/lib/auth';
import { Zap, Shield, Users, FolderOpen, BarChart3, LogOut, Loader2, AlertTriangle, FileText, CreditCard, Globe, Upload, ClipboardList, Database, Inbox, Gift, Mail } from 'lucide-react';

function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push('/login');
      } else if (!user.isAdmin) {
        router.push('/projects');
      } else {
        setChecked(true);
      }
    }
  }, [loading, user, router]);

  if (loading || !checked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-900">
        <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-900 text-gray-100">
      <header className="bg-gray-800 border-b border-gray-700 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/admin" className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 to-green-500 flex items-center justify-center">
                <Zap className="w-4 h-4 text-white" />
              </div>
              <span className="text-sm font-bold">
                Vibe<span className="text-emerald-400">Admin</span>
              </span>
            </Link>
            <Shield className="w-4 h-4 text-amber-400" />
          </div>

          <nav className="flex items-center gap-1 overflow-x-auto max-w-[70vw]">
            <Link href="/admin" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <BarChart3 className="w-4 h-4" />
              <span className="hidden sm:inline">Дашборд</span>
            </Link>
            <Link href="/admin/users" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <Users className="w-4 h-4" />
              <span className="hidden sm:inline">Юзеры</span>
            </Link>
            <Link href="/admin/projects" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <FolderOpen className="w-4 h-4" />
              <span className="hidden sm:inline">Проекты</span>
            </Link>
            <Link href="/admin/blog" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <FileText className="w-4 h-4" />
              <span className="hidden sm:inline">Блог</span>
            </Link>
            <Link href="/admin/billing" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <CreditCard className="w-4 h-4" />
              <span className="hidden sm:inline">Биллинг</span>
            </Link>
            <Link href="/admin/domains" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <Globe className="w-4 h-4" />
              <span className="hidden sm:inline">Домены</span>
            </Link>
            <Link href="/admin/deployments" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <Upload className="w-4 h-4" />
              <span className="hidden sm:inline">Деплои</span>
            </Link>
            <Link href="/admin/reports" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-amber-400 hover:bg-gray-700/50 transition-colors">
              <AlertTriangle className="w-4 h-4" />
              <span className="hidden sm:inline">Жалобы</span>
            </Link>
            <Link href="/admin/audit-log" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors">
              <ClipboardList className="w-4 h-4" />
              <span className="hidden sm:inline">Аудит</span>
            </Link>
            <Link href="/admin/forms" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors shrink-0">
              <Inbox className="w-4 h-4" />
              <span className="hidden sm:inline">Формы</span>
            </Link>
            <Link href="/admin/referrals" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors shrink-0">
              <Gift className="w-4 h-4" />
              <span className="hidden sm:inline">Рефералы</span>
            </Link>
            <Link href="/admin/emails" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors shrink-0">
              <Mail className="w-4 h-4" />
              <span className="hidden sm:inline">Письма</span>
            </Link>
            <Link href="/admin/backups" className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm text-gray-400 hover:text-emerald-400 hover:bg-gray-700/50 transition-colors shrink-0">
              <Database className="w-4 h-4" />
              <span className="hidden sm:inline">Бэкапы</span>
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link href="/projects" className="text-xs text-gray-500 hover:text-gray-300 transition-colors">
              ← Dashboard
            </Link>
            <button onClick={() => { logout(); router.push('/'); }} className="text-gray-500 hover:text-red-400 transition-colors">
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8">
        {children}
      </main>
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AdminShell>{children}</AdminShell>
    </AuthProvider>
  );
}
