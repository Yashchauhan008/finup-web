import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './icons';
import { money, num, timeLabel, txnTitle, type Row } from '../lib/model';

/** Native <dialog>: focus trap, Esc to close, inert background and focus restore come for free. */
export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose(); // backdrop click
      }}
    >
      {open && (
        <div className="modal-body">
          <div className="modal-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
              <Icon name="x" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode;
}) {
  const id = useId();
  const descId = hint || error ? `${id}-d` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': descId, 'aria-invalid': error ? true : undefined })}
      {(error || hint) && (
        <span id={descId} className={error ? 'field-error' : 'field-hint'}>
          {error || hint}
        </span>
      )}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty-title">{title}</p>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function Card({ title, action, children, className = '' }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`} aria-label={title}>
      {(title || action) && (
        <header className="card-head">
          {title && <h2 className="card-title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function TxnRow({
  t,
  cats,
  people,
  accounts,
  onOpen,
}: {
  t: Row;
  cats: Map<number, Row>;
  people: Map<number, Row>;
  accounts: Map<number, Row>;
  onOpen?: (t: Row) => void;
}) {
  const type = String(t.type);
  const amount = num(t.amount);
  const sign = type === 'income' ? '+' : type === 'expense' ? '−' : type === 'invest' ? (amount < 0 ? '+' : '−') : '';
  const kind = type === 'income' || (type === 'invest' && amount < 0) ? 'income' : type === 'expense' || type === 'invest' ? 'expense' : 'neutral';
  const title = txnTitle(t, cats, people);
  const acc = accounts.get(num(t.account_id))?.name;
  const to = type === 'transfer' ? accounts.get(num(t.to_account_id))?.name : null;
  const meta = [to ? `${acc ?? '—'} → ${to}` : acc, timeLabel(num(t.occurred_at))].filter(Boolean).join(' · ');
  const body = (
    <>
      <span className={`txn-ico ${kind}`} aria-hidden="true">
        <Icon name={type === 'income' ? 'arrowDown' : type === 'transfer' ? 'swap' : type === 'invest' ? 'flag' : 'arrowUp'} size={18} />
      </span>
      <span className="txn-main">
        <span className="txn-title">{title}</span>
        <span className="txn-meta">{meta}</span>
      </span>
      <span className={`amt ${kind}`}>
        <span className="sr-only">{kind === 'income' ? 'Received ' : kind === 'expense' ? 'Spent ' : 'Moved '}</span>
        {sign}
        {money(Math.abs(amount))}
      </span>
    </>
  );
  // Only web-editable kinds open the editor.
  const editable = onOpen && (type === 'expense' || type === 'income' || type === 'transfer');
  return editable ? (
    <li>
      <button type="button" className="txn-row" onClick={() => onOpen(t)} aria-label={`${title}, ${sign}${money(Math.abs(amount))}. Edit`}>
        {body}
      </button>
    </li>
  ) : (
    <li>
      <div className="txn-row static">{body}</div>
    </li>
  );
}
