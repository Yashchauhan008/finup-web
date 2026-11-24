import { useDeferredValue, useMemo, useState } from 'react';
import type { FinupTables } from '../lib/api';
import { activeAccounts, byId, groupByDay, isEarn, isSpend, money, num, rows, sortedTxns, txnTitle, type Row } from '../lib/model';
import { Card, EmptyState, Segmented, TxnRow } from '../components/ui';
import { Icon } from '../components/icons';

type TypeFilter = 'all' | 'expense' | 'income' | 'transfer';
const PAGE = 80;

export function Transactions({ tables, onEdit, onAdd }: { tables: FinupTables; onEdit: (t: Row) => void; onAdd: () => void }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [acct, setAcct] = useState('');
  const [month, setMonth] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const dq = useDeferredValue(q);

  const cats = useMemo(() => byId(rows(tables, 'categories')), [tables]);
  const people = useMemo(() => byId(rows(tables, 'people')), [tables]);
  const accMap = useMemo(() => byId(rows(tables, 'accounts')), [tables]);
  const all = useMemo(() => sortedTxns(tables), [tables]);

  const months = useMemo(() => {
    const seen = new Set<string>();
    for (const t of all) {
      const d = new Date(num(t.occurred_at));
      seen.add(`${d.getFullYear()}-${d.getMonth()}`);
    }
    return [...seen].slice(0, 24).map((k) => {
      const [y, m] = k.split('-').map(Number) as [number, number];
      return { key: k, label: new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() };
    });
  }, [all]);

  const filtered = useMemo(() => {
    const needle = dq.trim().toLowerCase();
    const range = months.find((m) => m.key === month);
    return all.filter((t) => {
      if (type !== 'all' && t.type !== type) return false;
      if (acct && num(t.account_id) !== Number(acct) && num(t.to_account_id) !== Number(acct)) return false;
      if (range && (num(t.occurred_at) < range.from || num(t.occurred_at) >= range.to)) return false;
      if (!needle) return true;
      const hay = `${txnTitle(t, cats, people)} ${t.counterparty ?? ''} ${t.note ?? ''} ${cats.get(num(t.category_id))?.name ?? ''} ${accMap.get(num(t.account_id))?.name ?? ''} ${t.amount}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [all, dq, type, acct, month, months, cats, people, accMap]);

  const spent = filtered.filter(isSpend).reduce((s, t) => s + num(t.amount), 0);
  const earned = filtered.filter(isEarn).reduce((s, t) => s + num(t.amount), 0);
  const visible = filtered.slice(0, shown);
  const groups = groupByDay(visible);
  const filtering = !!(dq || type !== 'all' || acct || month !== 'all');

  return (
    <div className="stack-lg">
      <Card className="filters">
        <div className="filter-row">
          <label className="search">
            <Icon name="search" size={18} />
            <span className="sr-only">Search transactions</span>
            <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search note, category, account, amount" />
          </label>
          <Segmented label="Type" value={type} onChange={(v) => { setType(v); setShown(PAGE); }} options={[
            { value: 'all', label: 'All' }, { value: 'expense', label: 'Spent' }, { value: 'income', label: 'Income' }, { value: 'transfer', label: 'Transfers' },
          ]} />
        </div>
        <div className="filter-row">
          <label className="inline-select">
            <span>Account</span>
            <select value={acct} onChange={(e) => { setAcct(e.target.value); setShown(PAGE); }}>
              <option value="">All accounts</option>
              {activeAccounts(tables).map((a) => <option key={String(a.id)} value={String(a.id)}>{String(a.name)}</option>)}
            </select>
          </label>
          <label className="inline-select">
            <span>Month</span>
            <select value={month} onChange={(e) => { setMonth(e.target.value); setShown(PAGE); }}>
              <option value="all">All time</option>
              {months.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-primary" onClick={onAdd}><Icon name="plus" size={18} /> Add</button>
        </div>
        <p className="muted" role="status" aria-live="polite">
          {filtered.length} {filtered.length === 1 ? 'transaction' : 'transactions'}
          {filtering ? ' match' : ''} · spent {money(spent)} · income {money(earned)}
        </p>
      </Card>

      {!filtered.length ? (
        <EmptyState title={filtering ? 'Nothing matches those filters' : 'No transactions yet'}>
          {filtering ? 'Try clearing the search or filters.' : 'Add one here, or sync from the FinUp app.'}
        </EmptyState>
      ) : (
        <>
          {groups.map((g) => (
            <Card key={g.label + g.at} className="day-group">
              <h2 className="day-title">{g.label}</h2>
              <ul className="plain list">
                {g.items.map((t) => <TxnRow key={String(t.id)} t={t} cats={cats} people={people} accounts={accMap} onOpen={onEdit} />)}
              </ul>
            </Card>
          ))}
          {filtered.length > shown && (
            <button type="button" className="btn btn-ghost center" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({filtered.length - shown} left)
            </button>
          )}
        </>
      )}
    </div>
  );
}
