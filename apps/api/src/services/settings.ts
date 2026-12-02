import { prisma } from '../db.js';

/** Настройки платформы (docs/database.md, таблица settings). Значения в базе перекрывают значения по умолчанию. */
export const defaultSettings = {
  fee_rate: 0.04,
  operator_response_minutes: 30,
  payment_timeout_minutes: 15,
  low_seats_threshold: 3,
  /** on_confirm — выплата оператору сразу, как деньги поступили платформе (решение 2 декабря 2026). */
  payout_rule: 'on_confirm' as 'on_confirm' | 'after_departure',
  insurance_warning_days: 14,
  chat_attachment_retention_days: 90,
  new_seller_min_completed: 5,
  max_travelers: 6,
};

export type Settings = typeof defaultSettings;
export type SettingKey = keyof Settings;

let cache: { at: number; value: Settings } | null = null;
const TTL_MS = 30_000;

export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const rows = await prisma.setting.findMany();
  const value = { ...defaultSettings };
  for (const r of rows) {
    if (r.key in value) (value as Record<string, unknown>)[r.key] = r.value;
  }
  cache = { at: Date.now(), value };
  return value;
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  for (const [key, value] of Object.entries(patch)) {
    await prisma.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  }
  cache = null;
  return getSettings();
}

export function resetSettingsCache() {
  cache = null;
}
