import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, fileLink } from '../api';
import { dateTime, day, docKind, operatorStatus } from '../format';
import { Badge, ErrorBox, Loading, PageHead, ReasonDialog, Tabs } from '../ui';

type Status = 'pending_review' | 'approved' | 'rejected' | 'suspended' | 'draft';

interface OperatorRow {
  id: string;
  companyName: string;
  bin: string;
  status: Status;
  submittedAt: string | null;
  documentsUploaded: number;
  insuranceValidUntil: string | null;
  pendingDocuments: number;
}

interface OperatorFull {
  id: string;
  companyName: string;
  bin: string;
  status: Status;
  rejectionReason: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  insuranceValidUntil: string | null;
  members: { userId: string; name: string | null; phone: string | null; role: string }[];
  documents: { id: string; kind: string; status: 'uploaded' | 'approved' | 'rejected'; url: string; validUntil: string | null; rejectionReason: string | null; uploadedAt: string }[];
  stats: { ratingAvg: number | null; reviewsCount: number; toursSold: number; cancelRate: number };
}

const docStatus: Record<string, [string, 'info' | 'success' | 'danger']> = {
  uploaded: ['Ждёт проверки', 'info'],
  approved: ['Проверен', 'success'],
  rejected: ['Не принят', 'danger'],
};

/** Проверка операторов (ТЗ, раздел 6): заявки, документы, решения. */
export function Operators() {
  const [status, setStatus] = useState<Status>('pending_review');
  const [q, setQ] = useState('');
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ['operators', status, q],
    queryFn: () => api.get<{ items: OperatorRow[] }>(`/operators?status=${status}${q ? `&q=${encodeURIComponent(q)}` : ''}`),
  });
  return (
    <>
      <PageHead title="Проверка операторов" sub="Документы: регистрация, право на деятельность, страховой полис, реквизиты">
        <input className="input" placeholder="Название или БИН" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск оператора" />
      </PageHead>
      <Tabs
        value={status}
        onChange={setStatus}
        options={[
          ['pending_review', 'Ждут проверки'],
          ['approved', 'Одобрены'],
          ['rejected', 'Отклонены'],
          ['suspended', 'Приостановлены'],
          ['draft', 'Не отправили'],
        ]}
      />
      <div className="card flush">
        {list.isLoading ? (
          <Loading />
        ) : list.data?.items.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Оператор</th>
                <th>БИН</th>
                <th>Подана</th>
                <th>Документы</th>
                <th>Полис до</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {list.data.items.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => navigate(`/operators/${o.id}`)}>
                  <td><Link to={`/operators/${o.id}`} onClick={(e) => e.stopPropagation()}><b>{o.companyName}</b></Link></td>
                  <td>{o.bin}</td>
                  <td className="muted">{dateTime(o.submittedAt)}</td>
                  <td>
                    {o.documentsUploaded} из 4
                    {o.pendingDocuments > 0 && o.status === 'approved' && <span className="badge info" style={{ marginLeft: 8 }}>новый документ</span>}
                  </td>
                  <td>{day(o.insuranceValidUntil)}</td>
                  <td><Badge v={operatorStatus[o.status]} /></td>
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

export function OperatorDetail({ canAct }: { canAct: boolean }) {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['operator', id], queryFn: () => api.get<OperatorFull>(`/operators/${id}`) });
  const [dialog, setDialog] = useState<null | { kind: 'reject' | 'suspend' | 'doc-reject'; docId?: string }>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['operator', id] });
    qc.invalidateQueries({ queryKey: ['operators'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const act = useMutation({ mutationFn: (path: string) => api.post(path), onSuccess: refresh });

  if (q.isLoading) return <Loading />;
  if (!q.data) return <ErrorBox error={q.error} />;
  const o = q.data;
  const latest = new Map<string, OperatorFull['documents'][number]>();
  for (const d of o.documents) if (!latest.has(d.kind)) latest.set(d.kind, d);
  const older = o.documents.filter((d) => latest.get(d.kind)?.id !== d.id);

  return (
    <>
      <PageHead title={o.companyName} sub={`БИН ${o.bin}`}>
        <Badge v={operatorStatus[o.status]} />
      </PageHead>
      <Link to="/operators">← Все операторы</Link>
      {o.rejectionReason && <div className="note danger">Причина: {o.rejectionReason}</div>}

      {canAct && (
        <div className="row">
          {o.status === 'pending_review' && (
            <>
              <button className="btn primary" disabled={act.isPending} onClick={() => act.mutate(`/operators/${o.id}/approve`)}>Одобрить</button>
              <button className="btn" onClick={() => setDialog({ kind: 'reject' })}>Отклонить</button>
            </>
          )}
          {(o.status === 'approved' || o.status === 'rejected') && (
            <button className="btn ghost" onClick={() => act.mutate(`/operators/${o.id}/reset-decision`)}>Отменить решение</button>
          )}
          {o.status === 'approved' && <button className="btn danger" onClick={() => setDialog({ kind: 'suspend' })}>Приостановить работу</button>}
        </div>
      )}
      <ErrorBox error={act.error} />

      <div className="grid2">
        <div className="card stack">
          <h2>Компания</h2>
          <dl className="props">
            <dt>Заявка подана</dt><dd>{dateTime(o.submittedAt)}</dd>
            <dt>Одобрен</dt><dd>{dateTime(o.approvedAt)}</dd>
            <dt>Полис действует до</dt><dd>{day(o.insuranceValidUntil)}</dd>
            <dt>Рейтинг</dt><dd>{o.stats.ratingAvg ? `★ ${o.stats.ratingAvg} (${o.stats.reviewsCount})` : '—'}</dd>
            <dt>Туров продано</dt><dd>{o.stats.toursSold}</dd>
            <dt>Доля отмен</dt><dd>{Math.round(o.stats.cancelRate * 100)}%</dd>
          </dl>
          <h3>Сотрудники</h3>
          {o.members.map((m) => (
            <div key={m.userId} className="between">
              <span>{m.name ?? '—'}</span>
              <span className="muted">{m.phone}</span>
            </div>
          ))}
          <Link to={`/tours?operatorId=${o.id}`}>Туры оператора →</Link>
        </div>
        <div className="card stack">
          <h2>Документы</h2>
          <div className="note">Документы открываются в новой вкладке. Каждый просмотр записывается в журнал действий.</div>
          {['registration', 'license', 'insurance', 'bank_details'].map((kind) => {
            const d = latest.get(kind);
            return (
              <div key={kind} className="stack" style={{ gap: 6, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                <div className="between">
                  <b>{docKind[kind]}</b>
                  {d ? <Badge v={docStatus[d.status]} /> : <span className="badge muted">Не загружен</span>}
                </div>
                {d && (
                  <div className="between">
                    <span className="muted small">
                      Загружен {dateTime(d.uploadedAt)}
                      {d.validUntil && ` · действует до ${day(d.validUntil)}`}
                    </span>
                    <div className="row">
                      <a className="btn" href={fileLink(d.url)} target="_blank" rel="noreferrer">Открыть</a>
                      {canAct && o.status === 'approved' && d.status === 'uploaded' && (
                        <>
                          <button className="btn primary" onClick={() => act.mutate(`/documents/${d.id}/approve`)}>Принять</button>
                          <button className="btn" onClick={() => setDialog({ kind: 'doc-reject', docId: d.id })}>Не принять</button>
                        </>
                      )}
                    </div>
                  </div>
                )}
                {d?.rejectionReason && <span className="error">{d.rejectionReason}</span>}
              </div>
            );
          })}
          {older.length > 0 && <span className="muted small">Предыдущих версий документов: {older.length}</span>}
        </div>
      </div>

      {dialog && (
        <ReasonDialog
          title={dialog.kind === 'reject' ? 'Отклонить заявку' : dialog.kind === 'suspend' ? 'Приостановить работу оператора' : 'Не принять документ'}
          confirm={dialog.kind === 'suspend' ? 'Приостановить' : 'Отклонить'}
          danger
          extra={dialog.kind === 'suspend' ? <div className="note warn">Туры оператора перестанут показываться покупателям.</div> : <div className="muted small">Оператор увидит причину в приложении.</div>}
          onCancel={() => setDialog(null)}
          onSubmit={async (reason) => {
            const path = dialog.kind === 'reject' ? `/operators/${o.id}/reject` : dialog.kind === 'suspend' ? `/operators/${o.id}/suspend` : `/documents/${dialog.docId}/reject`;
            await api.post(path, { reason });
            setDialog(null);
            refresh();
          }}
        />
      )}
    </>
  );
}
