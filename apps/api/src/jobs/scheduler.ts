/**
 * Фоновые задачи (docs/database.md, раздел 8). Каждая задача берёт блокировку в базе,
 * поэтому при запуске нескольких копий сервера она выполняется только в одной.
 */
import type { FastifyBaseLogger } from 'fastify';
import { prisma } from '../db.js';
import { addDays, addMinutes, isoDate, kzToday } from '../lib/time.js';
import { deleteStoredFile } from '../services/files.js';
import { notifyOperator, notifyUser } from '../services/notifications.js';
import { completeOrder, expireOrder, failUnpaidOrder, findOrdersToComplete, sendPayout } from '../services/orders.js';
import { getSettings } from '../services/settings.js';
import { recalcOperatorStats } from '../services/stats.js';
import { visibleTourWhere } from '../services/tours.js';

/** 30 минут оператора истекли — бронь отменяется, деньги возвращаются. */
export async function jobExpireOperatorDeadlines() {
  const due = await prisma.order.findMany({
    where: { status: 'awaiting_operator', operatorDeadlineAt: { lte: new Date() } },
    select: { id: true },
    take: 200,
  });
  for (const o of due) await expireOrder(o.id);
  return due.length;
}

/** За 10 минут до конца срока — напоминание оператору. */
export async function jobRemindOperators() {
  const now = new Date();
  const due = await prisma.order.findMany({
    where: {
      status: 'awaiting_operator',
      operatorRemindedAt: null,
      operatorDeadlineAt: { gt: now, lte: addMinutes(now, 10) },
    },
    take: 200,
  });
  for (const o of due) {
    await prisma.order.update({ where: { id: o.id }, data: { operatorRemindedAt: now } });
    await notifyOperator(o.operatorId, 'op_deadline_soon', { number: o.number }, { orderId: o.id });
  }
  return due.length;
}

/** Не оплатил за 15 минут — заказ закрывается, места освобождаются. */
export async function jobCancelUnpaid() {
  const due = await prisma.order.findMany({
    where: { status: 'created', paymentDeadlineAt: { lte: new Date() } },
    select: { id: true },
    take: 200,
  });
  for (const o of due) await failUnpaidOrder(o.id, 'payment_timeout');
  return due.length;
}

/** Срок предложения истёк или вылет уже прошёл — тур снимается с продажи. */
export async function jobExpireOffers() {
  const r = await prisma.tour.updateMany({
    where: {
      status: { in: ['on_sale', 'sold_out'] },
      OR: [{ offerValidUntil: { lte: new Date() } }, { departureDate: { lt: kzToday() } }],
    },
    data: { status: 'expired' },
  });
  return r.count;
}

export async function jobCompleteTrips() {
  const due = await findOrdersToComplete();
  for (const o of due) await completeOrder(o.id);
  return due.length;
}

/** Повтор выплат, которые не ушли с первого раза (сбой связи с банком и т. п.). */
export async function jobRetryPayouts() {
  const due = await prisma.payout.findMany({
    where: {
      OR: [
        { status: 'failed', scheduledAt: { lte: new Date() }, attempts: { lt: 10 } },
        { status: 'pending', scheduledAt: { lte: addMinutes(new Date(), -1) } },
      ],
    },
    select: { id: true },
    take: 100,
  });
  for (const p of due) await sendPayout(p.id);
  return due.length;
}

export async function jobOperatorStats() {
  const ops = await prisma.operator.findMany({ where: { status: 'approved' }, select: { id: true } });
  for (const o of ops) await recalcOperatorStats(o.id);
  return ops.length;
}

/** Предупреждения о скором окончании полиса и уведомление, когда туры скрыты. */
export async function jobInsurance() {
  const s = await getSettings();
  const today = kzToday();
  const warnDays = new Set([s.insurance_warning_days, 7, 3, 1]);
  const ops = await prisma.operator.findMany({ where: { status: 'approved', insuranceValidUntil: { not: null } } });
  let sent = 0;
  for (const op of ops) {
    const days = Math.round((op.insuranceValidUntil!.getTime() - today.getTime()) / 86_400_000);
    if (warnDays.has(days)) {
      await notifyOperator(op.id, 'op_insurance_expiring', { date: isoDate(op.insuranceValidUntil)! });
      sent++;
    } else if (days === -1) {
      await notifyOperator(op.id, 'op_insurance_expired', {});
      sent++;
    }
  }
  return sent;
}

/** Удаление вложений чата после срока хранения (фото паспортов — 90 дней после поездки). */
export async function jobDeleteExpiredFiles() {
  const s = await getSettings();
  const files = await prisma.storedFile.findMany({
    where: {
      deletedAt: null,
      OR: [
        { deleteAfter: { lte: new Date() } },
        // Вложения в чатах без поездки — через тот же срок после отправки.
        { purpose: 'chat_attachment', deleteAfter: null, createdAt: { lte: addDays(new Date(), -s.chat_attachment_retention_days * 2) } },
      ],
    },
    take: 200,
  });
  for (const f of files) await deleteStoredFile(f);
  return files.length;
}

/** Раз в день: «Новые горящие туры» из города покупателя. */
export async function jobNewToursDigest() {
  const since = addDays(new Date(), -1);
  const users = await prisma.user.findMany({
    where: {
      status: 'active',
      homeCityId: { not: null },
      settings: { notifyNewTours: true, OR: [{ lastNewToursPushAt: null }, { lastNewToursPushAt: { lte: addMinutes(new Date(), -20 * 60) } }] },
      pushTokens: { some: {} },
    },
    take: 5000,
  });
  let sent = 0;
  for (const u of users) {
    const count = await prisma.tour.count({ where: { AND: [visibleTourWhere(), { departureCityId: u.homeCityId, publishedAt: { gte: since } }] } });
    if (count === 0) continue;
    await notifyUser(u.id, 'new_tours', { count }, 'new_tours');
    await prisma.buyerSettings.update({ where: { userId: u.id }, data: { lastNewToursPushAt: new Date() } });
    sent++;
  }
  return sent;
}

// ─── Запуск по расписанию ──────────────────────────────────────────

const MIN = 60_000;
const jobs: { name: string; every: number; fn: () => Promise<number> }[] = [
  { name: 'expire_operator_deadlines', every: 30_000, fn: jobExpireOperatorDeadlines },
  { name: 'remind_operators', every: MIN, fn: jobRemindOperators },
  { name: 'cancel_unpaid', every: MIN, fn: jobCancelUnpaid },
  { name: 'expire_offers', every: MIN, fn: jobExpireOffers },
  { name: 'retry_payouts', every: MIN, fn: jobRetryPayouts },
  { name: 'complete_trips', every: 15 * MIN, fn: jobCompleteTrips },
  { name: 'operator_stats', every: 60 * MIN, fn: jobOperatorStats },
  { name: 'delete_expired_files', every: 60 * MIN, fn: jobDeleteExpiredFiles },
  { name: 'insurance', every: 24 * 60 * MIN, fn: jobInsurance },
  { name: 'new_tours_digest', every: 24 * 60 * MIN, fn: jobNewToursDigest },
];

const timers: NodeJS.Timeout[] = [];

/** Номер блокировки в Postgres для задачи — из её имени. */
function lockKey(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) | 0;
  return h;
}

/**
 * Блокировка на время транзакции: держит отдельное соединение, пока задача работает,
 * и снимается автоматически, даже если сервер упадёт.
 */
async function runLocked(name: string, fn: () => Promise<number>, log: FastifyBaseLogger) {
  const key = lockKey(name);
  try {
    await prisma.$transaction(
      async (tx) => {
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${key}) AS locked`;
        if (!locked) return;
        const n = await fn();
        if (n > 0) log.info({ job: name, processed: n }, 'job done');
      },
      { timeout: 10 * MIN, maxWait: 10_000 },
    );
  } catch (err) {
    log.error({ job: name, err }, 'job failed');
  }
}

/**
 * Задачи выполняются по одной: каждая держит соединение с базой, пока работает, а на маленьком
 * сервере (например, бесплатном тестовом) соединений мало — запросы покупателей не должны их ждать.
 */
let queue: Promise<void> = Promise.resolve();

export function startJobs(log: FastifyBaseLogger) {
  for (const j of jobs) {
    let pending = false;
    const tick = () => {
      if (pending) return; // эта задача уже ждёт своей очереди или выполняется
      pending = true;
      queue = queue.then(async () => {
        await runLocked(j.name, j.fn, log);
        pending = false;
      });
    };
    timers.push(setInterval(tick, j.every));
    timers.push(setTimeout(tick, 5_000));
  }
}

export function stopJobs() {
  for (const t of timers) clearTimeout(t);
  timers.length = 0;
}

