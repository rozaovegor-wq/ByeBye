const NBSP = ' ';
const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

export function money(n: number | null | undefined) {
  if (n == null) return '—';
  return `${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₸`;
}

/** «2026-12-05» → «5 декабря» */
export function day(iso: string | null | undefined) {
  if (!iso) return '—';
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${months[m - 1]}`;
}

/** Дата и время по Казахстану (UTC+5): «2 декабря, 18:00». */
export function dateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(Date.parse(iso) + 5 * 3_600_000).toISOString();
  return `${day(d.slice(0, 10))}, ${d.slice(11, 16)}`;
}

export function dest(d: { country: string | null; resort: string | null } | null | undefined) {
  if (!d) return '—';
  return d.resort ? `${d.resort}, ${d.country}` : d.country ?? '—';
}

export const orderStatus: Record<string, [string, 'info' | 'success' | 'danger' | 'warn' | 'muted']> = {
  created: ['Ждёт оплату', 'muted'],
  payment_failed: ['Оплата не прошла', 'muted'],
  awaiting_operator: ['Ждёт оператора', 'info'],
  confirmed: ['Подтверждён', 'success'],
  completed: ['Завершён', 'muted'],
  rejected: ['Отклонён оператором', 'danger'],
  expired: ['Оператор не ответил', 'danger'],
  cancelled_by_operator: ['Отменён оператором', 'danger'],
  cancelled_by_buyer: ['Отменён покупателем', 'muted'],
};

export const paymentStatus: Record<string, [string, 'info' | 'success' | 'danger' | 'warn' | 'muted']> = {
  pending: ['Ожидает', 'muted'],
  held: ['Удержан', 'info'],
  captured: ['Списан', 'success'],
  released: ['Холд снят', 'muted'],
  refunded: ['Возвращён', 'warn'],
  partially_refunded: ['Частично возвращён', 'warn'],
  failed: ['Ошибка', 'danger'],
};

export const payoutStatus: Record<string, [string, 'info' | 'success' | 'danger' | 'warn' | 'muted']> = {
  pending: ['Ожидает', 'muted'],
  sent: ['Отправляется', 'info'],
  paid: ['Выплачен', 'success'],
  on_hold: ['Удержан', 'danger'],
  failed: ['Ошибка, повтор', 'warn'],
  clawed_back: ['Возвращён', 'warn'],
};

export const tourStatus: Record<string, [string, 'info' | 'success' | 'danger' | 'warn' | 'muted']> = {
  draft: ['Черновик', 'muted'],
  moderation: ['На модерации', 'info'],
  changes_requested: ['На доработке', 'warn'],
  on_sale: ['В продаже', 'success'],
  sold_out: ['Распродан', 'muted'],
  expired: ['Завершён', 'muted'],
  withdrawn: ['Снят', 'danger'],
};

export const operatorStatus: Record<string, [string, 'info' | 'success' | 'danger' | 'warn' | 'muted']> = {
  draft: ['Не отправлен', 'muted'],
  pending_review: ['Ждёт проверки', 'info'],
  approved: ['Одобрен', 'success'],
  rejected: ['Отклонён', 'danger'],
  suspended: ['Приостановлен', 'danger'],
};

export const docKind: Record<string, string> = {
  registration: 'Свидетельство о регистрации',
  license: 'Право на туроператорскую деятельность',
  insurance: 'Полис страхования туриста',
  bank_details: 'Реквизиты для выплат',
};

export const meals: Record<string, string> = { none: 'без питания', breakfast: 'завтраки', half_board: 'полупансион', all_inclusive: 'всё включено' };
export const included: Record<string, string> = { flight: 'перелёт', hotel: 'проживание', meals: 'питание', transfer: 'трансфер', insurance: 'страховка', visa: 'виза' };
