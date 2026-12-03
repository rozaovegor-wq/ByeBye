import { useState, type ReactNode } from 'react';
import { ApiError } from './api';

export function Badge({ v }: { v: [string, string] | undefined }) {
  if (!v) return null;
  return <span className={`badge ${v[1]}`}>{v[0]}</span>;
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="row">{children}</div>
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={v === value} className={`tab ${v === value ? 'active' : ''}`} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="error">{error instanceof ApiError ? error.message : 'Ошибка'}</div>;
}

export function Loading() {
  return <div className="empty">Загрузка…</div>;
}

/** Окно с обязательной причиной: отказ, возврат на доработку, блокировка и т. п. */
export function ReasonDialog({
  title,
  label = 'Причина',
  confirm,
  danger,
  onCancel,
  onSubmit,
  extra,
}: {
  title: string;
  label?: string;
  confirm: string;
  danger?: boolean;
  onCancel: () => void;
  onSubmit: (text: string) => Promise<unknown> | void;
  extra?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {extra}
        <label className="field">
          {label}
          <textarea className="textarea" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
        <ErrorBox error={err} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onCancel}>Отмена</button>
          <button
            className={`btn ${danger ? 'danger' : 'primary'}`}
            disabled={text.trim().length < 3 || busy}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await onSubmit(text.trim());
              } catch (e) {
                setErr(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
