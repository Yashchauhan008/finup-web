import { useMemo } from 'react';
import type { FinupTables } from '../lib/api';
import { money, num, rows, shortDate } from '../lib/model';
import { Card, EmptyState } from '../components/ui';

/** Read-only: ledger entries are managed on the phone. gave = they owe you, took = you owe them. */
export function People({ tables }: { tables: FinupTables }) {
  const list = useMemo(() => {
    const ledger = rows(tables, 'ledger');
    return rows(tables, 'people')
      .map((p) => {
        const mine = ledger.filter((l) => num(l.person_id) === num(p.id));
        const balance = mine.reduce((s, l) => s + (l.type === 'gave' ? num(l.amount) : -num(l.amount)), 0);
        const last = mine.reduce((m, l) => Math.max(m, num(l.occurred_at)), 0);
        return { p, balance, last, n: mine.length };
      })
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  }, [tables]);
  const owed = list.filter((x) => x.balance > 0).reduce((s, x) => s + x.balance, 0);
  const owe = list.filter((x) => x.balance < 0).reduce((s, x) => s - x.balance, 0);

  if (!list.length) return <EmptyState title="No people yet">Lend or borrow in the FinUp app and they’ll show up here.</EmptyState>;
  return (
    <div className="stack-lg">
      <div className="kpis two">
        <article className="card kpi"><h2 className="kpi-label">You’ll get</h2><p className="kpi-value display good">{money(owed)}</p></article>
        <article className="card kpi"><h2 className="kpi-label">You owe</h2><p className="kpi-value display bad">{money(owe)}</p></article>
      </div>
      <Card title="Ledger">
        <ul className="plain list">
          {list.map(({ p, balance, last, n }) => (
            <li key={String(p.id)} className="acct-line">
              <span className="acct-chip people" aria-hidden="true">{String(p.name).slice(0, 1).toUpperCase()}</span>
              <span className="txn-main"><span className="txn-title">{String(p.name)}</span><span className="txn-meta">{n} {n === 1 ? 'entry' : 'entries'}{last ? ` · last ${shortDate(last)}` : ''}</span></span>
              <span className={`amt ${balance > 0 ? 'income' : balance < 0 ? 'expense' : ''}`}>
                {balance === 0 ? 'Settled' : <><span className="sr-only">{balance > 0 ? 'Owes you ' : 'You owe '}</span>{money(Math.abs(balance))}</>}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
