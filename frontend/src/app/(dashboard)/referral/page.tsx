'use client';

import { useEffect, useState } from 'react';
import { Loader2, Copy, Check, Users, Sparkles, Gift } from 'lucide-react';
import { api } from '@/lib/api';
import { showToast } from '@/lib/toast';

interface ReferralRow {
  id: string;
  earnedAiCredits: number;
  createdAt: string;
  referredUser: { email: string; plan: string; createdAt: string };
}

interface ReferralData {
  code: string;
  link: string;
  referrals: ReferralRow[];
  stats: { totalReferrals: number; paidReferrals: number; earnedAiCredits: number };
  reward: { proAiCreditsPerMonth: number; refereeSignupBonus: number };
}

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!domain) return email;
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'*'.repeat(Math.max(2, name.length - 2))}@${domain}`;
}

export default function ReferralPage() {
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    api
      .getReferral()
      .then(setData)
      .catch((err) => {
        showToast('Не удалось загрузить реферальные данные', 'error');
        console.error(err);
      })
      .finally(() => setLoading(false));
  }, []);

  const copy = async (text: string, kind: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'link') {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 1500);
      } else {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 1500);
      }
    } catch {
      showToast('Скопировать не получилось — выдели вручную', 'info');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <Loader2 className="w-6 h-6 text-emerald-500 animate-spin" />
      </div>
    );
  }
  if (!data) return null;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <Gift className="w-6 h-6 text-emerald-500" />
          Реферальная программа
        </h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          Приведи друга — получи {data.reward.proAiCreditsPerMonth} AI-credits за каждый месяц
          его PRO-подписки. Он на старте получает +{data.reward.refereeSignupBonus} AI-credits.
        </p>
      </div>

      <div className="grid sm:grid-cols-3 gap-4 mb-8">
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <Users className="w-4 h-4" /> Приглашено всего
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.stats.totalReferrals}
          </div>
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <Sparkles className="w-4 h-4 text-emerald-500" /> С PRO-подпиской
          </div>
          <div className="mt-2 text-3xl font-bold text-emerald-700 dark:text-emerald-300">
            {data.stats.paidReferrals}
          </div>
        </div>
        <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <Gift className="w-4 h-4 text-emerald-500" /> Заработано AI-credits
          </div>
          <div className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
            {data.stats.earnedAiCredits}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-6 mb-8">
        <div className="text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
          Реферальная ссылка
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            readOnly
            value={data.link}
            onClick={(e) => (e.target as HTMLInputElement).select()}
            className="flex-1 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 font-mono"
          />
          <button
            onClick={() => copy(data.link, 'link')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800 transition-colors"
          >
            {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copiedLink ? 'Скопировано' : 'Скопировать'}
          </button>
        </div>
        <div className="mt-4 text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
          Короткий код
        </div>
        <div className="flex items-center gap-2">
          <code className="px-3 py-1.5 rounded bg-gray-100 dark:bg-gray-800 text-base font-bold font-mono text-emerald-700 dark:text-emerald-300">
            {data.code}
          </code>
          <button
            onClick={() => copy(data.code, 'code')}
            className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-emerald-700 transition-colors"
          >
            {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copiedCode ? 'Готово' : 'Скопировать код'}
          </button>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">
          Кого ты пригласил
        </h2>
        {data.referrals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 py-12 text-center">
            <Users className="w-10 h-10 text-gray-300 dark:text-gray-700 mx-auto mb-3" />
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Пока никого. Поделись ссылкой выше — например, в чате с друзьями или в соцсетях.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800 text-xs uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-4 py-2 text-left">Email</th>
                  <th className="px-4 py-2 text-left">План</th>
                  <th className="px-4 py-2 text-left">Дата</th>
                  <th className="px-4 py-2 text-right">AI-credits</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {data.referrals.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 font-mono text-xs text-gray-700 dark:text-gray-300">
                      {maskEmail(r.referredUser.email)}
                    </td>
                    <td className="px-4 py-2">
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          r.referredUser.plan === 'PRO'
                            ? 'bg-gradient-to-r from-emerald-500 to-green-500 text-white'
                            : 'bg-gray-100 dark:bg-gray-700 text-gray-500'
                        }`}
                      >
                        {r.referredUser.plan}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-xs text-gray-500">
                      {new Date(r.createdAt).toLocaleDateString('ru-RU')}
                    </td>
                    <td className="px-4 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                      +{r.earnedAiCredits}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
