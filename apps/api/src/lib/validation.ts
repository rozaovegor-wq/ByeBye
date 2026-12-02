import { z } from 'zod';
import { AppError } from './errors.js';

/** Номер Казахстана: принимаем «700 123 45 67», «+7 700…», «8 700…» и приводим к +77001234567. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  let d = digits;
  if (d.length === 11 && (d.startsWith('7') || d.startsWith('8'))) d = d.slice(1);
  if (d.length !== 10 || !/^7\d{9}$/.test(d)) throw new AppError('PHONE_INVALID');
  return `+7${d}`;
}

/**
 * Проверка БИН Казахстана (12 цифр, контрольный разряд).
 * Алгоритм: веса 1..11, если остаток 10 — веса 3..11,1,2; остаток 10 повторно — номер недействителен.
 */
export function isValidBin(bin: string): boolean {
  if (!/^\d{12}$/.test(bin)) return false;
  const d = bin.split('').map(Number);
  const sum = (weights: number[]) => weights.reduce((acc, w, i) => acc + w * d[i], 0) % 11;
  let check = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (check === 10) {
    check = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
    if (check === 10) return false;
  }
  return check === d[11];
}

export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new AppError('VALIDATION', 400, r.error.flatten());
  return r.data;
}

export const uuid = z.string().uuid();
export const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
