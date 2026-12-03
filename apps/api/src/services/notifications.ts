/**
 * Push-уведомления (ТЗ, раздел 3.11). Тексты на языке получателя.
 * Покупатель может отключить категории в профиле; оператору уведомления по заявкам приходят всегда.
 */
import { prisma } from '../db.js';
import type { Lang } from '../lib/i18n.js';
import { getPushProvider } from '../providers/messaging.js';

type Category = 'orders' | 'favorites' | 'new_tours' | 'operator';

const templates: Record<string, Record<Lang, { title: string; body: string }>> = {
  order_confirmed: {
    ru: { title: 'Бронь подтверждена', body: '{dest}: оператор подтвердил бронь. Детали — в чате.' },
    kz: { title: 'Бронь расталды', body: '{dest}: оператор броньды растады. Толығырақ — чатта.' },
    en: { title: 'Booking confirmed', body: '{dest}: the operator confirmed your booking. Details are in the chat.' },
  },
  order_rejected: {
    ru: { title: 'Бронь не подтверждена', body: '{dest}: оператор не смог подтвердить бронь. Деньги вернутся автоматически.' },
    kz: { title: 'Бронь расталмады', body: '{dest}: оператор броньды раста алмады. Ақша автоматты түрде қайтарылады.' },
    en: { title: 'Booking not confirmed', body: '{dest}: the operator could not confirm. Your money will be returned automatically.' },
  },
  order_expired: {
    ru: { title: 'Бронь не подтверждена', body: '{dest}: оператор не ответил вовремя. Деньги вернутся автоматически.' },
    kz: { title: 'Бронь расталмады', body: '{dest}: оператор уақытында жауап бермеді. Ақша автоматты түрде қайтарылады.' },
    en: { title: 'Booking not confirmed', body: '{dest}: the operator did not reply in time. Your money will be returned automatically.' },
  },
  order_cancelled_by_operator: {
    ru: { title: 'Оператор отменил бронь', body: '{dest}: поддержка уже занимается возвратом денег.' },
    kz: { title: 'Оператор броньды болдырмады', body: '{dest}: қолдау қызметі ақшаны қайтарумен айналысуда.' },
    en: { title: 'The operator cancelled your booking', body: '{dest}: support is already handling your refund.' },
  },
  order_refunded: {
    ru: { title: 'Деньги возвращены', body: 'Возврат {amount} ₸ по заказу №{number} оформлен.' },
    kz: { title: 'Ақша қайтарылды', body: '№{number} тапсырыс бойынша {amount} ₸ қайтарылды.' },
    en: { title: 'Refund issued', body: 'A refund of {amount} ₸ for order No. {number} has been issued.' },
  },
  review_request: {
    ru: { title: 'Как прошла поездка?', body: '{dest}: оцените оператора — это поможет другим путешественникам.' },
    kz: { title: 'Сапар қалай өтті?', body: '{dest}: операторды бағалаңыз — бұл басқа саяхатшыларға көмектеседі.' },
    en: { title: 'How was your trip?', body: '{dest}: rate the operator to help other travellers.' },
  },
  new_message: {
    ru: { title: '{from}', body: '{text}' },
    kz: { title: '{from}', body: '{text}' },
    en: { title: '{from}', body: '{text}' },
  },
  favorite_price_drop: {
    ru: { title: 'Цена снизилась', body: '{dest}: теперь {price} ₸ за человека.' },
    kz: { title: 'Баға төмендеді', body: '{dest}: енді бір адамға {price} ₸.' },
    en: { title: 'Price dropped', body: '{dest}: now {price} ₸ per person.' },
  },
  favorite_low_seats: {
    ru: { title: 'Осталось мало мест', body: '{dest}: осталось {seats}.' },
    kz: { title: 'Орын аз қалды', body: '{dest}: {seats} орын қалды.' },
    en: { title: 'Only a few seats left', body: '{dest}: {seats} left.' },
  },
  new_tours: {
    ru: { title: 'Новые горящие туры', body: 'Появилось {count} новых предложений по вашим фильтрам.' },
    kz: { title: 'Жаңа ыстық турлар', body: 'Сүзгілеріңіз бойынша {count} жаңа ұсыныс пайда болды.' },
    en: { title: 'New last-minute tours', body: '{count} new offers match your filters.' },
  },
  op_new_order: {
    ru: { title: 'Новая заявка', body: '{dest}, {travelers} тур. Подтвердите в течение {minutes} минут.' },
    kz: { title: 'Жаңа өтінім', body: '{dest}, {travelers} турист. {minutes} минут ішінде растаңыз.' },
    en: { title: 'New booking request', body: '{dest}, {travelers} travellers. Please confirm within {minutes} minutes.' },
  },
  op_order_cancelled_by_buyer: {
    ru: { title: 'Бронь отменена покупателем', body: 'Заявка №{number} больше не ждёт ответа. Места вернулись в продажу.' },
    kz: { title: 'Бронь сатып алушымен болдырылмады', body: '№{number} өтінім енді жауап күтпейді. Орындар сатылымға қайтты.' },
    en: { title: 'Booking cancelled by the traveller', body: 'Request No. {number} no longer needs a reply. The seats are back on sale.' },
  },
  op_deadline_soon: {
    ru: { title: 'Осталось 10 минут', body: 'Заявка №{number} ждёт ответа. Иначе бронь отменится автоматически.' },
    kz: { title: '10 минут қалды', body: '№{number} өтінім жауап күтуде. Әйтпесе бронь автоматты түрде жойылады.' },
    en: { title: '10 minutes left', body: 'Request No. {number} is waiting. Otherwise it will be cancelled automatically.' },
  },
  op_application_approved: {
    ru: { title: 'Документы проверены', body: 'Теперь вы можете публиковать горящие туры.' },
    kz: { title: 'Құжаттар тексерілді', body: 'Енді ыстық турларды жариялай аласыз.' },
    en: { title: 'Documents verified', body: 'You can now publish last-minute tours.' },
  },
  op_application_rejected: {
    ru: { title: 'Документы не приняты', body: 'Причина: {reason}' },
    kz: { title: 'Құжаттар қабылданбады', body: 'Себебі: {reason}' },
    en: { title: 'Documents were not accepted', body: 'Reason: {reason}' },
  },
  op_tour_published: {
    ru: { title: 'Тур опубликован', body: '{dest} уже в продаже.' },
    kz: { title: 'Тур жарияланды', body: '{dest} сатылымда.' },
    en: { title: 'Tour published', body: '{dest} is now on sale.' },
  },
  op_tour_changes: {
    ru: { title: 'Тур вернули на доработку', body: '{dest}: {comment}' },
    kz: { title: 'Тур түзетуге қайтарылды', body: '{dest}: {comment}' },
    en: { title: 'Tour sent back for edits', body: '{dest}: {comment}' },
  },
  op_insurance_expiring: {
    ru: { title: 'Полис скоро закончится', body: 'Страховой полис действует до {date}. Загрузите новый заранее.' },
    kz: { title: 'Полис мерзімі аяқталуда', body: 'Сақтандыру полисі {date} дейін жарамды. Жаңасын алдын ала жүктеңіз.' },
    en: { title: 'Policy expiring soon', body: 'Your insurance policy is valid until {date}. Please upload a new one in advance.' },
  },
  op_insurance_expired: {
    ru: { title: 'Туры скрыты', body: 'Срок страхового полиса истёк. Загрузите новый, чтобы туры снова были видны.' },
    kz: { title: 'Турлар жасырылды', body: 'Сақтандыру полисінің мерзімі өтті. Турлар қайта көрінуі үшін жаңасын жүктеңіз.' },
    en: { title: 'Tours hidden', body: 'Your insurance policy has expired. Upload a new one to show your tours again.' },
  },
};

function fill(text: string, params: Record<string, string | number>) {
  return text.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
}

export async function notifyUser(
  userId: string,
  template: keyof typeof templates,
  params: Record<string, string | number>,
  category: Category,
  data?: Record<string, string>,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { settings: true, pushTokens: true },
  });
  if (!user || user.status !== 'active' || user.pushTokens.length === 0) return;
  const s = user.settings;
  if (s) {
    if (category === 'orders' && !s.notifyOrders) return;
    if (category === 'favorites' && !s.notifyFavorites) return;
    if (category === 'new_tours' && !s.notifyNewTours) return;
  }
  const t = templates[template][user.language as Lang];
  await getPushProvider().send(
    user.pushTokens.map((p) => p.token),
    { title: fill(t.title, params), body: fill(t.body, params), data },
  );
}

/** Уведомление всем сотрудникам компании-оператора. */
export async function notifyOperator(
  operatorId: string,
  template: keyof typeof templates,
  params: Record<string, string | number>,
  data?: Record<string, string>,
) {
  const members = await prisma.operatorMember.findMany({ where: { operatorId } });
  await Promise.all(members.map((m) => notifyUser(m.userId, template, params, 'operator', data)));
}

export async function operatorUserIds(operatorId: string): Promise<string[]> {
  const members = await prisma.operatorMember.findMany({ where: { operatorId }, select: { userId: true } });
  return members.map((m) => m.userId);
}
