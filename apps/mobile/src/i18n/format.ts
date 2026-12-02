/** Форматирование без зависимостей от React — проверяется автотестами. */
export type Lang = 'kz' | 'ru' | 'en';

// ─── Числа, деньги, даты ───────────────────────────────────────────

const NBSP = ' ';

export function formatNumber(n: number) {
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function formatMoney(n: number) {
  return `${formatNumber(n)}${NBSP}₸`;
}

const months: Record<Lang, string[]> = {
  ru: ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'],
  kz: ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};

/** Дата без времени: «2026-12-05» → «5 декабря» / «5 желтоқсан» / «Dec 5». */
export function formatDay(iso: string | null | undefined, lang: Lang) {
  if (!iso) return '';
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return lang === 'en' ? `${months.en[m - 1]} ${d}` : `${d} ${months[lang][m - 1]}`;
}

/** Диапазон дат: «5–12 декабря», «28 ноября – 5 декабря». */
export function formatRange(from: string | null | undefined, to: string | null | undefined, lang: Lang) {
  if (!from || !to) return formatDay(from ?? to, lang);
  const [, m1, d1] = from.split('-').map(Number);
  const [, m2, d2] = to.split('-').map(Number);
  if (m1 === m2) return lang === 'en' ? `${months.en[m1 - 1]} ${d1}–${d2}` : `${d1}–${d2} ${months[lang][m1 - 1]}`;
  return `${formatDay(from, lang)} – ${formatDay(to, lang)}`;
}

/** Дата и время по Казахстану (UTC+5): «2 декабря, 18:00». */
export function formatDateTime(iso: string | null | undefined, lang: Lang) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 5 * 3_600_000);
  const day = formatDay(d.toISOString().slice(0, 10), lang);
  const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return `${day}, ${time}`;
}

export function formatTime(iso: string) {
  const d = new Date(new Date(iso).getTime() + 5 * 3_600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** Склонение для русского: 1 ночь, 2 ночи, 5 ночей. В казахском форма не меняется. */
function ruPlural(n: number, one: string, few: string, many: string) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

const words = {
  nights: { ru: ['ночь', 'ночи', 'ночей'], kz: 'түн', en: ['night', 'nights'] },
  travelers: { ru: ['турист', 'туриста', 'туристов'], kz: 'турист', en: ['traveller', 'travellers'] },
  seats: { ru: ['место', 'места', 'мест'], kz: 'орын', en: ['seat', 'seats'] },
  tours: { ru: ['тур', 'тура', 'туров'], kz: 'тур', en: ['tour', 'tours'] },
  days: { ru: ['день', 'дня', 'дней'], kz: 'күн', en: ['day', 'days'] },
  minutes: { ru: ['минута', 'минуты', 'минут'], kz: 'минут', en: ['minute', 'minutes'] },
  years: { ru: ['год', 'года', 'лет'], kz: 'жыл', en: ['year', 'years'] },
  months: { ru: ['месяц', 'месяца', 'месяцев'], kz: 'ай', en: ['month', 'months'] },
} as const;

export type Countable = keyof typeof words;

export function count(n: number, what: Countable, lang: Lang) {
  const w = words[what];
  if (lang === 'kz') return `${n} ${w.kz}`;
  if (lang === 'en') return `${n} ${n === 1 ? w.en[0] : w.en[1]}`;
  return `${n} ${ruPlural(n, w.ru[0], w.ru[1], w.ru[2])}`;
}

