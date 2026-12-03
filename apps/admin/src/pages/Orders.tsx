import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { dateTime, day, dest, money, orderStatus, paymentStatus, payoutStatus } from '../format';
import { Badge, ErrorBox, Loading, PageHead, Tabs } from '../ui';

export interface AdminOrder {
  id: string;
  number: number;
  status: string;
  travelersCount: number;
  tour: { id: string; destination: { country: string | null; resort: string | null } | null; departureDate: string | null; returnDate: string | null; nights: number | null };
  operatorDeadlineAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  totalKzt: number;
  operatorAmountKzt: number;
  feeAmountKzt: number;
  paymentMethod: string;
  firstTravelerName: string;
  buyer: { id: string; name: string | null; phone: string | null };
  operator: { id: string; name: string };
}

interface OrderFull extends AdminOrder {
  payments: { id: string; status: string; method: string; amountKzt: number; refundedKzt: number }[];
  payouts: { id: string; status: string; amountKzt: number; paidAt: string | null; lastError: string | null }[];
  history: { from: string | null; to: string; actor: string; comment: string | null; at: string }[];
  disputes: { id: string; status: string; reason: string }[];
}

const methods: Record<string, string> = { card: 'Карта', kaspi: 'Kaspi', apple_pay: 'Apple Pay', google_pay: 'Google Pay' };
const actors: Record<string, string> = { buyer: 'покупатель', operator: 'оператор', admin: 'сотрудник', system: 'система' };

export function OrdersTable({ items }: { items: AdminOrder[] }) {
  const navigate = useNavigate();
  if (!items.length) return <div className="empty">Заказов нет</div>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>№</th>
          <th>Тур</th>
          <th>Покупатель</th>
          <th>Оператор</th>
          <th className="num">Сумма</th>
          <th>Статус</th>
          <th>Создан</th>
        </tr>
      </thead>
      <tbody>
        {items.map((o) => (
          <tr key={o.id} className="clickable" onClick={() => navigate(`/orders/${o.id}`)}>
            <td><Link to={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()}>{o.number}</Link></td>
            <td>{dest(o.tour.destination)}<div className="muted small">{day(o.tour.departureDate)} · {o.travelersCount} тур.</div></td>
            <td>{o.buyer.name ?? '—'}<div className="muted small">{o.buyer.phone}</div></td>
            <td>{o.operator.name}</td>
            <td className="num">{money(o.totalKzt)}</td>
            <td><Badge v={orderStatus[o.status]} /></td>
            <td className="muted">{dateTime(o.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Orders() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'awaiting_operator';
  const [number, setNumber] = useState('');
  const q = useQuery({
    queryKey: ['orders', status, number],
    queryFn: () => api.get<{ items: AdminOrder[] }>(number ? `/orders?number=${number}` : `/orders?status=${status}`),
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHead title="Заказы">
        <input className="input" placeholder="Номер заказа" inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} aria-label="Номер заказа" />
      </PageHead>
      {!number && (
        <Tabs
          value={status}
          onChange={(v) => setParams({ status: v })}
          options={[
            ['awaiting_operator', 'Ждут оператора'],
            ['confirmed', 'Подтверждены'],
            ['completed', 'Завершены'],
            ['cancelled_by_operator', 'Отменены оператором'],
            ['rejected', 'Отклонены'],
            ['expired', 'Без ответа'],
            ['cancelled_by_buyer', 'Отменены покупателем'],
          ]}
        />
      )}
      <div className="card flush">{q.isLoading ? <Loading /> : <OrdersTable items={q.data?.items ?? []} />}</div>
      <ErrorBox error={q.error} />
    </>
  );
}

export function OrderDetail({ canMoney }: { canMoney: boolean }) {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api.get<OrderFull>(`/orders/${id}`) });
  const [refund, setRefund] = useState('');
  const [comment, setComment] = useState('');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['order', id] });
    qc.invalidateQueries({ queryKey: ['payments'] });
  };
  const doRefund = useMutation({
    mutationFn: () => api.post(`/orders/${id}/refund`, { amountKzt: Number(refund), comment: comment || undefined }),
    onSuccess: () => {
      setRefund('');
      setComment('');
      refresh();
    },
  });
  const release = useMutation({ mutationFn: (payoutId: string) => api.post(`/payouts/${payoutId}/release`), onSuccess: refresh });

  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const o = q.data;
  const captured = o.payments.find((p) => ['captured', 'partially_refunded'].includes(p.status));
  const refundable = captured ? captured.amountKzt - captured.refundedKzt : 0;

  return (
    <>
      <PageHead title={`Заказ № ${o.number}`} sub={`${dest(o.tour.destination)} · ${day(o.tour.departureDate)} – ${day(o.tour.returnDate)}`}>
        <Badge v={orderStatus[o.status]} />
      </PageHead>
      <Link to="/orders">← Все заказы</Link>
      {o.disputes.map((d) => (
        <div key={d.id} className="note warn">
          Спор: {d.reason} · <Link to={`/disputes/${d.id}`}>открыть</Link>
        </div>
      ))}
      <div className="grid2">
        <div className="card stack">
          <h2>Заказ</h2>
          <dl className="props">
            <dt>Покупатель</dt><dd>{o.buyer.name ?? '—'} · {o.buyer.phone}</dd>
            <dt>Первый турист</dt><dd>{o.firstTravelerName}</dd>
            <dt>Туристов</dt><dd>{o.travelersCount}</dd>
            <dt>Оператор</dt><dd><Link to={`/operators/${o.operator.id}`}>{o.operator.name}</Link></dd>
            <dt>Срок ответа оператора</dt><dd>{dateTime(o.operatorDeadlineAt)}</dd>
            <dt>Подтверждён</dt><dd>{dateTime(o.confirmedAt)}</dd>
            {o.rejectionReason && (<><dt>Причина</dt><dd>{o.rejectionReason}</dd></>)}
          </dl>
        </div>
        <div className="card stack">
          <h2>Деньги</h2>
          <dl className="props">
            <dt>Оплата покупателя</dt><dd>{money(o.totalKzt)} · {methods[o.paymentMethod] ?? o.paymentMethod}</dd>
            <dt>Доля оператора</dt><dd>{money(o.operatorAmountKzt)}</dd>
            <dt>Сбор платформы</dt><dd>{money(o.feeAmountKzt)}</dd>
          </dl>
          {o.payments.map((p) => (
            <div key={p.id} className="between">
              <span>Платёж · {money(p.amountKzt)}{p.refundedKzt ? ` · возвращено ${money(p.refundedKzt)}` : ''}</span>
              <Badge v={paymentStatus[p.status]} />
            </div>
          ))}
          {o.payouts.map((p) => (
            <div key={p.id} className="between">
              <span>Выплата оператору · {money(p.amountKzt)} {p.paidAt ? `· ${dateTime(p.paidAt)}` : ''}</span>
              <div className="row">
                <Badge v={payoutStatus[p.status]} />
                {canMoney && p.status === 'on_hold' && (
                  <button className="btn" disabled={release.isPending} onClick={() => release.mutate(p.id)}>Отправить выплату</button>
                )}
              </div>
            </div>
          ))}
          {o.payouts.some((p) => p.lastError) && <span className="error">{o.payouts.find((p) => p.lastError)?.lastError}</span>}
          {canMoney && refundable > 0 && (
            <div className="stack" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
              <h3>Возврат покупателю</h3>
              <div className="row">
                <input className="input" style={{ width: 160 }} inputMode="numeric" placeholder={`до ${refundable}`} value={refund} onChange={(e) => setRefund(e.target.value.replace(/\D/g, ''))} aria-label="Сумма возврата" />
                <button className="btn" onClick={() => setRefund(String(refundable))}>Вся сумма</button>
              </div>
              <input className="input" placeholder="Комментарий" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Комментарий к возврату" />
              <button
                className="btn danger"
                disabled={!refund || Number(refund) > refundable || doRefund.isPending}
                onClick={() => window.confirm(`Вернуть покупателю ${money(Number(refund))}?`) && doRefund.mutate()}
              >
                Вернуть {refund ? money(Number(refund)) : ''}
              </button>
              <ErrorBox error={doRefund.error} />
            </div>
          )}
        </div>
      </div>
      <div className="card stack">
        <h2>История</h2>
        {o.history.map((h, i) => (
          <div key={i} className="between">
            <span>
              {orderStatus[h.to]?.[0] ?? h.to}
              {h.comment ? <span className="muted"> · {h.comment}</span> : null}
            </span>
            <span className="muted small">{actors[h.actor]} · {dateTime(h.at)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
