import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { dateTime, money, paymentStatus, payoutStatus } from '../format';
import { Badge, ErrorBox, Loading, PageHead, Tabs } from '../ui';

interface Payment {
  id: string;
  orderId: string;
  orderNumber: number;
  method: string;
  status: string;
  buyerAmountKzt: number;
  operatorAmountKzt: number;
  feeAmountKzt: number;
  refundedKzt: number;
  payoutStatus: string | null;
  createdAt: string;
}

const methods: Record<string, string> = { card: 'Карта', kaspi: 'Kaspi', apple_pay: 'Apple Pay', google_pay: 'Google Pay' };

/** Платежи и возвраты (ТЗ, раздел 6). Возврат делается со страницы заказа. */
export function Payments() {
  const [status, setStatus] = useState('captured');
  const q = useQuery({ queryKey: ['payments', status], queryFn: () => api.get<{ items: Payment[] }>(`/payments${status === 'all' ? '' : `?status=${status}`}`) });
  const items = q.data?.items ?? [];
  const totals = items.reduce(
    (s, p) => ({ buyer: s.buyer + p.buyerAmountKzt, fee: s.fee + p.feeAmountKzt, refunded: s.refunded + p.refundedKzt }),
    { buyer: 0, fee: 0, refunded: 0 },
  );
  return (
    <>
      <PageHead title="Платежи и возвраты" sub="Последние 200 платежей выбранного статуса" />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          ['captured', 'Списаны'],
          ['held', 'Удержаны'],
          ['refunded', 'Возвращены'],
          ['partially_refunded', 'Частично возвращены'],
          ['released', 'Холд снят'],
          ['failed', 'Ошибки'],
          ['all', 'Все'],
        ]}
      />
      <div className="kpis">
        <div className="kpi"><span className="label">Сумма покупателей</span><span className="value">{money(totals.buyer)}</span></div>
        <div className="kpi"><span className="label">Сбор платформы</span><span className="value">{money(totals.fee)}</span></div>
        <div className="kpi"><span className="label">Возвращено</span><span className="value">{money(totals.refunded)}</span></div>
        <div className="kpi"><span className="label">Платежей</span><span className="value">{items.length}</span></div>
      </div>
      <div className="card flush">
        {q.isLoading ? (
          <Loading />
        ) : items.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Заказ</th>
                <th>Способ</th>
                <th className="num">Покупатель</th>
                <th className="num">Оператору</th>
                <th className="num">Сбор 4%</th>
                <th className="num">Возврат</th>
                <th>Платёж</th>
                <th>Выплата</th>
                <th>Дата</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/orders/${p.orderId}`}>№ {p.orderNumber}</Link></td>
                  <td>{methods[p.method] ?? p.method}</td>
                  <td className="num">{money(p.buyerAmountKzt)}</td>
                  <td className="num">{money(p.operatorAmountKzt)}</td>
                  <td className="num">{money(p.feeAmountKzt)}</td>
                  <td className="num">{p.refundedKzt ? money(p.refundedKzt) : '—'}</td>
                  <td><Badge v={paymentStatus[p.status]} /></td>
                  <td>{p.payoutStatus ? <Badge v={payoutStatus[p.payoutStatus]} /> : '—'}</td>
                  <td className="muted">{dateTime(p.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">Платежей нет</div>
        )}
      </div>
      <ErrorBox error={q.error} />
    </>
  );
}
