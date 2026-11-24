import { useState } from 'react';
import type { FinupTables } from '../lib/api';
import { activeAccounts, gradientAt, money, num, rows, type Row } from '../lib/model';
import { commit } from '../lib/sync';
import { Card, EmptyState, Field, Modal } from '../components/ui';
import { Icon } from '../components/icons';

const TYPES = ['bank', 'cash', 'wallet', 'card', 'savings'];

export function Accounts({ tables, notify }: { tables: FinupTables; notify: (m: string) => void }) {
  const accounts = activeAccounts(tables);
  const archived = rows(tables, 'accounts').filter((a) => num(a.archived) === 1);
  const total = accounts.reduce((s, a) => s + num(a.balance), 0);
  const [adding, setAdding] = useState(false);
  const [adjust, setAdjust] = useState<Row | null>(null);

  return (
    <div className="stack-lg">
      <Card title="Net balance" action={<button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} /> Add account</button>}>
        <p className="kpi-value display">{money(total)}</p>
      </Card>

      {!accounts.length ? (
        <EmptyState title="No accounts yet">Add one here or sync from the FinUp app.</EmptyState>
      ) : (
        <ul className="plain acct-grid">
          {accounts.map((a, i) => (
            <li key={String(a.id)} className="acct-card" style={{ background: gradientAt(a.color_index ?? i) }}>
              <h2 className="acct-name">{String(a.name)}</h2>
              <p className="acct-sub">{[a.type, a.bank, a.last4 ? `•••• ${a.last4}` : null].filter(Boolean).join(' · ')}</p>
              <p className="acct-bal display">{money(num(a.balance), true)}</p>
              <div className="acct-actions">
                <button type="button" className="chip-btn" onClick={() => setAdjust(a)}>Adjust balance</button>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    if (!window.confirm(`Archive “${a.name}”? It will be hidden but its history stays.`)) return;
                    commit({ k: 'acct.edit', created_at: num(a.created_at), id: num(a.id), patch: { archived: 1 } });
                    notify('Account archived');
                  }}
                >
                  Archive
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <Card title="Archived">
          <ul className="plain list">
            {archived.map((a) => (
              <li key={String(a.id)} className="acct-line">
                <span className="txn-main"><span className="txn-title">{String(a.name)}</span><span className="txn-meta">{money(num(a.balance))}</span></span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { commit({ k: 'acct.edit', created_at: num(a.created_at), id: num(a.id), patch: { archived: 0 } }); notify('Account restored'); }}>Restore</button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add account">
        <AddAccount onClose={() => setAdding(false)} onDone={notify} count={accounts.length} />
      </Modal>
      <Modal open={!!adjust} onClose={() => setAdjust(null)} title="Adjust balance">
        {adjust && <Adjust account={adjust} onClose={() => setAdjust(null)} onDone={notify} />}
      </Modal>
    </div>
  );
}

function AddAccount({ onClose, onDone, count }: { onClose: () => void; onDone: (m: string) => void; count: number }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('bank');
  const [balance, setBalance] = useState('0');
  const [errors, setErrors] = useState<{ name?: string; balance?: string }>({});
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const b = Number(balance.replace(/,/g, ''));
        const errs: typeof errors = {};
        if (!name.trim()) errs.name = 'Give the account a name.';
        if (!Number.isFinite(b)) errs.balance = 'Enter a valid opening balance.';
        setErrors(errs);
        if (errs.name || errs.balance) return;
        commit({ k: 'acct.add', created_at: Date.now(), name: name.trim(), type, bank: null, last4: null, balance: b, color_index: count % 4 });
        onDone('Account added');
        onClose();
      }}
    >
      <Field label="Name" error={errors.name}>{(p) => <input {...p} autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
      <div className="grid-2">
        <Field label="Type">{(p) => <select {...p} value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
        <Field label="Opening balance (₹)" error={errors.balance}>{(p) => <input {...p} inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} />}</Field>
      </div>
      <div className="modal-actions"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Add account</button></div>
    </form>
  );
}

function Adjust({ account, onClose, onDone }: { account: Row; onClose: () => void; onDone: (m: string) => void }) {
  const [v, setV] = useState(String(num(account.balance)));
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const b = Number(v.replace(/,/g, ''));
        if (!Number.isFinite(b)) return setError('Enter a valid balance.');
        commit({ k: 'acct.balance', id: num(account.id), balance: b, at: Date.now() });
        onDone('Balance updated');
        onClose();
      }}
    >
      <p className="muted">Set the real balance of <strong>{String(account.name)}</strong>. This doesn’t create a transaction.</p>
      <Field label="Current balance (₹)" error={error}>{(p) => <input {...p} inputMode="decimal" autoFocus value={v} onChange={(e) => setV(e.target.value)} />}</Field>
      <div className="modal-actions"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary">Update</button></div>
    </form>
  );
}
