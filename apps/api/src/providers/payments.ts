/**
 * Платёжный модуль. Сервер работает только с этим интерфейсом; реальный провайдер
 * (выбирается после договора) подключается отдельным файлом с теми же методами.
 *
 * Поток денег (ТЗ, раздел 3.5):
 *   createPayment  — деньги блокируются на карте покупателя (холд), пока оператор не подтвердит бронь;
 *   capture        — оператор подтвердил: деньги списываются и поступают платформе;
 *   payout         — сразу после capture оператору уходит его цена, у платформы остаётся сбор;
 *   release        — оператор отказал или не успел: холд снимается, деньги остаются у покупателя;
 *   refund         — возврат уже списанных денег (споры).
 */
import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { safeEqual } from '../lib/crypto.js';

export type PaymentMethodCode = 'card' | 'kaspi' | 'apple_pay' | 'google_pay';

export interface CreatePaymentInput {
  paymentId: string;
  orderNumber: number;
  amountKzt: number;
  method: PaymentMethodCode;
  description: string;
}

export interface CreatePaymentResult {
  providerPaymentId: string;
  redirectUrl: string;
}

export type WebhookEventType = 'held' | 'failed' | 'captured' | 'released' | 'refunded';

export interface WebhookEvent {
  eventId: string;
  providerPaymentId: string;
  type: WebhookEventType;
  raw: unknown;
}

export interface PaymentProvider {
  readonly code: string;
  /** Способы оплаты, которые провайдер принимает. Kaspi Red не принимается никогда (решение 2 декабря 2026). */
  readonly methods: PaymentMethodCode[];
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  capture(providerPaymentId: string, amountKzt: number): Promise<void>;
  release(providerPaymentId: string): Promise<void>;
  refund(providerPaymentId: string, amountKzt: number): Promise<void>;
  payout(input: { payoutId: string; operatorId: string; amountKzt: number }): Promise<{ providerPayoutId: string }>;
  /** Проверяет подпись и разбирает уведомление провайдера. Возвращает null, если подпись неверна. */
  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): WebhookEvent | null;
}

/**
 * Тестовый провайдер: настоящих денег нет. Страница оплаты — /api/v1/mock-pay/:paymentId,
 * она присылает серверу подписанное уведомление так же, как это будет делать реальный провайдер.
 */
class MockPaymentProvider implements PaymentProvider {
  readonly code = 'mock';
  readonly methods: PaymentMethodCode[] = ['card', 'kaspi', 'apple_pay', 'google_pay'];
  /** Для тестов: можно заставить следующие вызовы упасть. */
  failNext: { capture?: boolean; payout?: boolean } = {};
  readonly calls: { op: string; args: unknown[] }[] = [];

  async createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult> {
    this.calls.push({ op: 'createPayment', args: [input] });
    return {
      providerPaymentId: `mock_${input.paymentId}`,
      redirectUrl: `${config.PUBLIC_URL}/api/v1/mock-pay/${input.paymentId}`,
    };
  }

  async capture(providerPaymentId: string, amountKzt: number): Promise<void> {
    this.calls.push({ op: 'capture', args: [providerPaymentId, amountKzt] });
    if (this.failNext.capture) {
      this.failNext.capture = false;
      throw new Error('mock capture failed');
    }
  }

  async release(providerPaymentId: string): Promise<void> {
    this.calls.push({ op: 'release', args: [providerPaymentId] });
  }

  async refund(providerPaymentId: string, amountKzt: number): Promise<void> {
    this.calls.push({ op: 'refund', args: [providerPaymentId, amountKzt] });
  }

  async payout(input: { payoutId: string; operatorId: string; amountKzt: number }) {
    this.calls.push({ op: 'payout', args: [input] });
    if (this.failNext.payout) {
      this.failNext.payout = false;
      throw new Error('mock payout failed');
    }
    return { providerPayoutId: `mock_payout_${input.payoutId}` };
  }

  sign(body: string): string {
    return createHmac('sha256', config.PAYMENT_WEBHOOK_SECRET).update(body).digest('hex');
  }

  parseWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): WebhookEvent | null {
    const sig = headers['x-mock-signature'];
    if (typeof sig !== 'string' || !safeEqual(sig, this.sign(rawBody))) return null;
    const body = JSON.parse(rawBody) as { eventId: string; providerPaymentId: string; type: WebhookEventType };
    return { eventId: body.eventId, providerPaymentId: body.providerPaymentId, type: body.type, raw: body };
  }
}

export const mockPayments = new MockPaymentProvider();

export function getPaymentProvider(): PaymentProvider {
  switch (config.PAYMENT_PROVIDER) {
    case 'mock':
    default:
      return mockPayments;
  }
}
