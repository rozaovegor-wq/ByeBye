import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import { hashPassword } from '../src/lib/crypto.js';
import { consoleSms } from '../src/providers/messaging.js';

let app: FastifyInstance | null = null;

export async function getApp() {
  if (!app) {
    app = await buildApp();
    await app.ready();
  }
  return app;
}

export interface Res<T = any> {
  status: number;
  body: T;
}

export async function api<T = any>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string>; lang?: string } = {},
): Promise<Res<T>> {
  const a = await getApp();
  const res = await a.inject({
    method,
    url,
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(opts.lang ? { 'accept-language': opts.lang } : {}),
      ...opts.headers,
    },
    payload: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let body: any = res.body;
  try {
    body = res.json();
  } catch {
    /* не JSON */
  }
  return { status: res.statusCode, body };
}

let phoneCounter = Math.floor(Math.random() * 1_000_000);
export function uniquePhone() {
  phoneCounter++;
  return `+7701${String(phoneCounter).padStart(7, '0')}`;
}

export async function loginUser(phone = uniquePhone(), name = 'Айдар Нурланов') {
  const r1 = await api('POST', '/api/v1/auth/otp/request', { body: { phone } });
  if (r1.status !== 200) throw new Error(`otp request ${r1.status} ${JSON.stringify(r1.body)}`);
  const sms = [...consoleSms.sent].reverse().find((s) => s.phone === phone)!;
  const code = sms.text.match(/\d{4}/)![0];
  const r2 = await api('POST', '/api/v1/auth/otp/verify', { body: { phone, code, termsAccepted: true } });
  if (r2.status !== 200) throw new Error(`otp verify ${r2.status} ${JSON.stringify(r2.body)}`);
  const almaty = await prisma.city.findUniqueOrThrow({ where: { code: 'ALA' } });
  await api('PATCH', '/api/v1/me', { token: r2.body.accessToken, body: { name, homeCityId: almaty.id } });
  return { token: r2.body.accessToken as string, refreshToken: r2.body.refreshToken as string, userId: r2.body.user.id as string, phone };
}

export const PDF = Buffer.from('%PDF-1.4\n% test document\n');
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('test-image')]);
export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('passport-scan-content')]);

export async function upload(token: string, purpose: string, data: Buffer, filename = 'file.bin') {
  const a = await getApp();
  const boundary = `----test${randomUUID()}`;
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await a.inject({
    method: 'POST',
    url: `/api/v1/uploads?purpose=${purpose}`,
    headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
  return { status: res.statusCode, body: res.json() };
}

/** Действительный БИН с правильной контрольной цифрой. */
export function validBin(): string {
  for (;;) {
    const d = Array.from({ length: 11 }, () => Math.floor(Math.random() * 10));
    const sum = (w: number[]) => w.reduce((a, x, i) => a + x * d[i], 0) % 11;
    let c = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    if (c === 10) c = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
    if (c !== 10) return d.join('') + c;
  }
}

let adminTokenCache: string | null = null;
export async function adminToken() {
  if (adminTokenCache) return adminTokenCache;
  const email = `admin-${randomUUID()}@byebye.test`;
  await prisma.adminUser.create({ data: { email, name: 'Тестовый админ', passwordHash: hashPassword('test-password-123'), role: 'admin' } });
  const r = await api('POST', '/api/admin/v1/auth/login', { body: { email, password: 'test-password-123' } });
  adminTokenCache = r.body.token;
  return adminTokenCache!;
}

export function isoDay(offsetDays: number) {
  const d = new Date(Date.now() + 5 * 3_600_000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + offsetDays)).toISOString().slice(0, 10);
}

/** Оператор прошёл регистрацию и проверку документов. */
export async function createApprovedOperator() {
  const u = await loginUser(uniquePhone(), 'Оператор Тестов');
  const app1 = await api('POST', '/api/v1/operator/application', { token: u.token, body: { companyName: 'ТОО «Тест Тур»', bin: validBin() } });
  if (app1.status !== 200) throw new Error(JSON.stringify(app1.body));
  for (const kind of ['registration', 'license', 'insurance', 'bank_details']) {
    const f = await upload(u.token, 'operator_document', PDF, `${kind}.pdf`);
    const r = await api('PUT', `/api/v1/operator/application/documents/${kind}`, {
      token: u.token,
      body: { fileId: f.body.id, ...(kind === 'insurance' ? { validUntil: isoDay(200) } : {}) },
    });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  }
  const sub = await api('POST', '/api/v1/operator/application/submit', { token: u.token, body: { offerAccepted: true } });
  if (sub.status !== 200) throw new Error(JSON.stringify(sub.body));
  const ok = await api('POST', `/api/admin/v1/operators/${app1.body.id}/approve`, { token: await adminToken() });
  if (ok.status !== 200) throw new Error(JSON.stringify(ok.body));
  return { ...u, operatorId: app1.body.id as string };
}

/** Тур создан оператором, прошёл модерацию и в продаже. По умолчанию — Анталья за 400 000 ₸, 5 мест. */
export async function createPublishedTour(opToken: string, overrides: Record<string, unknown> = {}) {
  const almaty = await prisma.city.findUniqueOrThrow({ where: { code: 'ALA' } });
  const antalya = await prisma.destination.findUniqueOrThrow({ where: { code: 'TR-AYT' } });
  const photo = await upload(opToken, 'tour_photo', PNG, 'hotel.png');
  const depart = isoDay(5);
  const created = await api('POST', '/api/v1/operator/tours', {
    token: opToken,
    body: {
      destinationId: antalya.id,
      departureCityId: almaty.id,
      hotelName: 'Test Resort',
      hotelStars: 5,
      departureDate: depart,
      returnDate: isoDay(12),
      mealPlan: 'all_inclusive',
      included: ['flight', 'hotel', 'meals', 'transfer'],
      operatorPriceKzt: 400_000,
      seatsTotal: 5,
      offerValidUntil: new Date(Date.parse(`${isoDay(3)}T13:00:00Z`)).toISOString(),
      photoFileIds: [photo.body.id],
      ...overrides,
    },
  });
  if (created.status !== 200) throw new Error(JSON.stringify(created.body));
  const sub = await api('POST', `/api/v1/operator/tours/${created.body.id}/submit`, { token: opToken });
  if (sub.status !== 200) throw new Error(JSON.stringify(sub.body));
  const pub = await api('POST', `/api/admin/v1/tours/${created.body.id}/publish`, { token: await adminToken() });
  if (pub.status !== 200) throw new Error(JSON.stringify(pub.body));
  return created.body.id as string;
}

export async function createOrder(buyerToken: string, tourId: string, travelers = 2, key = randomUUID()) {
  const q = await api('POST', '/api/v1/orders/quote', { token: buyerToken, body: { tourId, travelers } });
  return api('POST', '/api/v1/orders', {
    token: buyerToken,
    headers: { 'idempotency-key': key },
    body: { tourId, travelers, expectedTotalKzt: q.body.totalKzt, firstTravelerName: 'AIDAR NURLANOV', paymentMethod: 'card' },
  });
}

/** Нажатие «Оплатить» (или «Отказ банка») на тестовой странице оплаты. */
export async function mockPay(orderId: string, action: 'pay' | 'fail' = 'pay') {
  const payment = await prisma.payment.findFirstOrThrow({ where: { orderId } });
  const a = await getApp();
  return a.inject({
    method: 'POST',
    url: `/api/v1/mock-pay/${payment.id}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: `action=${action}`,
  });
}

/** Ищет тур в ленте, проходя все страницы (в тестовой базе копятся туры прошлых запусков). */
export async function findInFeed(query: string, tourId: string, token?: string) {
  let cursor: string | null = null;
  do {
    const r: Res = await api('GET', `/api/v1/tours?${query}&limit=50${cursor ? `&cursor=${cursor}` : ''}`, { token });
    const hit = r.body.items.find((t: any) => t.id === tourId);
    if (hit) return hit;
    cursor = r.body.nextCursor;
  } while (cursor);
  return undefined;
}
