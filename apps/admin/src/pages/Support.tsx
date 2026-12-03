import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fileLink } from '../api';
import { dateTime } from '../format';
import { ErrorBox, Loading, PageHead } from '../ui';

export interface Msg {
  id: string;
  sender: 'buyer' | 'operator' | 'support' | 'system';
  text: string | null;
  flagged?: boolean;
  attachments: { fileId: string; url: string; mime: string; sizeBytes: number }[];
  sentAt: string;
}

const who: Record<string, string> = { buyer: 'Покупатель', operator: 'Оператор', support: 'Поддержка', system: '' };

export function MessageList({ items, mine = 'support' }: { items: Msg[]; mine?: Msg['sender'] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: ref.current.scrollHeight });
  }, [items.length]);
  if (!items.length) return <div className="empty">Сообщений нет</div>;
  return (
    <div className="chat" ref={ref}>
      {items.map((m) => (
        <div key={m.id} className={`msg ${m.sender === 'system' ? 'system' : m.sender === mine ? 'me' : ''} ${m.flagged ? 'flagged' : ''}`}>
          {m.text}
          {m.attachments.map((a) => (
            <div key={a.fileId}>
              <a href={fileLink(a.url)} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>
                {a.mime.startsWith('image/') ? 'Фото' : 'Документ'} · {Math.max(1, Math.round(a.sizeBytes / 1024))} КБ
              </a>
            </div>
          ))}
          <div className="meta">
            {who[m.sender]} {who[m.sender] && '·'} {dateTime(m.sentAt)}
            {m.flagged && ' · похоже на контакт вне платформы'}
          </div>
        </div>
      ))}
    </div>
  );
}

interface SupportChat {
  id: string;
  user: { id: string; name: string | null; phone: string | null };
  lastMessage: Msg | null;
  lastMessageAt: string;
}

/** Чат поддержки: обращения покупателей и операторов. Новые сообщения приходят в реальном времени. */
export function Support() {
  const qc = useQueryClient();
  const chats = useQuery({ queryKey: ['support'], queryFn: () => api.get<{ items: SupportChat[] }>('/support/chats') });
  const [active, setActive] = useState<string | null>(null);
  const [text, setText] = useState('');
  const messages = useQuery({
    queryKey: ['support', active],
    enabled: !!active,
    queryFn: () => api.get<{ items: Msg[] }>(`/support/chats/${active}/messages`),
  });
  const send = useMutation({
    mutationFn: () => api.post(`/support/chats/${active}/messages`, { text }),
    onSuccess: () => {
      setText('');
      qc.invalidateQueries({ queryKey: ['support'] });
    },
  });
  const current = chats.data?.items.find((c) => c.id === active);

  return (
    <>
      <PageHead title="Поддержка" sub="Обращения пользователей приложения" />
      <div className="grid2" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)' }}>
        <div className="card flush">
          {chats.isLoading ? (
            <Loading />
          ) : chats.data?.items.length ? (
            <table className="table">
              <tbody>
                {chats.data.items.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => setActive(c.id)} style={c.id === active ? { background: 'var(--primary-soft)' } : undefined}>
                    <td>
                      <div className="between">
                        <b>{c.user.name ?? c.user.phone ?? '—'}</b>
                        <span className="muted small">{dateTime(c.lastMessageAt)}</span>
                      </div>
                      <div className="muted small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 280 }}>
                        {c.lastMessage?.sender === 'support' ? 'Вы: ' : ''}
                        {c.lastMessage?.text ?? ''}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="empty">Обращений нет</div>
          )}
        </div>
        <div className="card stack">
          {!active ? (
            <div className="empty">Выберите обращение слева</div>
          ) : (
            <>
              <div className="between">
                <h2>{current?.user.name ?? '—'}</h2>
                <span className="muted">{current?.user.phone}</span>
              </div>
              {messages.isLoading ? <Loading /> : <MessageList items={messages.data?.items ?? []} />}
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (text.trim()) send.mutate();
                }}
              >
                <input className="input" style={{ flex: 1 }} placeholder="Ответ пользователю" value={text} onChange={(e) => setText(e.target.value)} aria-label="Ответ пользователю" />
                <button className="btn primary" disabled={!text.trim() || send.isPending}>Отправить</button>
              </form>
              <ErrorBox error={send.error} />
            </>
          )}
        </div>
      </div>
    </>
  );
}
