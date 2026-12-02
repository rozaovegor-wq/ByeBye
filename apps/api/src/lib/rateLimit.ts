import { isTest } from '../config.js';

/** Ограничение частоты запросов к маршруту. В автотестах отключено: все запросы идут с одного адреса. */
export function limit(max: number, timeWindow: string) {
  return { rateLimit: isTest ? false : { max, timeWindow } };
}
