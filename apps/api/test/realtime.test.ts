import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { api, createApprovedOperator, createOrder, createPublishedTour, loginUser, mockPay } from './helpers.js';

let server: Awaited<ReturnType<typeof buildApp>>;
let base: string;

beforeAll(async () => {
  server = await buildApp();
  await server.listen({ port: 0, host: '127.0.0.1' });
  const addr = server.server.address() as { port: number };
  base = `ws://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await server.close();
});

function connect(token: string) {
  const ws = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
  const events: { event: string; data: any }[] = [];
  ws.on('message', (m) => events.push(JSON.parse(m.toString())));
  const ready = new Promise<void>((resolve, reject) => {
    ws.on('message', (m) => JSON.parse(m.toString()).event === 'ready' && resolve());
    ws.on('error', reject);
  });
  return { ws, events, ready };
}

async function waitFor(check: () => boolean, ms = 3000) {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('живые события', () => {
  it('оператор сразу видит новую заявку, покупатель — подтверждение и сообщения чата', async () => {
    const op = await createApprovedOperator();
    const tourId = await createPublishedTour(op.token);
    const buyer = await loginUser();
    const opWs = connect(op.token);
    const buyerWs = connect(buyer.token);
    await Promise.all([opWs.ready, buyerWs.ready]);

    const o = await createOrder(buyer.token, tourId, 1);
    await mockPay(o.body.order.id);
    await waitFor(() => opWs.events.some((e) => e.event === 'operator.order_new' && e.data.id === o.body.order.id));

    await api('POST', `/api/v1/operator/orders/${o.body.order.id}/confirm`, { token: op.token });
    await waitFor(() => buyerWs.events.some((e) => e.event === 'order.updated' && e.data.status === 'confirmed'));
    await waitFor(() => buyerWs.events.some((e) => e.event === 'chat.message' && e.data.systemEvent === 'order_confirmed'));

    const chats = await api('GET', '/api/v1/chats?as=operator', { token: op.token });
    await api('POST', `/api/v1/chats/${chats.body.items[0].id}/messages`, { token: op.token, body: { text: 'Пришлите, пожалуйста, данные паспортов' } });
    await waitFor(() => buyerWs.events.some((e) => e.event === 'chat.message' && e.data.text === 'Пришлите, пожалуйста, данные паспортов'));

    opWs.ws.close();
    buyerWs.ws.close();
  });

  it('без токена соединение закрывается', async () => {
    const ws = new WebSocket(`${base}/ws`);
    const code = await new Promise<number>((resolve) => ws.on('close', (c) => resolve(c)));
    expect(code).toBe(4401);
  });
});
