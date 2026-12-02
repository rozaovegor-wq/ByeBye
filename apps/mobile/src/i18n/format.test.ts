import { describe, expect, it } from 'vitest';
import { count, formatDateTime, formatDay, formatMoney, formatRange } from './format';

const nbsp = (s: string) => s.replace(/ /g, ' ');

describe('форматирование', () => {
  it('деньги — с пробелами между тысячами и знаком тенге', () => {
    expect(nbsp(formatMoney(416000))).toBe('416 000 ₸');
    expect(nbsp(formatMoney(1600000))).toBe('1 600 000 ₸');
    expect(nbsp(formatMoney(900))).toBe('900 ₸');
  });

  it('склонения в русском, неизменная форма в казахском', () => {
    expect(count(1, 'nights', 'ru')).toBe('1 ночь');
    expect(count(3, 'nights', 'ru')).toBe('3 ночи');
    expect(count(7, 'nights', 'ru')).toBe('7 ночей');
    expect(count(11, 'nights', 'ru')).toBe('11 ночей');
    expect(count(21, 'travelers', 'ru')).toBe('21 турист');
    expect(count(2, 'seats', 'ru')).toBe('2 места');
    expect(count(7, 'nights', 'kz')).toBe('7 түн');
    expect(count(1, 'travelers', 'en')).toBe('1 traveller');
    expect(count(2, 'travelers', 'en')).toBe('2 travellers');
  });

  it('даты на трёх языках', () => {
    expect(formatDay('2026-12-05', 'ru')).toBe('5 декабря');
    expect(formatDay('2026-12-05', 'kz')).toBe('5 желтоқсан');
    expect(formatDay('2026-12-05', 'en')).toBe('Dec 5');
    expect(formatRange('2026-12-05', '2026-12-12', 'ru')).toBe('5–12 декабря');
    expect(formatRange('2026-11-28', '2026-12-05', 'ru')).toBe('28 ноября – 5 декабря');
  });

  it('время показывается по Казахстану (UTC+5)', () => {
    expect(formatDateTime('2026-12-02T13:00:00Z', 'ru')).toBe('2 декабря, 18:00');
  });
});
