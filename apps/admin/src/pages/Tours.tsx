import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fileLink } from '../api';
import { dateTime, day, dest, included, meals, money, tourStatus } from '../format';
import { Badge, ErrorBox, Loading, PageHead, ReasonDialog, Tabs } from '../ui';

type Status = 'moderation' | 'on_sale' | 'changes_requested' | 'sold_out' | 'expired' | 'withdrawn' | 'draft';

interface AdminTour {
  id: string;
  status: Status;
  moderationComment: string | null;
  destination: { country: string | null; resort: string | null } | null;
  departureCity: { name: string } | null;
  hotelName: string | null;
  hotelStars: number | null;
  departureDate: string | null;
  returnDate: string | null;
  nights: number | null;
  mealPlan: string | null;
  included: string[];
  includedCustom: string | null;
  description: string | null;
  operatorPriceKzt: number | null;
  buyerPriceKzt: number | null;
  seatsTotal: number | null;
  seatsSold: number;
  viewsCount: number;
  offerValidUntil: string | null;
  publishedAt: string | null;
  photos: { fileId: string; url: string }[];
  operator: { id: string; name: string };
}

/** Модерация туров (ТЗ, раздел 6). Проверяем: фото соответствуют отелю, даты и цена реальные, указано, что входит. */
export function Tours() {
  const [params] = useSearchParams();
  const operatorId = params.get('operatorId');
  const [status, setStatus] = useState<Status>(operatorId ? 'on_sale' : 'moderation');
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ['tours', status, operatorId],
    queryFn: () => api.get<{ items: AdminTour[] }>(`/tours?status=${status}${operatorId ? `&operatorId=${operatorId}` : ''}`),
  });
  return (
    <>
      <PageHead title="Туры" sub={operatorId ? 'Туры одного оператора' : 'Проверяем: фото соответствуют отелю, даты и цена реальные, указано, что входит в тур'} />
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          ['moderation', 'На модерации'],
          ['on_sale', 'В продаже'],
          ['changes_requested', 'На доработке'],
          ['sold_out', 'Распроданы'],
          ['expired', 'Завершены'],
          ['withdrawn', 'Сняты'],
        ]}
      />
      <div className="card flush">
        {list.isLoading ? (
          <Loading />
        ) : list.data?.items.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Тур</th>
                <th>Оператор</th>
                <th>Даты</th>
                <th className="num">Цена оператора</th>
                <th className="num">Места</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((t) => (
                <tr key={t.id} className="clickable" onClick={() => navigate(`/tours/${t.id}`)}>
                  <td>
                    <b>{dest(t.destination)}</b>
                    <div className="muted small">{t.hotelName} {t.hotelStars ? `${t.hotelStars}★` : ''} · {t.photos.length} фото</div>
                  </td>
                  <td>{t.operator.name}</td>
                  <td>{day(t.departureDate)} – {day(t.returnDate)}</td>
                  <td className="num">{money(t.operatorPriceKzt)}</td>
                  <td className="num">{t.seatsSold} / {t.seatsTotal ?? '—'}</td>
                  <td><Badge v={tourStatus[t.status]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="empty">Здесь пусто</div>
        )}
      </div>
      <ErrorBox error={list.error} />
    </>
  );
}

export function TourDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['tour', id], queryFn: () => api.get<AdminTour>(`/tours/${id}`) });
  const [dialog, setDialog] = useState<'changes' | 'withdraw' | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['tours'] });
    qc.invalidateQueries({ queryKey: ['tour', id] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const publish = useMutation({
    mutationFn: () => api.post(`/tours/${id}/publish`),
    onSuccess: () => {
      refresh();
      navigate('/tours');
    },
  });

  if (q.isLoading) return <Loading />;
  if (!q.data) return <div className="empty">Тур не найден</div>;
  const t = q.data;
  return (
    <>
      <PageHead title={dest(t.destination)} sub={`${t.hotelName ?? ''} ${t.hotelStars ? `· ${t.hotelStars}★` : ''}`}>
        <Badge v={tourStatus[t.status]} />
      </PageHead>
      <Link to="/tours">← Все туры</Link>
      {t.moderationComment && <div className="note warn">Комментарий: {t.moderationComment}</div>}
      <div className="row">
        {t.status === 'moderation' && (
          <>
            <button className="btn primary" disabled={publish.isPending} onClick={() => publish.mutate()}>Опубликовать</button>
            <button className="btn" onClick={() => setDialog('changes')}>Вернуть на доработку</button>
          </>
        )}
        {(t.status === 'on_sale' || t.status === 'sold_out' || t.status === 'moderation') && (
          <button className="btn danger" onClick={() => setDialog('withdraw')}>Снять с продажи</button>
        )}
      </div>
      <ErrorBox error={publish.error} />
      <div className="card stack">
        <div className="photos">
          {t.photos.map((p) => (
            <a key={p.fileId} href={fileLink(p.url)} target="_blank" rel="noreferrer">
              <img src={fileLink(p.url)} alt="Фото отеля" />
            </a>
          ))}
          {!t.photos.length && <span className="muted">Нет фото</span>}
        </div>
      </div>
      <div className="grid2">
        <div className="card stack">
          <h2>Условия</h2>
          <dl className="props">
            <dt>Оператор</dt><dd><Link to={`/operators/${t.operator.id}`}>{t.operator.name}</Link></dd>
            <dt>Вылет из</dt><dd>{t.departureCity?.name ?? '—'}</dd>
            <dt>Даты</dt><dd>{day(t.departureDate)} – {day(t.returnDate)} · {t.nights ?? '—'} ноч.</dd>
            <dt>Питание</dt><dd>{t.mealPlan ? meals[t.mealPlan] : '—'}</dd>
            <dt>Входит</dt><dd>{[...t.included.map((k) => included[k] ?? k), t.includedCustom].filter(Boolean).join(', ') || '—'}</dd>
            <dt>Предложение до</dt><dd>{dateTime(t.offerValidUntil)}</dd>
            <dt>Опубликован</dt><dd>{dateTime(t.publishedAt)}</dd>
          </dl>
        </div>
        <div className="card stack">
          <h2>Цена и места</h2>
          <dl className="props">
            <dt>Цена оператора</dt><dd>{money(t.operatorPriceKzt)}</dd>
            <dt>Цена для покупателя</dt><dd>{money(t.buyerPriceKzt)}</dd>
            <dt>Мест продано</dt><dd>{t.seatsSold} из {t.seatsTotal ?? '—'}</dd>
            <dt>Просмотров</dt><dd>{t.viewsCount}</dd>
          </dl>
          {t.description && (
            <>
              <h3>Описание</h3>
              <div style={{ whiteSpace: 'pre-wrap' }}>{t.description}</div>
            </>
          )}
        </div>
      </div>
      {dialog && (
        <ReasonDialog
          title={dialog === 'changes' ? 'Вернуть тур на доработку' : 'Снять тур с продажи'}
          label={dialog === 'changes' ? 'Что исправить (оператор увидит этот текст)' : 'Причина'}
          confirm={dialog === 'changes' ? 'Вернуть' : 'Снять'}
          danger={dialog === 'withdraw'}
          onCancel={() => setDialog(null)}
          onSubmit={async (text) => {
            if (dialog === 'changes') await api.post(`/tours/${t.id}/request-changes`, { comment: text });
            else await api.post(`/tours/${t.id}/withdraw`, { reason: text });
            setDialog(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
