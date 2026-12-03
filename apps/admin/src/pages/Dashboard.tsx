import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { money } from '../format';
import { ErrorBox, Loading, PageHead } from '../ui';

interface Dash {
  toursSoldWeek: number;
  feeWeekKzt: number;
  activeOperators: number;
  awaitingOperatorOrders: number;
  counts: { operatorsPending: number; toursModeration: number; disputesOpen: number };
}

export function Dashboard() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dash>('/dashboard'), refetchInterval: 30_000 });
  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const d = q.data;
  return (
    <>
      <PageHead title="Показатели" sub="Казахстан · за последние 7 дней" />
      <div className="kpis">
        <div className="kpi"><span className="label">Продано туров за неделю</span><span className="value">{d.toursSoldWeek}</span></div>
        <div className="kpi"><span className="label">Сервисный сбор 4% за неделю</span><span className="value">{money(d.feeWeekKzt)}</span></div>
        <div className="kpi"><span className="label">Активных операторов</span><span className="value">{d.activeOperators}</span></div>
        <div className="kpi"><span className="label">Брони без ответа оператора</span><span className={`value ${d.awaitingOperatorOrders ? 'alert' : ''}`}>{d.awaitingOperatorOrders}</span></div>
      </div>
      <div className="grid2">
        <div className="card stack">
          <h2>Ждут действий</h2>
          <div className="between"><Link to="/operators">Заявки операторов на проверку</Link><b>{d.counts.operatorsPending}</b></div>
          <div className="between"><Link to="/tours">Туры на модерации</Link><b>{d.counts.toursModeration}</b></div>
          <div className="between"><Link to="/disputes">Открытые споры</Link><b>{d.counts.disputesOpen}</b></div>
          <div className="between"><Link to="/orders?status=awaiting_operator">Брони ждут ответа оператора</Link><b>{d.awaitingOperatorOrders}</b></div>
        </div>
        <div className="card stack">
          <h2>Как устроены деньги</h2>
          <div className="muted">
            Покупатель платит цену оператора + 4%. Пока оператор не подтвердил бронь (до 30 минут), деньги заблокированы на карте. После подтверждения оператор
            сразу получает свою цену, платформа оставляет сбор. Если оператор отказал или не ответил — блокировка снимается автоматически.
          </div>
        </div>
      </div>
    </>
  );
}
