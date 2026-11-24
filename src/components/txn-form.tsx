import { useMemo, useState } from 'react';
import { commit } from '../lib/sync';
import { activeAccounts, byId, num, rows, toLocalInput, type Row } from '../lib/model';
import type { TxnDraft } from '../lib/ops';
import type { FinupTables } from '../lib/api';
import { Field, Modal, Segmented } from './ui';

type Kind = TxnDraft['type'];

/** Create or edit (when `editing` is set) an expense / income / transfer. */
export function TxnDialog({
  open,
  onClose,
  tables,
  editing,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  tables: FinupTables;
  editing: Row | null;
  onDone: (msg: string) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit transaction' : 'Add transaction'}>
      <TxnForm key={editing ? String(editing.id) : 'new'} tables={tables} editing={editing} onClose={onClose} onDone={onDone} />
    </Modal>
  );
}

function TxnForm({
  tables,
  editing,
  onClose,
  onDone,
}: {
  tables: FinupTables;
  editing: Row | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const accounts = activeAccounts(tables);
  const [kind, setKind] = useState<Kind>((editing?.type as Kind) ?? 'expense');
  const [amount, setAmount] = useState(editing ? String(num(editing.amount)) : '');
  const [accountId, setAccountId] = useState<string>(String(editing?.account_id ?? accounts[0]?.id ?? ''));
  const [toId, setToId] = useState<string>(String(editing?.to_account_id ?? accounts[1]?.id ?? ''));
  const [categoryId, setCategoryId] = useState<string>(editing?.category_id != null ? String(editing.category_id) : '');
  const [note, setNote] = useState(String(editing?.note ?? ''));
  const [when, setWhen] = useState(() => toLocalInput(editing ? num(editing.occurred_at) : Date.now()));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const cats = useMemo(
    () => rows(tables, 'categories').filter((c) => c.kind === kind).sort((a, b) => num(a.sort) - num(b.sort)),
    [tables, kind],
  );
  const accountMap = byId(rows(tables, 'accounts'));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const amt = Number(amount.replace(/,/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) errs.amount = 'Enter an amount greater than 0.';
    if (!accountId) errs.account = 'Pick an account.';
    if (kind === 'transfer') {
      if (!toId) errs.to = 'Pick a destination account.';
      else if (toId === accountId) errs.to = 'Choose a different account.';
    }
    const at = new Date(when).getTime();
    if (!Number.isFinite(at)) errs.when = 'Enter a valid date and time.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      requestAnimationFrame(() => (document.querySelector('dialog[open] [aria-invalid="true"]') as HTMLElement | null)?.focus());
      return;
    }
    const draft: TxnDraft = {
      type: kind,
      amount: Math.round(amt * 100) / 100,
      account_id: Number(accountId),
      to_account_id: kind === 'transfer' ? Number(toId) : null,
      category_id: kind !== 'transfer' && categoryId ? Number(categoryId) : null,
      note: note.trim() || null,
      occurred_at: at,
    };
    if (editing) {
      commit({ k: 'txn.edit', target: { id: num(editing.id), ref: (editing.ref as string) || null }, draft });
      onDone('Transaction updated');
    } else {
      const now = Date.now();
      commit({ k: 'txn.add', ref: `web-${crypto.randomUUID()}`, at: now, draft });
      onDone('Transaction added');
    }
    onClose();
  }

  function remove() {
    if (!editing) return;
    if (!window.confirm('Delete this transaction? Account balances will be adjusted.')) return;
    commit({ k: 'txn.del', target: { id: num(editing.id), ref: (editing.ref as string) || null } });
    onDone('Transaction deleted');
    onClose();
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Segmented
        label="Type"
        value={kind}
        onChange={(v) => {
          setKind(v);
          setCategoryId('');
        }}
        options={[
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
          { value: 'transfer', label: 'Transfer' },
        ]}
      />
      <Field label="Amount (₹)" error={errors.amount}>
        {(p) => <input {...p} inputMode="decimal" autoComplete="off" autoFocus={!editing} value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </Field>
      <div className="grid-2">
        <Field label={kind === 'transfer' ? 'From account' : 'Account'} error={errors.account}>
          {(p) => (
            <select {...p} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.name)}</option>)}
              {editing && !accounts.some((a) => String(a.id) === accountId) && accountId && (
                <option value={accountId}>{String(accountMap.get(Number(accountId))?.name ?? 'Archived account')}</option>
              )}
            </select>
          )}
        </Field>
        {kind === 'transfer' ? (
          <Field label="To account" error={errors.to}>
            {(p) => (
              <select {...p} value={toId} onChange={(e) => setToId(e.target.value)}>
                {accounts.map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.name)}</option>)}
              </select>
            )}
          </Field>
        ) : (
          <Field label="Category">
            {(p) => (
              <select {...p} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Uncategorised</option>
                {cats.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}
              </select>
            )}
          </Field>
        )}
      </div>
      <Field label="Note" hint="Optional">
        {(p) => <input {...p} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <Field label="Date & time" error={errors.when}>
        {(p) => <input {...p} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}
      </Field>
      <div className="modal-actions">
        {editing && (
          <button type="button" className="btn btn-danger" onClick={remove}>Delete</button>
        )}
        <span className="grow" />
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary">{editing ? 'Save changes' : 'Add transaction'}</button>
      </div>
    </form>
  );
}
