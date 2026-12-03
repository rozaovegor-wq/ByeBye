import { beforeAll, describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { prisma } from '../src/db.js';
import { api, adminToken, createApprovedOperator, createOrder, createPublishedTour, getApp, JPEG, loginUser, mockPay, PNG, upload, validBin } from './helpers.js';

let op: Awaited<ReturnType<typeof createApprovedOperator>>;
let otherOp: Awaited<ReturnType<typeof createApprovedOperator>>;

beforeAll(async () => {
  op = await createApprovedOperator();
  otherOp = await createApprovedOperator();
});

describe('доступ к данным', () => {
  it('оператор не видит и не подтверждает чужие заявки', async () => {
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const o = await createOrder(buyer.token, tourId, 1);
    await mockPay(o.body.order.id);
    expect((await api('GET', `/api/v1/operator/orders/${o.body.order.id}`, { token: otherOp.token })).status).toBe(404);
    expect((await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: otherOp.token })).status).toBe(404);
    expect((await api('POST', `/api/v1/operator/orders/${o.body.order.id}/chat`, { token: otherOp.token })).status).toBe(404);
    const own = await api('POST', `/api/v1/operator/orders/${o.body.order.id}/chat`, { token: op.token });
    expect(own.status).toBe(200);
    const msgs = await api('GET', `/api/v1/chats/${own.body.id}/messages`, { token: op.token });
    expect(msgs.body.items.some((m: any) => m.systemEvent === 'order_paid')).toBe(true);
    // Покупатель не может действовать как оператор.
    expect((await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: buyer.token })).status).toBe(403);
  });

  it('покупатель не видит чужие заказы и чужие чаты', async () => {
    const tourId = await createPublishedTour(op.token);
    const b1 = await loginUser();
    const b2 = await loginUser();
    const o = await createOrder(b1.token, tourId, 1);
    expect((await api('GET', `/api/v1/orders/${o.body.order.id}`, { token: b2.token })).status).toBe(404);
    const chat = await api('POST', '/api/v1/chats', { token: b1.token, body: { operatorId: op.operatorId, tourId } });
    expect((await api('GET', `/api/v1/chats/${chat.body.id}/messages`, { token: b2.token })).status).toBe(404);
    expect((await api('POST', `/api/v1/chats/${chat.body.id}/messages`, { token: b2.token, body: { text: 'привет' } })).status).toBe(404);
  });

  it('фото паспорта в чате хранится зашифрованным и открывается только участникам переписки', async () => {
    const buyer = await loginUser();
    const stranger = await loginUser();
    const chat = await api('POST', '/api/v1/chats', { token: buyer.token, body: { operatorId: op.operatorId } });
    const f = await upload(buyer.token, 'chat_attachment', JPEG, 'passport.jpg');
    expect(f.status).toBe(200);
    const msg = await api('POST', `/api/v1/chats/${chat.body.id}/messages`, { token: buyer.token, body: { fileIds: [f.body.id] } });
    expect(msg.body.attachments).toHaveLength(1);

    const stored = await prisma.storedFile.findUniqueOrThrow({ where: { id: f.body.id } });
    expect(stored.encrypted).toBe(true);
    const onDisk = await readFile(join(resolve(process.env.STORAGE_DIR!), stored.storageKey));
    expect(onDisk.includes(Buffer.from('passport-scan-content'))).toBe(false);

    const app = await getApp();
    const get = (token?: string) =>
      app.inject({ method: 'GET', url: `/api/v1/files/${f.body.id}`, headers: token ? { authorization: `Bearer ${token}` } : {} });
    expect((await get(buyer.token)).rawPayload.equals(JPEG)).toBe(true);
    expect((await get(op.token)).statusCode).toBe(200);
    expect((await get(stranger.token)).statusCode).toBe(404);
    expect((await get(otherOp.token)).statusCode).toBe(404);
    expect((await get()).statusCode).toBe(404);

    // Сотрудник админки может открыть, но это попадает в журнал.
    expect((await get(await adminToken())).statusCode).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'file.view', targetId: f.body.id } })).toBe(1);
  });

  it('чужой файл нельзя прикрепить к своему сообщению или туру', async () => {
    const buyer = await loginUser();
    const f = await upload(buyer.token, 'tour_photo', PNG);
    const r = await api('POST', '/api/v1/operator/tours', { token: op.token, body: { photoFileIds: [f.body.id] } });
    expect(r.status).toBe(400);
  });

  it('загружаются только картинки и PDF, тип проверяется по содержимому', async () => {
    const u = await loginUser();
    const exe = await upload(u.token, 'chat_attachment', Buffer.from('MZ\x90\x00 fake executable'), 'photo.jpg');
    expect(exe.status).toBe(415);
    const html = await upload(u.token, 'tour_photo', Buffer.from('<script>alert(1)</script>'), 'a.png');
    expect(html.status).toBe(415);
  });
});

describe('правила оператора', () => {
  it('без проверки документов публиковать туры нельзя', async () => {
    const u = await loginUser();
    await api('POST', '/api/v1/operator/application', { token: u.token, body: { companyName: 'ТОО Новичок', bin: validBin() } });
    const t = await api('POST', '/api/v1/operator/tours', { token: u.token, body: { hotelName: 'X' } });
    expect(t.status).toBe(200); // черновик можно
    const sub = await api('POST', `/api/v1/operator/tours/${t.body.id}/submit`, { token: u.token });
    expect(sub.body.error.code).toBe('OPERATOR_NOT_APPROVED');
  });

  it('заявку без всех документов не отправить; неверный БИН не принимается', async () => {
    const u = await loginUser();
    const bad = await api('POST', '/api/v1/operator/application', { token: u.token, body: { companyName: 'ТОО Х', bin: '123456789012' } });
    expect(bad.body.error.code).toBe('BIN_INVALID');
    await api('POST', '/api/v1/operator/application', { token: u.token, body: { companyName: 'ТОО Х', bin: validBin() } });
    const sub = await api('POST', '/api/v1/operator/application/submit', { token: u.token, body: { offerAccepted: true } });
    expect(sub.body.error.code).toBe('DOCUMENTS_MISSING');
    const noOffer = await api('POST', '/api/v1/operator/application/submit', { token: u.token, body: { offerAccepted: false } });
    expect(noOffer.body.error.code).toBe('OFFER_NOT_ACCEPTED');
  });

  it('незаполненный тур не уходит на модерацию; описание меняется только через модерацию', async () => {
    const draft = await api('POST', '/api/v1/operator/tours', { token: op.token, body: { hotelName: 'Только название' } });
    const sub = await api('POST', `/api/v1/operator/tours/${draft.body.id}/submit`, { token: op.token });
    expect(sub.body.error.code).toBe('TOUR_INCOMPLETE');
    expect(sub.body.error.details.missing).toContain('operatorPriceKzt');

    const tourId = await createPublishedTour(op.token);
    await api('PATCH', `/api/v1/operator/tours/${tourId}`, { token: op.token, body: { description: 'Новое описание' } });
    expect((await prisma.tour.findUniqueOrThrow({ where: { id: tourId } })).status).toBe('moderation');
  });

  it('цена покупателя в форме считается сервером: 400 000 → 416 000', async () => {
    const r = await api('GET', '/api/v1/operator/price-preview?price=400000', { token: op.token });
    expect(r.body.buyerPriceKzt).toBe(416_000);
  });
});

describe('админка', () => {
  it('без входа и с токеном покупателя — нет доступа', async () => {
    expect((await api('GET', '/api/admin/v1/dashboard')).status).toBe(401);
    const u = await loginUser();
    expect((await api('GET', '/api/admin/v1/dashboard', { token: u.token })).status).toBe(401);
  });

  it('модератор не может делать возвраты и менять ставку сбора', async () => {
    const { hashPassword } = await import('../src/lib/crypto.js');
    const email = `mod-${Date.now()}@byebye.test`;
    await prisma.adminUser.create({ data: { email, name: 'Модератор', role: 'moderator', passwordHash: hashPassword('moderator-pass-1') } });
    const login = await api('POST', '/api/admin/v1/auth/login', { body: { email, password: 'moderator-pass-1' } });
    const t = login.body.token;
    expect((await api('GET', '/api/admin/v1/operators', { token: t })).status).toBe(200);
    expect((await api('PATCH', '/api/admin/v1/settings', { token: t, body: { fee_rate: 0.1 } })).status).toBe(403);
    expect((await api('GET', '/api/admin/v1/payments', { token: t })).status).toBe(403);
  });

  it('с включённой двухфакторной проверкой без кода не войти', async () => {
    const { hashPassword } = await import('../src/lib/crypto.js');
    const { generateTotpSecret, totpCode } = await import('../src/lib/totp.js');
    const email = `2fa-${Date.now()}@byebye.test`;
    const secret = generateTotpSecret();
    await prisma.adminUser.create({ data: { email, name: 'С 2FA', passwordHash: hashPassword('two-factor-pass'), totpSecret: secret } });
    const step1 = await api('POST', '/api/admin/v1/auth/login', { body: { email, password: 'two-factor-pass' } });
    expect(step1.body).toEqual({ totpRequired: true });
    const step2 = await api('POST', '/api/admin/v1/auth/login', { body: { email, password: 'two-factor-pass', totp: totpCode(secret) } });
    expect(step2.body.token).toBeTruthy();
  });

  it('показатели и журнал действий', async () => {
    const t = await adminToken();
    const d = await api('GET', '/api/admin/v1/dashboard', { token: t });
    expect(d.status).toBe(200);
    expect(typeof d.body.feeWeekKzt).toBe('number');
    const log = await api('GET', '/api/admin/v1/audit-log', { token: t });
    expect(log.body.items.some((x: any) => x.action === 'operator.approve')).toBe(true);
  });
});
