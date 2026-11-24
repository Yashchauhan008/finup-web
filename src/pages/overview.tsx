import { useMemo, useState } from 'react';
import type { FinupTables } from '../lib/api';
import {
  activeAccounts, byId, categoryBreakdown, dailySeries, gradientAt, isEarn, isSpend, money,
  monthRange, num, rows, sortedTxns, sumBetween, type Row,
} from '../lib/model';
import { AreaChart, Donut, Sparkline } from '../components/charts';
import { Card, EmptyState, Segmented, TxnRow } from '../components/ui';

export function Overview({
  tables, name, goto, onEdit,
}: {
  tables: FinupTables;
  name: string;
  goto: (r: string) => void;
  onEdit: (t: Row) => void;
}) {
  const [days, setDays] = useState<'7' | '30'>('30');
  const data = useMemo(() => {
    const list = rows(tables, 'transactions');
    const cur = monthRange(0);
    const prev = monthRange(-1);
    const spent = sumBetween(list, isSpend, cur.from, cur.to);
    const spentPrev = sumBetween(list, isSpend, prev.from, prev.to);
    const earned = sumBetween(list, isEarn, cur.from, cur.to);
    const accounts = activeAccounts(tables);
    return {
      spent, spentPrev, earned,
      balance: accounts.reduce((s, a) => s + num(a.balance), 0),
      accounts,
      series30: dailySeries(list, isSpend, 30),
      income14: dailySeries(list, isEarn, 14),
      cats: categoryBreakdown(tables, cur.from, cur.to),
      recent: sortedTxns(tables).slice(0, 6),
      count: list.length,
    };
  }, [tables]);

  const series = days === '7' ? data.series30.slice(-7) : data.series30;
  const saveRate = data.earned > 0 ? Math.max(0, Math.round(((data.earned - data.spent) / data.earned) * 100)) : null;
  const delta = data.spentPrev > 0 ? Math.round(((data.spent - data.spentPrev) / data.spentPrev) * 100) : null;
  const cats = byId(rows(tables, 'categories'));
  const people = byId(rows(tables, 'people'));
  const accMap = byId(rows(tables, 'accounts'));
  const topCats = data.cats.slice(0, 5);
  const rest = data.cats.slice(5).reduce((s, c) => s + c.value, 0);
  const donut = rest > 0 ? [...topCats, { id: -1, name: 'Other', value: rest }] : topCats;
  const first = (name || 'there').split(' ')[0];

  return (
    <div className="stack-lg">
      <div className="kpis">
        <article className="card kpi hero" aria-label="Total balance">
          <h2 className="kpi-label">Total balance</h2>
          <p className="kpi-value display">{money(data.balance)}</p>
          <p className="kpi-sub">Across {data.accounts.length} {data.accounts.length === 1 ? 'account' : 'accounts'}</p>
          <Sparkline values={data.series30.slice(-14).map((d) => d.value)} tone="inverse" />
        </article>
        <article className="card kpi" aria-label="Spent this month">
          <h2 className="kpi-label">Spent this month</h2>
          <p className="kpi-value display">{money(data.spent)}</p>
          <p className={`kpi-sub ${delta == null ? '' : delta > 0 ? 'bad' : 'good'}`}>
            {delta == null ? 'No spending last month' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs last month`}
          </p>
        </article>
        <article className="card kpi" aria-label="Income this month">
          <h2 className="kpi-label">Income this month</h2>
          <p className="kpi-value display">{money(data.earned)}</p>
          <Sparkline values={data.income14.map((d) => d.value)} />
        </article>
        <article className="card kpi" aria-label="Savings rate">
          <h2 className="kpi-label">Savings rate</h2>
          <p className="kpi-value display">{saveRate == null ? '—' : `${saveRate}%`}</p>
          <p className="kpi-sub">{saveRate == null ? 'Add income to see this' : 'Of this month’s income kept'}</p>
        </article>
      </div>

      {data.count === 0 && (
        <EmptyState title={`Welcome, ${first}`}>
          Nothing in the cloud yet. In the FinUp app open Settings → Cloud sync → Sync now, and your accounts and transactions will appear here.
        </EmptyState>
      )}

      <div className="split">
        <Card
          title="Spending"
          action={<Segmented label="Range" value={days} onChange={setDays} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />}
        >
          <AreaChart data={series} label={`Daily spending, last ${days} days`} />
        </Card>
        <Card title="By category · this month">
          {donut.length ? <Donut data={donut} total={data.spent} label="Spending by category this month" /> : <p className="muted">No spending this month yet.</p>}
        </Card>
      </div>

      <div className="split">
        <Card title="Accounts" action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => goto('accounts')}>Manage</button>}>
          {!data.accounts.length ? (
            <p className="muted">No accounts yet.</p>
          ) : (
            <ul className="plain list">
              {data.accounts.slice(0, 4).map((a, i) => (
                <li key={String(a.id)} className="acct-line">
                  <span className="acct-chip" style={{ background: gradientAt(a.color_index ?? i) }} aria-hidden="true">{String(a.name).slice(0, 1).toUpperCase()}</span>
                  <span className="txn-main"><span className="txn-title">{String(a.name)}</span><span className="txn-meta">{String(a.type)}</span></span>
                  <span className="amt">{money(num(a.balance))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent activity" action={<button type="button" className="btn btn-ghost btn-sm" onClick={() => goto('transactions')}>See all</button>}>
          {!data.recent.length ? <p className="muted">No transactions yet.</p> : (
            <ul className="plain list">
              {data.recent.map((t) => <TxnRow key={String(t.id)} t={t} cats={cats} people={people} accounts={accMap} onOpen={onEdit} />)}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
