import { useMemo, useState } from 'react';
import type { FinupTables } from '../lib/api';
import { byId, categoryBreakdown, gradientAt, money, monthRange, num, rows } from '../lib/model';
import { commit } from '../lib/sync';
import { Card, EmptyState, Field, Modal } from '../components/ui';
import { Meter } from '../components/charts';
import { Icon } from '../components/icons';

export function Plan({ tables, notify }: { tables: FinupTables; notify: (m: string) => void }) {
  const cats = useMemo(() => byId(rows(tables, 'categories')), [tables]);
  const { from, to } = monthRange(0);
  const spentBy = useMemo(() => new Map(categoryBreakdown(tables, from, to).map((c) => [c.id, c.value])), [tables, from, to]);
  const budgets = rows(tables, 'budgets');
  const goals = rows(tables, 'goals');
  const [dlg, setDlg] = useState<'budget' | 'goal' | null>(null);
  const expenseCats = rows(tables, 'categories').filter((c) => c.kind === 'expense');

  return (
    <div className="stack-lg">
      <Card title="Monthly budgets" action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setDlg('budget')}><Icon name="plus" size={16} /> Set budget</button>}>
        {!budgets.length ? <p className="muted">No budgets yet. Set a limit per category to track it here and in the app.</p> : (
          <ul className="plain list">
            {budgets.map((b) => {
              const id = num(b.category_id);
              const spent = spentBy.get(id) ?? 0;
              const limit = num(b.amount);
              const pct = limit > 0 ? (spent / limit) * 100 : 0;
              const tone = pct >= 100 ? 'danger' : pct >= 80 ? 'warn' : 'ok';
              const name = String(cats.get(id)?.name ?? 'Category');
              return (
                <li key={String(b.id)} className="plan-row">
                  <div className="plan-head">
                    <span className="txn-title">{name}</span>
                    <span className="muted">{money(spent)} of {money(limit)}{pct >= 100 ? ' · over budget' : ''}</span>
                    <button type="button" className="icon-btn" aria-label={`Remove ${name} budget`} onClick={() => { commit({ k: 'budget.del', category_id: id }); notify('Budget removed'); }}><Icon name="trash" size={18} /></button>
                  </div>
                  <Meter value={pct} tone={tone} label={`${name} budget used`} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Savings goals" action={<button type="button" className="btn btn-primary btn-sm" onClick={() => setDlg('goal')}><Icon name="plus" size={16} /> New goal</button>}>
        {!goals.length ? <EmptyState title="No goals yet">Create a goal here; add money to it from the app.</EmptyState> : (
          <ul className="plain goal-grid">
            {goals.map((g, i) => {
              const pct = num(g.target) > 0 ? (num(g.saved) / num(g.target)) * 100 : 0;
              return (
                <li key={String(g.id)} className="goal" style={{ ['--goal' as string]: gradientAt(g.color_index ?? i) }}>
                  <div className="plan-head">
                    <span className="txn-title">{String(g.name)}</span>
                    <button type="button" className="icon-btn" aria-label={`Delete goal ${g.name}`} onClick={() => { if (window.confirm(`Delete goal “${g.name}”?`)) { commit({ k: 'goal.del', created_at: num(g.created_at) }); notify('Goal deleted'); } }}><Icon name="trash" size={18} /></button>
                  </div>
                  <p className="goal-amt display">{money(num(g.saved))}</p>
                  <p className="muted">of {money(num(g.target))} · {Math.round(pct)}%</p>
                  <Meter value={pct} label={`${g.name} progress`} tone={pct >= 100 ? 'ok' : 'accent'} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Modal open={dlg === 'budget'} onClose={() => setDlg(null)} title="Set monthly budget">
        <BudgetForm cats={expenseCats} onClose={() => setDlg(null)} onDone={notify} />
      </Modal>
      <Modal open={dlg === 'goal'} onClose={() => setDlg(null)} title="New savings goal">
        <GoalForm count={goals.length} onClose={() => setDlg(null)} onDone={notify} />
      </Modal>
    </div>
  );
}

function BudgetForm({ cats, onClose, onDone }: { cats: Array<Record<string, unknown>>; onClose: () => void; onDone: (m: string) => void }) {
  const [cat, setCat] = useState(String(cats[0]?.id ?? ''));
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="stack" noValidate onSubmit={(e) => {
      e.preventDefault();
      const a = Number(amount.replace(/,/g, ''));
      if (!cat) return setError('Pick a category.');
      if (!Number.isFinite(a) || a <= 0) return setError('Enter a limit greater than 0.');
      commit({ k: 'budget.set', category_id: Number(cat), amount: a });
      onDone('Budget saved');
      onClose();
    }}>
      <Field label="Category">{(p) => <select {...p} value={cat} onChange={(e) => setCat(e.target.value)}>{cats.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name)}</option>)}</select>}</Field>
      <Field label="Monthly limit (₹)" error={error}>{(p) => <input {...p} autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
      <div className="modal-actions"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" type="submit">Save budget</button></div>
    </form>
  );
}

function GoalForm({ count, onClose, onDone }: { count: number; onClose: () => void; onDone: (m: string) => void }) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form className="stack" noValidate onSubmit={(e) => {
      e.preventDefault();
      const t = Number(target.replace(/,/g, ''));
      if (!name.trim()) return setError('Name your goal.');
      if (!Number.isFinite(t) || t <= 0) return setError('Enter a target greater than 0.');
      commit({ k: 'goal.add', created_at: Date.now(), name: name.trim(), target: t, color_index: count % 4 });
      onDone('Goal created');
      onClose();
    }}>
      <Field label="Goal name" error={error && !name.trim() ? error : null}>{(p) => <input {...p} autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Target (₹)" error={error && name.trim() ? error : null}>{(p) => <input {...p} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />}</Field>
      <div className="modal-actions"><span className="grow" /><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" type="submit">Create goal</button></div>
    </form>
  );
}
