/**
 * SMS и push-уведомления. Пока нет договоров, сообщения пишутся в журнал сервера.
 * Реальные сервисы подключаются отдельными классами с теми же методами.
 */
import { config, isTest } from '../config.js';

export interface SmsProvider {
  send(phone: string, text: string): Promise<void>;
}

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushProvider {
  send(tokens: string[], message: PushMessage): Promise<void>;
}

class ConsoleSms implements SmsProvider {
  readonly sent: { phone: string; text: string }[] = [];
  async send(phone: string, text: string) {
    this.sent.push({ phone, text });
    // eslint-disable-next-line no-console
    if (!isTest) console.log(`[SMS → ${phone}] ${text}`);
  }
}

class ConsolePush implements PushProvider {
  readonly sent: { tokens: string[]; message: PushMessage }[] = [];
  async send(tokens: string[], message: PushMessage) {
    this.sent.push({ tokens, message });
    // eslint-disable-next-line no-console
    if (!isTest) console.log(`[PUSH → ${tokens.length} устр.] ${message.title}: ${message.body}`);
  }
}

export const consoleSms = new ConsoleSms();
export const consolePush = new ConsolePush();

export function getSmsProvider(): SmsProvider {
  return config.SMS_PROVIDER === 'console' ? consoleSms : consoleSms;
}

export function getPushProvider(): PushProvider {
  return config.PUSH_PROVIDER === 'console' ? consolePush : consolePush;
}
