/** Время Казахстана: с 1 марта 2024 года вся страна живёт по UTC+5. */
export const KZ_OFFSET_MS = 5 * 60 * 60 * 1000;

/** Сегодняшняя дата в Казахстане как Date в полночь UTC (так Prisma хранит поля @db.Date). */
export function kzToday(now = new Date()): Date {
  const local = new Date(now.getTime() + KZ_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000);
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60_000);
}

export function dateFromIso(s: string): Date {
  return new Date(`${s}T00:00:00.000Z`);
}

export function isoDate(d: Date | null | undefined): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

export function nightsBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}
