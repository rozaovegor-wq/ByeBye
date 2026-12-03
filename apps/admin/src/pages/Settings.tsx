import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { Me } from '../App';
import { ErrorBox, Loading, PageHead } from '../ui';

interface PlatformSettings {
  fee_rate: number;
  operator_response_minutes: number;
  payment_timeout_minutes: number;
  low_seats_threshold: number;
  payout_rule: string;
  insurance_warning_days: number;
  chat_attachment_retention_days: number;
  new_seller_min_completed: number;
}

const fields: [keyof PlatformSettings, string, string][] = [
  ['fee_rate', 'Сервисный сбор', 'Доля от цены оператора, например 0.04 = 4%. Новая ставка применяется к турам, опубликованным после изменения.'],
  ['operator_response_minutes', 'Срок ответа оператора, минут', 'Сколько минут у оператора на подтверждение брони.'],
  ['payment_timeout_minutes', 'Срок оплаты, минут', 'Сколько минут места держатся за покупателем, пока он платит.'],
  ['low_seats_threshold', 'Порог «Осталось N мест»', 'С какого остатка показывать бейдж.'],
  ['insurance_warning_days', 'Предупреждение о полисе, дней', 'За сколько дней до окончания полиса напоминать оператору.'],
  ['chat_attachment_retention_days', 'Хранение вложений чата, дней', 'Через сколько дней после поездки удалять файлы из переписки (фото паспортов).'],
  ['new_seller_min_completed', 'Бейдж «Новый продавец»', 'Пока у оператора меньше завершённых поездок, чем это число.'],
];

function TwoFactor({ me }: { me: Me }) {
  const qc = useQueryClient();
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const start = useMutation({ mutationFn: () => api.post<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup'), onSuccess: setSetup });
  const enable = useMutation({
    mutationFn: () => api.post('/auth/2fa/enable', { secret: setup!.secret, code }),
    onSuccess: () => {
      setSetup(null);
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
  useEffect(() => {
    if (setup) QRCode.toDataURL(setup.otpauthUrl, { margin: 1, width: 200 }).then(setQr);
  }, [setup]);

  return (
    <div className="card stack">
      <h2>Двухфакторная проверка</h2>
      {me.totpEnabled ? (
        <div className="note">Включена: при входе нужен код из приложения-аутентификатора.</div>
      ) : !setup ? (
        <>
          <div className="muted">Установите на телефон Google Authenticator или аналог, затем отсканируйте QR-код.</div>
          <button className="btn primary" onClick={() => start.mutate()} disabled={start.isPending}>Включить</button>
        </>
      ) : (
        <>
          {qr && <img src={qr} alt="QR-код для приложения-аутентификатора" width={200} height={200} />}
          <div className="muted small">Или введите ключ вручную: <code>{setup.secret}</code></div>
          <div className="row">
            <input className="input" inputMode="numeric" maxLength={6} placeholder="Код из приложения" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Код из приложения" />
            <button className="btn primary" disabled={code.length !== 6 || enable.isPending} onClick={() => enable.mutate()}>Подтвердить</button>
          </div>
        </>
      )}
      <ErrorBox error={start.error || enable.error} />
    </div>
  );
}

interface Admin {
  id: string;
  email: string;
  name: string;
  role: string;
  disabled: boolean;
  totpEnabled: boolean;
}

const roles: Record<string, string> = { admin: 'Администратор', moderator: 'Модератор', support: 'Поддержка', finance: 'Финансы' };

function Staff() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['admins'], queryFn: () => api.get<{ items: Admin[] }>('/admins') });
  const [f, setF] = useState({ email: '', name: '', password: '', role: 'moderator' });
  const create = useMutation({
    mutationFn: () => api.post('/admins', f),
    onSuccess: () => {
      setF({ email: '', name: '', password: '', role: 'moderator' });
      qc.invalidateQueries({ queryKey: ['admins'] });
    },
  });
  return (
    <div className="card stack">
      <h2>Сотрудники</h2>
      {list.data?.items.map((a) => (
        <div key={a.id} className="between">
          <span>{a.name} · <span className="muted">{a.email}</span></span>
          <span className="row">
            <span className="badge info">{roles[a.role]}</span>
            {!a.totpEnabled && <span className="badge warn">без 2FA</span>}
          </span>
        </div>
      ))}
      <h3>Добавить сотрудника</h3>
      <div className="row">
        <input className="input" placeholder="Имя" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Имя" />
        <input className="input" placeholder="Почта" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} aria-label="Почта" />
        <input className="input" placeholder="Пароль, от 12 символов" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} aria-label="Пароль" />
        <select className="select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} aria-label="Роль">
          {Object.entries(roles).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <button className="btn primary" disabled={!f.email || !f.name || f.password.length < 12 || create.isPending} onClick={() => create.mutate()}>Добавить</button>
      </div>
      <ErrorBox error={create.error} />
    </div>
  );
}

export function Settings({ me }: { me: Me }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<PlatformSettings>('/settings') });
  const [draft, setDraft] = useState<Partial<PlatformSettings>>({});
  const save = useMutation({
    mutationFn: () => api.patch<PlatformSettings>('/settings', draft),
    onSuccess: () => {
      setDraft({});
      qc.invalidateQueries({ queryKey: ['settings'] });
    },
  });
  const isAdmin = me.role === 'admin';

  return (
    <>
      <PageHead title="Настройки" />
      <TwoFactor me={me} />
      {q.isLoading ? (
        <Loading />
      ) : q.data ? (
        <div className="card stack">
          <h2>Правила платформы</h2>
          <div className="muted small">Выплата оператору: сразу после подтверждения брони (решение от 2 декабря 2026).</div>
          {fields.map(([key, label, hint]) => (
            <label key={key} className="field" style={{ maxWidth: 520 }}>
              {label}
              <input
                className="input"
                inputMode="decimal"
                disabled={!isAdmin}
                value={String(draft[key] ?? q.data[key])}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value === '' ? '' : Number(e.target.value) })}
              />
              <span className="muted small" style={{ fontWeight: 400 }}>{hint}</span>
            </label>
          ))}
          {isAdmin && (
            <div className="row">
              <button className="btn primary" disabled={!Object.keys(draft).length || save.isPending} onClick={() => save.mutate()}>Сохранить</button>
              {Object.keys(draft).length > 0 && <button className="btn" onClick={() => setDraft({})}>Отменить</button>}
            </div>
          )}
          <ErrorBox error={save.error} />
        </div>
      ) : (
        <ErrorBox error={q.error} />
      )}
      {isAdmin && <Staff />}
    </>
  );
}
