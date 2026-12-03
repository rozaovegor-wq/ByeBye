import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, setOnUnauthorized, token, wsLink } from './api';
import logo from './assets/logo-icon.png';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Operators, OperatorDetail } from './pages/Operators';
import { Tours, TourDetail } from './pages/Tours';
import { Disputes, DisputeDetail } from './pages/Disputes';
import { Orders, OrderDetail } from './pages/Orders';
import { Payments } from './pages/Payments';
import { Support } from './pages/Support';
import { Users } from './pages/Users';
import { Settings } from './pages/Settings';
import { Audit } from './pages/Audit';

export interface Me {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'moderator' | 'support' | 'finance';
  totpEnabled: boolean;
}

interface Dash {
  counts: { operatorsPending: number; toursModeration: number; disputesOpen: number };
  awaitingOperatorOrders: number;
}

/** Живые события: новые сообщения в поддержку и смена статусов заказов обновляют экраны сами. */
function useRealtime(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      const url = wsLink();
      if (!url || stopped) return;
      ws = new WebSocket(url);
      ws.onmessage = (e) => {
        const { event } = JSON.parse(String(e.data));
        if (event === 'chat.message') qc.invalidateQueries({ queryKey: ['support'] });
        if (event === 'order.updated') {
          qc.invalidateQueries({ queryKey: ['dashboard'] });
          qc.invalidateQueries({ queryKey: ['orders'] });
          qc.invalidateQueries({ queryKey: ['disputes'] });
        }
      };
      ws.onclose = () => {
        if (!stopped) timer = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [enabled, qc]);
}

const NAV: { to: string; label: string; roles: Me['role'][]; count?: (d: Dash) => number }[] = [
  { to: '/', label: 'Показатели', roles: ['admin', 'moderator', 'support', 'finance'] },
  { to: '/operators', label: 'Проверка операторов', roles: ['admin', 'moderator'], count: (d) => d.counts.operatorsPending },
  { to: '/tours', label: 'Туры на модерации', roles: ['admin', 'moderator'], count: (d) => d.counts.toursModeration },
  { to: '/disputes', label: 'Жалобы и споры', roles: ['admin', 'support', 'finance'], count: (d) => d.counts.disputesOpen },
  { to: '/orders', label: 'Заказы', roles: ['admin', 'support', 'finance'] },
  { to: '/payments', label: 'Платежи и возвраты', roles: ['admin', 'finance'] },
  { to: '/support', label: 'Поддержка', roles: ['admin', 'support'] },
  { to: '/users', label: 'Пользователи', roles: ['admin', 'support'] },
  { to: '/audit', label: 'Журнал действий', roles: ['admin'] },
  { to: '/settings', label: 'Настройки', roles: ['admin', 'moderator', 'support', 'finance'] },
];

export function App() {
  const [authed, setAuthed] = useState(!!token.get());
  const qc = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthed(false);
      qc.clear();
    });
  }, [qc]);

  const me = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/me'), enabled: authed });
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dash>('/dashboard'), enabled: authed, refetchInterval: 60_000 });
  useRealtime(authed);

  if (!authed) return <Login onDone={() => setAuthed(true)} />;
  if (!me.data) return <div className="empty">Загрузка…</div>;
  const role = me.data.role;
  const can = (roles: Me['role'][]) => role === 'admin' || roles.includes(role);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src={logo} alt="" />
          <span>
            <span className="bye1">Bye</span>
            <span className="bye2">Bye</span> · Админ
          </span>
        </div>
        {NAV.filter((n) => can(n.roles)).map((n) => {
          const c = n.count && dash.data ? n.count(dash.data) : 0;
          return (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
              {n.label}
              {c > 0 && <span className="nav-count">{c}</span>}
            </NavLink>
          );
        })}
        <div className="spacer" />
        <div className="who">
          {me.data.name}
          <br />
          {me.data.email}
        </div>
        <button
          className="btn ghost"
          onClick={() => {
            token.clear();
            qc.clear();
            setAuthed(false);
            navigate('/');
          }}
        >
          Выйти
        </button>
      </aside>
      <main className="main">
        {!me.data.totpEnabled && (
          <div className="note warn">
            Двухфакторная проверка не включена. Включите её в разделе <NavLink to="/settings">Настройки</NavLink> — без неё вход в админку защищён только паролем.
          </div>
        )}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          {can(['moderator']) && <Route path="/operators" element={<Operators />} />}
          {can(['moderator', 'support', 'finance']) && <Route path="/operators/:id" element={<OperatorDetail canAct={can(['moderator'])} />} />}
          {can(['moderator']) && <Route path="/tours" element={<Tours />} />}
          {can(['moderator']) && <Route path="/tours/:id" element={<TourDetail />} />}
          {can(['support', 'finance']) && <Route path="/disputes" element={<Disputes />} />}
          {can(['support', 'finance']) && <Route path="/disputes/:id" element={<DisputeDetail canMoney={can(['finance'])} />} />}
          {can(['support', 'finance']) && <Route path="/orders" element={<Orders />} />}
          {can(['support', 'finance']) && <Route path="/orders/:id" element={<OrderDetail canMoney={can(['finance'])} />} />}
          {can(['finance']) && <Route path="/payments" element={<Payments />} />}
          {can(['support']) && <Route path="/support" element={<Support />} />}
          {can(['support']) && <Route path="/users" element={<Users />} />}
          {can([]) && <Route path="/audit" element={<Audit />} />}
          <Route path="/settings" element={<Settings me={me.data} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
