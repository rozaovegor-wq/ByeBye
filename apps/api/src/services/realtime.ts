/**
 * Живые события по WebSocket: новые сообщения в чате, смена статуса заказа.
 * Если сервер запущен в нескольких копиях, сюда добавляется общая шина (например, Redis pub/sub).
 */
import type { WebSocket } from 'ws';

type Channel = string; // `user:<id>` | `admin`

const sockets = new Map<Channel, Set<WebSocket>>();

export function subscribe(channel: Channel, ws: WebSocket) {
  let set = sockets.get(channel);
  if (!set) sockets.set(channel, (set = new Set()));
  set.add(ws);
  ws.on('close', () => {
    set!.delete(ws);
    if (set!.size === 0) sockets.delete(channel);
  });
}

export function emit(channels: Channel[], event: string, data: unknown) {
  const payload = JSON.stringify({ event, data });
  for (const ch of new Set(channels)) {
    for (const ws of sockets.get(ch) ?? []) {
      if (ws.readyState === ws.OPEN) ws.send(payload);
    }
  }
}

export const userChannel = (userId: string) => `user:${userId}`;
export const ADMIN_CHANNEL = 'admin';
