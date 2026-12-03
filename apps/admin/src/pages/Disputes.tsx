import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { dateTime, dest, money, orderStatus } from '../format';
import { Badge, ErrorBox, Loading, PageHead, Tabs } from '../ui';
import type { AdminOrder } from './Orders';
import { MessageList, type Msg } from './Support';

type Status = 'open' | 'resolved_refund' | 'resolved_no_refund' | 'closed';
interface Dispute {
  id: string;
  status: Status;
  reason: string;
  openedBy: string;
  resolutionComment?: string | null;
  createdAt: string;
  order: AdminOrder | null;
}

const disputeStatus: Record<Status, [string, 'info' | 'success' | 'muted' | 'warn']> = {
  open: ['Открыт', 'info'],
  resolved_refund: ['Решён: возврат', 'success'],
  resolved_no_refund: ['Решён без возврата', 'muted'],
  closed: ['Закрыт', 'muted'],
};

/** Жалобы и споры (ТЗ, раздел 6): например, оператор отменил подтверждённую бронь. */
export function Disputes() {
  const [status, setStatus] = useState<Status>('open');
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['disputes', status], queryFn: () => api.get<{ items: Dispute[] }>(`/disputes?status=${status}`) });
  return (
    <>
      <PageHead title="Жалобы и споры" />
      <Tabs value={status} onChange={setStatus} options={[['open', 'Открытые'], ['resolved_refund', 'С возвратом'], ['resolved_no_refund', 'Без возврата'], ['closed', 'Закрытые']]} />
      <div className="card flush">
        {q.isLoading ? (
          <Loading />
        ) : q.data?.items.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Причина</th>
                <th>Заказ</th>
                <th>Покупатель</th>
                <th className="num">Сумма</th>
                <th>Открыт</th>
              </tr>
            </thead>
            <tbody>
              {q.data.items.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => navigate(`/disputes/${d.id}`)}>
                  <td><b>{d.reason}</b></td>
                  <td>{d.order ? `№ ${d.order.number} · ${dest(d.order.tour.destination)}` : '—'}</td>
                  <td>{d.order?.buyer.name ?? '—'}</td>
                  <td className="num">{money(d.order?.totalKzt)}</td>
                  <td className="muted">{dateTime(d.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">Споров нет</div>
        )}
      </div>
      <ErrorBox error={q.error} />
    </>
  );
}

export function DisputeDetail({ canMoney }: { canMoney: boolean }) {
  const { id } = useParams();
  const qc = useQueryClient();
  const d = useQuery({ queryKey: ['dispute', id], queryFn: () => api.get<Dispute>(`/disputes/${id}`) });
  const [showChat, setShowChat] = useState(false);
  const chat = useQuery({ queryKey: ['dispute-chat', id], enabled: showChat, queryFn: () => api.get<{ items: Msg[] }>(`/disputes/${id}/chat`) });
  const [refund, setRefund] = useState('');
  const [comment, setComment] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['dispute', id] });
    qc.invalidateQueries({ queryKey: ['disputes'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const hold = useMutation({ mutationFn: () => api.post<{ held: number }>(`/disputes/${id}/hold-payout`), onSuccess: refresh });
  const doRefund = useMutation({ mutationFn: () => api.post(`/disputes/${id}/refund`, { amountKzt: Number(refund), comment: comment || undefined }), onSuccess: refresh });
  const close = useMutation({
    mutationFn: (resolution: Exclude<Status, 'open'>) => api.post(`/disputes/${id}/close`, { resolution, comment: comment || undefined }),
    onSuccess: refresh,
  });

  if (d.isLoading) return <Loading />;
  if (!d.data) return <ErrorBox error={d.error} />;
  const x = d.data;
  const o = x.order;
  return (
    <>
      <PageHead title={x.reason} sub={`Открыт ${dateTime(x.createdAt)}`}>
        <Badge v={disputeStatus[x.status]} />
      </PageHead>
      <Link to="/disputes">← Все споры</Link>
      {o && (
        <div className="card stack">
          <div className="between">
            <h2>Заказ № {o.number}</h2>
            <Badge v={orderStatus[o.status]} />
          </div>
          <dl className="props">
            <dt>Тур</dt><dd>{dest(o.tour.destination)}</dd>
            <dt>Покупатель</dt><dd>{o.buyer.name} · {o.buyer.phone}</dd>
            <dt>Оператор</dt><dd><Link to={`/operators/${o.operator.id}`}>{o.operator.name}</Link></dd>
            <dt>Оплачено</dt><dd>{money(o.totalKzt)} (оператору {money(o.operatorAmountKzt)}, сбор {money(o.feeAmountKzt)})</dd>
          </dl>
          <Link to={`/orders/${o.id}`}>Платежи, выплаты и история заказа →</Link>
        </div>
      )}
      {x.status === 'open' && (
        <div className="card stack">
          <h2>Решение</h2>
          <div className="note">
            По договору оферты оператор, отменивший подтверждённый тур, возвращает покупателю полную сумму. Сбор платформы по умолчанию тоже возвращаем покупателю (ТЗ, вопрос 18).
          </div>
          <div className="row">
            <button className="btn" onClick={() => setShowChat(true)}>Открыть переписку</button>
            {canMoney && (
              <button className="btn" disabled={hold.isPending} onClick={() => hold.mutate()}>Удержать из выплат</button>
            )}
          </div>
          {hold.data && <span className="muted small">Удержано выплат: {hold.data.held}</span>}
          {canMoney && o && (
            <div className="row">
              <input className="input" style={{ width: 180 }} inputMode="numeric" placeholder="Сумма возврата, ₸" value={refund} onChange={(e) => setRefund(e.target.value.replace(/\D/g, ''))} aria-label="Сумма возврата" />
              <button className="btn" onClick={() => setRefund(String(o.totalKzt))}>Вся сумма</button>
              <button className="btn danger" disabled={!refund || doRefund.isPending} onClick={() => window.confirm(`Вернуть покупателю ${money(Number(refund))}?`) && doRefund.mutate()}>
                Вернуть деньги покупателю
              </button>
            </div>
          )}
          <input className="input" placeholder="Комментарий к решению" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Комментарий к решению" />
          <div className="row">
            <button className="btn primary" onClick={() => close.mutate('resolved_refund')}>Закрыть: деньги возвращены</button>
            <button className="btn" onClick={() => close.mutate('resolved_no_refund')}>Закрыть без возврата</button>
          </div>
          <ErrorBox error={hold.error || doRefund.error || close.error} />
        </div>
      )}
      {x.resolutionComment && <div className="note">{x.resolutionComment}</div>}
      {showChat && (
        <div className="card stack">
          <h2>Переписка покупателя с оператором</h2>
          <div className="muted small">Просмотр записан в журнал действий. Сообщения, похожие на контакты вне платформы, выделены красным.</div>
          {chat.isLoading ? <Loading /> : <MessageList items={chat.data?.items ?? []} />}
        </div>
      )}
    </>
  );
}
