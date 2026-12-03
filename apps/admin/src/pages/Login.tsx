import { useState } from 'react';
import { api, token } from '../api';
import logo from '../assets/logo-icon.png';
import { ErrorBox } from '../ui';

/** Вход сотрудника: почта и пароль, затем код из приложения-аутентификатора, если он включён. */
export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ token?: string; totpRequired?: boolean }>('/auth/login', { email, password, ...(needTotp ? { totp } : {}) });
      if (r.totpRequired) {
        setNeedTotp(true);
        return;
      }
      token.set(r.token!);
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={submit}>
        <div className="brand" style={{ padding: 0 }}>
          <img src={logo} alt="" />
          <span>
            <span className="bye1">Bye</span>
            <span className="bye2">Bye</span> · Админ
          </span>
        </div>
        <h1 style={{ margin: 0, fontSize: 22 }}>Вход для сотрудников</h1>
        {!needTotp ? (
          <>
            <label className="field">
              Почта
              <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </label>
            <label className="field">
              Пароль
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
          </>
        ) : (
          <label className="field">
            Код из приложения-аутентификатора
            <input
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totp}
              onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
              autoFocus
              required
            />
          </label>
        )}
        <ErrorBox error={error} />
        <button className="btn primary" style={{ height: 46, justifyContent: 'center' }} disabled={busy}>
          {needTotp ? 'Подтвердить' : 'Войти'}
        </button>
      </form>
    </div>
  );
}
