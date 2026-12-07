import Link from 'next/link';
import { Zap } from 'lucide-react';

export default function InfoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="max-w-3xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 to-green-500 flex items-center justify-center">
              <Zap className="w-4 h-4 text-white" />
            </div>
            <span className="text-sm font-bold text-gray-900 dark:text-white">
              Vibe<span className="text-emerald-500">Hosting</span>
            </span>
          </Link>
          <nav className="hidden sm:flex items-center gap-4 text-sm text-gray-600 dark:text-gray-400">
            <Link href="/pricing" className="hover:text-emerald-600">Тарифы</Link>
            <Link href="/faq" className="hover:text-emerald-600">FAQ</Link>
            <Link href="/contacts" className="hover:text-emerald-600">Контакты</Link>
            <Link href="/login" className="hover:text-emerald-600">Войти</Link>
          </nav>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-6 py-10">{children}</main>
    </div>
  );
}
