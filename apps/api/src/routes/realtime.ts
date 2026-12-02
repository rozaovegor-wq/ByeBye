import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { verifyAccessToken } from '../lib/tokens.js';
import { ADMIN_CHANNEL, subscribe, userChannel } from '../services/realtime.js';

/**
 * WebSocket /ws?token=<access_token>. События: chat.message, order.updated, operator.order_new.
 * Сотрудники админки подключаются со своим токеном и получают события поддержки и заказов.
 */
export async function realtimeRoutes(app: FastifyInstance) {
  app.get('/ws', { websocket: true }, async (socket, req) => {
    const token = (req.query as Record<string, string | undefined>).token;
    const claims = token ? await verifyAccessToken(token) : null;
    if (!claims) {
      socket.close(4401, 'unauthorized');
      return;
    }
    if (claims.kind === 'admin') {
      const admin = await prisma.adminUser.findUnique({ where: { id: claims.sub } });
      if (!admin || admin.disabled) return socket.close(4401, 'unauthorized');
      subscribe(ADMIN_CHANNEL, socket);
    } else {
      const user = await prisma.user.findUnique({ where: { id: claims.sub } });
      if (!user || user.status !== 'active') return socket.close(4401, 'unauthorized');
      subscribe(userChannel(user.id), socket);
    }
    socket.send(JSON.stringify({ event: 'ready', data: {} }));
    // Простейший пинг, чтобы соединение не закрывали прокси.
    const ping = setInterval(() => socket.readyState === socket.OPEN && socket.ping(), 30_000);
    socket.on('close', () => clearInterval(ping));
  });
}
