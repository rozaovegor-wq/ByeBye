import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { dateTime } from '../format';
import { ErrorBox, Loading, PageHead, ReasonDialog } from '../ui';

interface User {
  id: string;
  phone: string | null;
  name: string | null;
  status: 'active' | 'blocked' | 'deleted';
  createdAt: string;
}

const status: Record<User['status'], [string, string]> = {
  active: ['Активен', 'success'],
  blocked: ['Заблокирован', 'danger'],
  deleted: ['Удалил аккаунт', 'muted'],
};

export function Users() {
  const qc = useQueryClient();
  const [phone, setPhone] = useState('');
  const [blocking, setBlocking] = useState<User | null>(null);
  const q = useQuery({ queryKey: ['users', phone], queryFn: () => api.get<{ items: User[] }>(`/users${phone ? `?phone=${encodeURIComponent(phone)}` : ''}`) });
  const unblock = async (u: User) => {
    await api.post(`/users/${u.id}/block`, { blocked: false });
    qc.invalidateQueries({ queryKey: ['users'] });
  };
  return (
    <>
      <PageHead title="Пользователи" sub="Последние 100 по дате регистрации">
        <input className="input" placeholder="Поиск по телефону" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Поиск по телефону" />
      </PageHead>
      <div className="card flush">
        {q.isLoading ? (
          <Loading />
        ) : q.data?.items.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Имя</th>
                <th>Телефон</th>
                <th>Зарегистрирован</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((u) => (
                <tr key={u.id}>
                  <td>{u.name ?? '—'}</td>
                  <td>{u.phone ?? '—'}</td>
                  <td className="muted">{dateTime(u.createdAt)}</td>
                  <td><span className={`badge ${status[u.status][1]}`}>{status[u.status][0]}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    {u.status === 'active' && <button className="btn" onClick={() => setBlocking(u)}>Заблокировать</button>}
                    {u.status === 'blocked' && <button className="btn" onClick={() => unblock(u)}>Разблокировать</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">Никого не нашли</div>
        )}
      </div>
      <ErrorBox error={q.error} />
      {blocking && (
        <ReasonDialog
          title={`Заблокировать ${blocking.name ?? blocking.phone}`}
          confirm="Заблокировать"
          danger
          extra={<div className="muted small">Пользователь выйдет из приложения на всех устройствах и не сможет войти.</div>}
          onCancel={() => setBlocking(null)}
          onSubmit={async (reason) => {
            await api.post(`/users/${blocking.id}/block`, { blocked: true, reason });
            setBlocking(null);
            qc.invalidateQueries({ queryKey: ['users'] });
          }}
        />
      )}
    </>
  );
}
