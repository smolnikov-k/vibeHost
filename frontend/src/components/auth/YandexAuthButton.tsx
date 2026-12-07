'use client';

import { useEffect, useState } from 'react';

interface YandexAuthButtonProps {
  label?: string;
  next?: string;
  refCode?: string;
}

export function YandexAuthButton({
  label = 'Войти с Яндекс ID',
  next = '/projects',
  refCode,
}: YandexAuthButtonProps) {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/providers', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { yandex?: boolean } | null) => {
        if (active && data && data.yandex === false) {
          setEnabled(false);
        }
      })
      .catch(() => {
        // Keep visible by default on transient network error
      });
    return () => {
      active = false;
    };
  }, []);

  if (!enabled) return null;

  const params = new URLSearchParams();
  if (next && next.startsWith('/') && !next.startsWith('//')) {
    params.set('next', next);
  }
  if (refCode) {
    params.set('ref', refCode);
  }
  const href = `/api/auth/yandex${params.toString() ? `?${params.toString()}` : ''}`;

  return (
    <div className="mb-5">
      <a
        href={href}
        className="w-full py-2.5 px-4 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700/60 text-gray-900 dark:text-white font-medium text-sm transition-colors flex items-center justify-center gap-2.5 shadow-xs"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
          <circle cx="12" cy="12" r="12" fill="#FC3F1D" />
          <path
            d="M13.32 17.6h1.93V6.4h-2.82c-2.8 0-4.27 1.44-4.27 3.55 0 1.67.8 2.66 2.27 3.53l-2.5 4.12h2.08l2.74-4.63-.9-.6c-1.1-.74-1.64-1.36-1.64-2.52 0-1.15.81-1.93 2.23-1.93h.88v9.68z"
            fill="#FFFFFF"
          />
        </svg>
        <span>{label}</span>
      </a>
      <div className="relative my-5">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <div className="w-full border-t border-gray-200 dark:border-gray-700" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="bg-white dark:bg-gray-800 px-3 text-gray-400 dark:text-gray-500">
            или по почте
          </span>
        </div>
      </div>
    </div>
  );
}
