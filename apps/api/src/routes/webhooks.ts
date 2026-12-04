import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config, isProd } from '../config.js';
import { prisma } from '../db.js';
import { AppError, notFound } from '../lib/errors.js';
import { parse } from '../lib/validation.js';
import { getPaymentProvider, mockPayments } from '../providers/payments.js';
import { handlePaymentEvent } from '../services/orders.js';

const methodNames: Record<string, string> = { card: 'Банковская карта', kaspi: 'Kaspi', apple_pay: 'Apple Pay', google_pay: 'Google Pay' };

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Куда вернуться после тестовой оплаты в веб-версии: только адрес на этом же сайте (начинается с одного «/»). */
function returnPath(v: unknown): string | null {
  return typeof v === 'string' && /^\/(?![\/\\])[\w\-\/]*$/.test(v) ? v : null;
}

function page(title: string, body: string) {
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#F7F9FB;color:#1B2733;margin:0;padding:24px;display:flex;justify-content:center}
main{max-width:420px;width:100%;background:#fff;border:1px solid #E3EDF7;border-radius:18px;padding:24px}
h1{font-size:22px;margin:0 0 8px}p{color:#5B6B7B;line-height:1.5}.sum{font-size:28px;font-weight:700;color:#1B2733}
.note{background:#FFF7E6;border-radius:12px;padding:12px;font-size:14px;color:#7A4B00}
button{width:100%;height:48px;border-radius:24px;border:none;font-size:16px;font-weight:600;margin-top:12px;cursor:pointer}
.pay{background:#1F6FD1;color:#fff}.fail{background:#fff;border:1px solid #D5E3F1;color:#1B2733}</style></head>
<body><main>${body}</main></body></html>`;
}

export async function webhookRoutes(app: FastifyInstance) {
  /** Уведомления платёжного провайдера. Подпись проверяется, повторы обрабатываются один раз. */
  app.post('/webhooks/payments/:provider', async (req) => {
    const { provider: code } = parse(z.object({ provider: z.string() }), req.params);
    const provider = getPaymentProvider();
    if (code !== provider.code) throw notFound();
    const event = provider.parseWebhook(req.headers, req.rawBody ?? '');
    if (!event) throw new AppError('WEBHOOK_SIGNATURE', 401);
    return handlePaymentEvent(event);
  });

  // ─── Тестовая страница оплаты (только с тестовым провайдером, не в проде) ───
  if (config.PAYMENT_PROVIDER !== 'mock' || (isProd && !config.ALLOW_TEST_PAYMENTS)) return;

  app.get('/mock-pay/:paymentId', async (req, reply) => {
    const { paymentId } = parse(z.object({ paymentId: z.string().uuid() }), req.params);
    const p = await prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
    if (!p) throw notFound();
    const back = returnPath((req.query as Record<string, unknown>)?.return);
    const hidden = back ? `<input type="hidden" name="return" value="${escapeHtml(back)}">` : '';
    const done = p.status !== 'pending';
    reply.type('text/html');
    return page(
      'Тестовая оплата',
      `<h1>Тестовая оплата</h1>
<p>Заказ №${p.order.number} · ${escapeHtml(methodNames[p.method] ?? p.method)}</p>
<p class="sum">${p.amountKzt.toLocaleString('ru-RU')} ₸</p>
<p class="note">Это тестовая страница: настоящие деньги не списываются. После договора с платёжным провайдером здесь будет его страница оплаты.</p>
${
  done
    ? `<p>Статус платежа: <b>${escapeHtml(p.status)}</b>. Вернитесь в приложение.</p>${back ? `<p><a href="${escapeHtml(back)}">Вернуться в ByeBye</a></p>` : ''}`
    : `<form method="post"><input type="hidden" name="action" value="pay">${hidden}<button class="pay">Оплатить</button></form>
<form method="post"><input type="hidden" name="action" value="fail">${hidden}<button class="fail">Имитировать отказ банка</button></form>`
}`,
    );
  });

  app.post('/mock-pay/:paymentId', async (req, reply) => {
    const { paymentId } = parse(z.object({ paymentId: z.string().uuid() }), req.params);
    const { action, return: ret } = parse(z.object({ action: z.enum(['pay', 'fail']), return: z.string().optional() }), req.body);
    const back = returnPath(ret);
    const p = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!p?.providerPaymentId) throw notFound();
    // Формируем подписанное уведомление так же, как его прислал бы настоящий провайдер.
    const body = JSON.stringify({ eventId: randomUUID(), providerPaymentId: p.providerPaymentId, type: action === 'pay' ? 'held' : 'failed' });
    const event = mockPayments.parseWebhook({ 'x-mock-signature': mockPayments.sign(body) }, body)!;
    await handlePaymentEvent(event);
    reply.type('text/html');
    return page(
      'Готово',
      `<h1>${action === 'pay' ? 'Оплата прошла' : 'Оплата отклонена'}</h1>
<p>${action === 'pay' ? 'Деньги удержаны до подтверждения брони оператором.' : 'Деньги не списаны.'} Вернитесь в приложение.</p>
<script>setTimeout(function(){location.href=${JSON.stringify(back ?? `byebye://payment-result?paymentId=${p.id}`)}},800)</script>`,
    );
  });
}
