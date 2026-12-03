/**
 * Живые события с сервера (WebSocket): новые сообщения, смена статуса брони.
 * При событии обновляем нужные данные на экранах. Если связь пропала — переподключаемся.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { wsUrl } from '@/api/client';
import type { ChatMessage } from '@/api/types';

export function useRealtime(enabled: boolean) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      const url = wsUrl();
      if (!url || stopped) return;
      ws = new WebSocket(url);
      ws.onopen = () => {
        retry = 1000;
      };
      ws.onmessage = (e) => {
        try {
          const { event, data } = JSON.parse(String(e.data));
          if (event === 'order.updated' || event === 'operator.order_new') {
            qc.invalidateQueries({ queryKey: ['orders'] });
            qc.invalidateQueries({ queryKey: ['order', data.id] });
            qc.invalidateQueries({ queryKey: ['op-orders'] });
            qc.invalidateQueries({ queryKey: ['op-payouts'] });
          }
          if (event === 'chat.message') {
            const m = data as ChatMessage;
            qc.setQueryData<ChatMessage[]>(['messages', m.chatId], (old) =>
              old && !old.some((x) => x.id === m.id) ? [...old, m] : old,
            );
            qc.invalidateQueries({ queryKey: ['chats'] });
            qc.invalidateQueries({ queryKey: ['op-chats'] });
          }
        } catch {
          /* пропускаем непонятное сообщение */
        }
      };
      ws.onclose = () => {
        if (stopped) return;
        timer = setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30_000);
      };
    };

    connect();
    // Вернулись в приложение — обновляем данные, которые могли устареть, пока оно было свёрнуто.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        qc.invalidateQueries({ queryKey: ['orders'] });
        qc.invalidateQueries({ queryKey: ['chats'] });
        qc.invalidateQueries({ queryKey: ['op-account'] });
        qc.invalidateQueries({ queryKey: ['op-orders'] });
        if (!ws || ws.readyState === WebSocket.CLOSED) connect();
      }
    });

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      ws?.close();
      sub.remove();
    };
  }, [enabled, qc]);
}
