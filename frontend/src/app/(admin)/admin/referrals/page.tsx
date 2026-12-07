'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Gift, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function AdminReferralsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getAdminReferrals()
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="w-6 h-6 text-emerald-400 animate-spin" />
      </div>
    );
  }

  const summary = data?.summary || {};
  const codes = data?.codes || [];
  const referrals = data?.referrals || [];
  const payments = data?.payments || [];

  return (
    <div>
      <h1 className="text-2xl font-bold text-white flex items-center gap-2 mb-6">
        <Gift className="w-6 h-6 text-emerald-400" />
        Реферальная программа
      </h1>

      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Коды</div>
          <div className="text-2xl font-bold text-white mt-1">{summary.totalCodes ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Приглашено</div>
          <div className="text-2xl font-bold text-white mt-1">{summary.totalReferrals ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Оплат по реф.</div>
          <div className="text-2xl font-bold text-white mt-1">{summary.totalPayments ?? 0}</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Выручка</div>
          <div className="text-2xl font-bold text-emerald-400 mt-1">{summary.totalRevenueRub ?? 0} ₽</div>
        </div>
        <div className="bg-gray-800 rounded-xl border border-gray-700 p-4">
          <div className="text-xs text-gray-400">Выдано AI-кредитов</div>
          <div className="text-2xl font-bold text-amber-400 mt-1">{summary.totalAiCreditsAwarded ?? 0}</div>
        </div>
      </div>

      <h2 className="text-lg font-semibold text-gray-300 mb-3">Реферальные коды ({codes.length})</h2>
      <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden mb-8">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th className="px-4 py-3 text-left font-medium">Код</th>
              <th className="px-4 py-3 text-left font-medium">Владелец</th>
              <th className="px-4 py-3 text-center font-medium">Тариф</th>
              <th className="px-4 py-3 text-center font-medium">Приглашено</th>
              <th className="px-4 py-3 text-right font-medium">Создан</th>
            </tr>
          </thead>
          <tbody>
            {codes.map((c: any) => (
              <tr key={c.id} className="border-b border-gray-700/50 hover:bg-gray-700/30">
                <td className="px-4 py-3 font-mono text-emerald-400 font-bold">{c.code}</td>
                <td className="px-4 py-3">
                  <Link href={`/admin/users/${c.user?.id}`} className="text-gray-200 hover:underline">
                    {c.user?.email || c.userId}
                  </Link>
                </td>
                <td className="px-4 py-3 text-center text-gray-400">{c.user?.plan || 'FREE'}</td>
                <td className="px-4 py-3 text-center text-white font-medium">{c._count?.referrals ?? 0}</td>
                <td className="px-4 py-3 text-right text-gray-500">{formatDate(c.createdAt)}</td>
              </tr>
            ))}
            {codes.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-500">Реферальных кодов нет</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <h2 className="text-lg font-semibold text-gray-300 mb-3">Приглашённые пользователи ({referrals.length})</h2>
      <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden mb-8">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th className="px-4 py-3 text-left font-medium">Приглашённый</th>
              <th className="px-4 py-3 text-left font-medium">Кто пригласил</th>
              <th className="px-4 py-3 text-left font-medium">Код</th>
              <th className="px-4 py-3 text-center font-medium">Начислено AI</th>
              <th className="px-4 py-3 text-right font-medium">Дата</th>
            </tr>
          </thead>
          <tbody>
            {referrals.map((r: any) => (
              <tr key={r.id} className="border-b border-gray-700/50 hover:bg-gray-700/30">
                <td className="px-4 py-3">
                  <Link href={`/admin/users/${r.referredUser?.id || r.referredUserId}`} className="text-emerald-400 hover:underline">
                    {r.referredUser?.email || r.referredUserId}
                  </Link>
                </td>
                <td className="px-4 py-3 text-gray-300">{r.code?.user?.email || r.referrerId}</td>
                <td className="px-4 py-3 font-mono text-gray-400">{r.code?.code || '---'}</td>
                <td className="px-4 py-3 text-center text-amber-400 font-medium">{r.earnedAiCredits}</td>
                <td className="px-4 py-3 text-right text-gray-500">{formatDate(r.createdAt)}</td>
              </tr>
            ))}
            {referrals.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-500">Приглашений нет</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <h2 className="text-lg font-semibold text-gray-300 mb-3">Начисления ({payments.length})</h2>
      <div className="bg-gray-800 rounded-xl border border-gray-700 overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th className="px-4 py-3 text-left font-medium">Реферер</th>
              <th className="px-4 py-3 text-left font-medium">Реферал</th>
              <th className="px-4 py-3 text-right font-medium">Сумма</th>
              <th className="px-4 py-3 text-right font-medium">AI-кредиты</th>
              <th className="px-4 py-3 text-right font-medium">Дата</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p: any) => (
              <tr key={p.id} className="border-b border-gray-700/50 hover:bg-gray-700/30">
                <td className="px-4 py-3 text-gray-200">{p.referral?.code?.user?.email || '---'}</td>
                <td className="px-4 py-3 text-gray-400">{p.referral?.referredUser?.email || '---'}</td>
                <td className="px-4 py-3 text-right text-emerald-400">{p.amountRub} ₽</td>
                <td className="px-4 py-3 text-right text-amber-400">+{p.aiCredits}</td>
                <td className="px-4 py-3 text-right text-gray-500">{formatDate(p.createdAt)}</td>
              </tr>
            ))}
            {payments.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-500">Начислений нет</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
