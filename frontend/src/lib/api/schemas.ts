/**
 * Runtime-схемы для критичных API-ответов VibeHosting.
 *
 * Назначение: ловить type-drift между фронтом и бэком — если backend изменит
 * контракт (переименует/удалит поле), фронт мгновенно получит понятную ошибку
 * в console + Toast, а не silent `undefined` где-то в JSX.
 *
 * Используется в lib/api.ts через api.fetch<T>(path, opts, schema?).
 *
 * Стратегия: НЕ строгий (strip unknown keys), чтобы добавление новых полей
 * на бэке не ломало фронт.
 */
import { z } from 'zod';

// === Базовые типы ===
export const PlanSchema = z.enum(['FREE', 'PRO']);

export const UserSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  phone: z.string().nullable().optional(),
  plan: PlanSchema,
  isAdmin: z.boolean().optional(),
  storageUsed: z.number(),
  storageLimit: z.number(),
  aiCredits: z.number().optional(),
  emailVerified: z.boolean().optional(),
  avatarUrl: z.string().nullable().optional(),
  createdAt: z.string(),
}).passthrough();
export type UserSchemaType = z.infer<typeof UserSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  status: z.string(),
  isPublic: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  fileCount: z.number().optional(),
  sizeBytes: z.union([z.number(), z.string()]).optional(),
  currentVersion: z.number().optional(),
  userId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional(),
}).passthrough();

export const ProjectListSchema = z.array(ProjectSchema);

// === Referral ===
export const ReferralRowSchema = z.object({
  id: z.string(),
  earnedAiCredits: z.number(),
  createdAt: z.string(),
  referredUser: z.object({
    email: z.string(),
    plan: z.string(),
    createdAt: z.string(),
  }),
});

export const ReferralResponseSchema = z.object({
  code: z.string(),
  link: z.string(),
  referrals: z.array(ReferralRowSchema),
  stats: z.object({
    totalReferrals: z.number(),
    paidReferrals: z.number(),
    earnedAiCredits: z.number(),
  }),
  reward: z.object({
    proAiCreditsPerMonth: z.number(),
    refereeSignupBonus: z.number(),
  }),
});
export type ReferralResponseType = z.infer<typeof ReferralResponseSchema>;

// === Helper: validate-or-warn ===
/**
 * Парсит и валидирует API-ответ. При несовпадении контракта — логирует подробно
 * в console.error и кидает Error с информацией о пути и ожидаемом типе,
 * чтобы catch'ы выше показали юзеру осмысленный Toast.
 *
 * НЕ кидает в production-режиме без NEXT_PUBLIC_API_SCHEMA_STRICT=1 — вместо
 * этого пропускает данные (silent warn), чтобы один неудачный response от
 * бэкенда не положил весь UI. Поведение настраиваемо.
 */
export function parseApiResponse<T>(
  schema: z.ZodType<T>,
  data: unknown,
  endpoint: string,
): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;

  const issues = result.error.issues
    .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
    .join('; ');
  const msg = `API contract drift at ${endpoint}: ${issues}`;
  // eslint-disable-next-line no-console
  console.error(msg, { received: data, issues: result.error.issues });

  const strict = typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_SCHEMA_STRICT === '1';
  if (strict) throw new Error(msg);

  // Прод-режим: возвращаем данные как T (best-effort) — пусть лучше UI покажет
  // частичные данные, чем полностью сломается.
  return data as T;
}
