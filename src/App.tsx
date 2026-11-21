import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type SyncPayload, type User } from './lib/api';
import {
  ACCOUNT_GRADIENTS,
  accName,
  activeAccounts,
  catName,
  fmtWhen,
  money,
  rowCount,
  sortedTransactions,
  totals,
  type Row,
} from './lib/data';
import {
  applyRemoteTables,
  connectRealtime,
  disconnectRealtime,
  forcePushLocal,
  pullOnly,
  runSync,
} from './lib/sync';
import {
  clearSession,
  getLastSync,
  getRevision,
  getTables,
  getToken,
  getUser,
  isDirty,
  nextLocalId,
  setRevision,
  setSession,
  setTables,
} from './lib/storage';
import './index.css';

type AuthMode = 'login' | 'signup';
type Tab = 'home' | 'activity' | 'accounts' | 'add';
type TxnFilter = 'all' | 'expense' | 'income';

function AuthScreen({ onAuthed }: { onAuthed: (user: User) => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === 'signup'
          ? await api.signup({ name: name.trim() || 'FinUp user', email, password })
          : await api.login({ email, password });
      setSession(res.token, res.user);
      const me = await api.me(res.token);
      setRevision(me.sync.revision);
      // Always pull cloud first — never push empty browser over phone data.
      await pullOnly();
      onAuthed(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auth failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="card auth-card stack">
        <div className="brand">
          <div className="brand-mark" />
          <div>
            <h1>FinUp</h1>
            <p>Web · same data as your phone</p>
          </div>
        </div>
        <div className="tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            Log in
          </button>
          <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>
            Sign up
          </button>
        </div>
        <form className="stack" onSubmit={submit}>
          {mode === 'signup' && (
            <label className="field">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yash" />
            </label>
          )}
          <label className="field">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" />
          </label>
          <label className="field">
            Password
            <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Continue'}
          </button>
        </form>
        <p className="muted">
          Already using FinUp on your phone? Sign up / log in there first, tap <strong>Sync now</strong>, then open web with the same email.
        </p>
      </div>
    </div>
  );
}

function AddSheet({
  open,
  onClose,
  onSaved,
  preset,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  preset?: 'expense' | 'income';
}) {
  const tables = getTables();
  const accounts = activeAccounts(tables);
  const categories = tables.categories || [];
  const [type, setType] = useState<'expense' | 'income'>(preset || 'expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<number | ''>(accounts[0]?.id != null ? Number(accounts[0].id) : '');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(preset || 'expense');
    setAmount('');
    setNote('');
    setError(null);
    setAccountId(accounts[0]?.id != null ? Number(accounts[0].id) : '');
    const cats = categories.filter((c) => c.kind === (preset || 'expense'));
    setCategoryId(cats[0]?.id != null ? Number(cats[0].id) : '');
  }, [open, preset]);

  if (!open) return null;

  const kindCats = categories.filter((c) => c.kind === type);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a valid amount');
      return;
    }
    if (!accounts.length) {
      setError('Create an account first, or sync from the phone.');
      return;
    }
    setBusy(true);
    const next = structuredClone(getTables());
    const id = nextLocalId('transactions');
    const now = Date.now();
    const cat = kindCats.find((c) => Number(c.id) === Number(categoryId)) || kindCats[0];
    next.transactions = next.transactions || [];
    next.transactions.push({
      id,
      account_id: accountId === '' ? null : accountId,
      to_account_id: null,
      goal_id: null,
      type,
      amount: amt,
      category_id: cat?.id ?? null,
      person_id: null,
      counterparty: null,
      note: note.trim() || null,
      ref: `web-${id}-${now}`,
      sms_body: null,
      status: 'done',
      occurred_at: now,
      created_at: now,
      affects_balance: 1,
    });
    if (accountId !== '') {
      next.accounts = (next.accounts || []).map((a) => {
        if (Number(a.id) !== accountId) return a;
        const bal = Number(a.balance) || 0;
        return {
          ...a,
          balance: type === 'expense' ? bal - amt : bal + amt,
          balance_updated_at: now,
        };
      });
    }
    setTables(next, { dirty: true });
    await runSync();
    setBusy(false);
    onSaved();
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()}>
        <h3>Add {type}</h3>
        <form className="stack" onSubmit={save}>
          <div className="filters">
            <button type="button" className={type === 'expense' ? 'on' : ''} onClick={() => setType('expense')}>
              Expense
            </button>
            <button type="button" className={type === 'income' ? 'on' : ''} onClick={() => setType('income')}>
              Income
            </button>
          </div>
          <label className="field">
            Amount
            <input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" autoFocus />
          </label>
          <label className="field">
            Account
            <select value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
              {accounts.map((a) => (
                <option key={String(a.id)} value={Number(a.id)}>
                  {String(a.name)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Category
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
              {kindCats.map((c) => (
                <option key={String(c.id)} value={Number(c.id)}>
                  {String(c.name)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Note
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">
            {busy ? 'Saving…' : 'Save & sync'}
          </button>
        </form>
      </div>
    </div>
  );
}

function TxnRow({ t, tables }: { t: Row; tables: ReturnType<typeof getTables> }) {
  const kind = t.type === 'income' ? 'income' : 'expense';
  const title = String(t.note || t.counterparty || catName(tables, t.category_id));
  const initials = title.slice(0, 1).toUpperCase();
  return (
    <div className="txn">
      <div className={`txn-ico ${kind}`}>{initials}</div>
      <div>
        <div style={{ fontWeight: 650 }}>{title}</div>
        <div className="muted">
          {accName(tables, t.account_id)} · {catName(tables, t.category_id)} · {fmtWhen(t.occurred_at)}
        </div>
      </div>
      <div className={`amount ${kind}`}>
        {kind === 'income' ? '+' : '−'}
        {money(Number(t.amount) || 0)}
      </div>
    </div>
  );
}

function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('home');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SyncPayload | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addPreset, setAddPreset] = useState<'expense' | 'income'>('expense');
  const [filter, setFilter] = useState<TxnFilter>('all');

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const tables = useMemo(() => getTables(), [tick]);
  const accounts = activeAccounts(tables);
  const t = totals(tables);
  const recent = sortedTransactions(tables, 8);
  const allTxns = useMemo(() => {
    const rows = sortedTransactions(tables);
    if (filter === 'all') return rows;
    return rows.filter((x) => x.type === filter);
  }, [tables, filter]);
  const emptyCloud = rowCount(tables, 'transactions') === 0 && accounts.length <= 1;

  useEffect(() => {
    void (async () => {
      const res = await runSync();
      if (!res.ok && res.conflict) setConflict(res.conflict);
      else if (!res.ok) setStatus(res.error);
      else setStatus(res.pulled ? 'Pulled from cloud' : res.pushed ? 'Pushed local changes' : 'Up to date');
      refresh();
    })();
    const stop = connectRealtime(() => {
      setStatus('Updated from phone');
      refresh();
    });
    const hourly = window.setInterval(() => {
      void runSync().then((res) => {
        if (!res.ok && res.conflict) setConflict(res.conflict);
        refresh();
      });
    }, 60 * 60 * 1000);
    return () => {
      stop();
      window.clearInterval(hourly);
      disconnectRealtime();
    };
  }, [refresh]);

  async function syncNow(force = false) {
    setBusy(true);
    setStatus(null);
    setConflict(null);
    const res = force ? await forcePushLocal() : await runSync();
    if (!res.ok && res.conflict) {
      setConflict(res.conflict);
      setStatus(res.error);
    } else if (!res.ok) setStatus(res.error);
    else setStatus(force ? 'Forced push' : res.pulled ? 'Pulled from cloud' : 'Synced');
    refresh();
    setBusy(false);
  }

  function openAdd(kind: 'expense' | 'income' = 'expense') {
    setAddPreset(kind);
    setAddOpen(true);
  }

  return (
    <div className="app-shell stack">
      <div className="row">
        <div className="brand grow">
          <div className="brand-mark" />
          <div>
            <h1>FinUp</h1>
            <p>
              {user.name || user.email} · rev {getRevision()}
              {isDirty() ? ' · pending' : ''}
            </p>
          </div>
        </div>
        <button className="btn btn-ghost" disabled={busy} onClick={() => syncNow(false)}>
          Sync now
        </button>
        <button className="btn btn-ghost" onClick={onLogout}>
          Log out
        </button>
      </div>

      <div className="row">
        <span className={`pill ${isDirty() ? 'warn' : 'ok'}`}>{isDirty() ? 'Local changes pending' : 'In sync'}</span>
        <span className="muted">Last sync: {getLastSync() ? new Date(getLastSync()!).toLocaleString() : 'never'}</span>
      </div>
      {status && <div className="muted">{status}</div>}

      {emptyCloud && (
        <div className="banner warn stack">
          <strong>Phone data not in cloud yet</strong>
          <span>
            Your FinUp app still has the full ledger. On the phone open <b>Settings → Cloud sync</b>, make sure you’re logged in with{' '}
            <b>{user.email}</b>, then tap <b>Sync now</b>. If it asks about a conflict, choose <b>Keep this phone</b>. Then tap Sync now here.
          </span>
          <div className="row">
            <button className="btn btn-solid" disabled={busy} onClick={() => syncNow(false)}>
              Pull again
            </button>
          </div>
        </div>
      )}

      {conflict && (
        <div className="card stack banner warn">
          <strong>Sync conflict</strong>
          <span className="muted">Cloud revision {conflict.revision} differs. Prefer cloud (phone) unless you edited only on web.</span>
          <div className="row">
            <button
              className="btn btn-primary"
              onClick={() => {
                applyRemoteTables(conflict);
                setConflict(null);
                setStatus('Kept cloud data');
                refresh();
              }}
            >
              Keep cloud
            </button>
            <button className="btn btn-danger" disabled={busy} onClick={() => syncNow(true)}>
              Keep this browser
            </button>
          </div>
        </div>
      )}

      {tab === 'home' && (
        <div className="stack">
          <div className="hero-balance">
            <div className="label">Total balance</div>
            <div className="value">{money(t.balance)}</div>
            <div className="sub">Spent today {money(t.today)}</div>
          </div>

          <div className="stats">
            <div className="card stat">
              <h3>Income</h3>
              <strong className="amount income">{money(t.income)}</strong>
            </div>
            <div className="card stat">
              <h3>Expense</h3>
              <strong className="amount expense">{money(t.expense)}</strong>
            </div>
            <div className="card stat">
              <h3>Accounts</h3>
              <strong>{accounts.length}</strong>
            </div>
          </div>

          <div className="quick">
            <button type="button" onClick={() => openAdd('expense')}>
              <span className="bubble" style={{ background: 'rgba(229,103,127,0.16)', color: 'var(--expense)' }}>
                −
              </span>
              Expense
            </button>
            <button type="button" onClick={() => openAdd('income')}>
              <span className="bubble" style={{ background: 'rgba(52,184,146,0.16)', color: 'var(--income)' }}>
                +
              </span>
              Income
            </button>
            <button type="button" onClick={() => setTab('accounts')}>
              <span className="bubble" style={{ background: 'rgba(142,139,234,0.16)', color: 'var(--indigo)' }}>
                ₹
              </span>
              Accounts
            </button>
          </div>

          {!!accounts.length && (
            <>
              <div className="section-title">
                <h2>Accounts</h2>
                <button type="button" onClick={() => setTab('accounts')}>
                  See all
                </button>
              </div>
              <div className="account-rail">
                {accounts.map((a, i) => (
                  <div
                    key={String(a.id)}
                    className="account-card"
                    style={{ background: ACCOUNT_GRADIENTS[Number(a.color_index || i) % ACCOUNT_GRADIENTS.length] }}
                  >
                    <div>
                      <div className="name">{String(a.name)}</div>
                      <div className="meta">{String(a.type || 'account')}</div>
                    </div>
                    <div className="bal">{money(Number(a.balance) || 0)}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="card">
            <div className="section-title">
              <h2>Recent activity</h2>
              <button type="button" onClick={() => setTab('activity')}>
                See all
              </button>
            </div>
            {!recent.length && (
              <p className="muted">No transactions here yet. Sync from the FinUp app to load your full history.</p>
            )}
            {recent.map((row) => (
              <TxnRow key={String(row.id)} t={row} tables={tables} />
            ))}
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="stack">
          <div className="section-title">
            <h2>Activity</h2>
            <span className="muted">{allTxns.length} items</span>
          </div>
          <div className="filters">
            {(['all', 'expense', 'income'] as TxnFilter[]).map((f) => (
              <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <div className="card">
            {!allTxns.length && <p className="muted">Nothing to show. Sync from your phone.</p>}
            {allTxns.map((row) => (
              <TxnRow key={String(row.id)} t={row} tables={tables} />
            ))}
          </div>
        </div>
      )}

      {tab === 'accounts' && (
        <div className="stack">
          <div className="section-title">
            <h2>Accounts</h2>
            <span className="muted">{money(t.balance)} total</span>
          </div>
          {!accounts.length && <div className="card muted">No accounts yet. Sync from the FinUp app.</div>}
          {accounts.map((a, i) => (
            <div
              key={String(a.id)}
              className="account-card"
              style={{ background: ACCOUNT_GRADIENTS[Number(a.color_index || i) % ACCOUNT_GRADIENTS.length] }}
            >
              <div>
                <div className="name">{String(a.name)}</div>
                <div className="meta">
                  {String(a.type || 'account')}
                  {a.last4 ? ` · ••${a.last4}` : ''}
                </div>
              </div>
              <div className="bal">{money(Number(a.balance) || 0)}</div>
            </div>
          ))}
          <div className="card stack">
            <strong>People / budgets / goals</strong>
            <div className="muted">
              People {rowCount(tables, 'people')} · Ledger {rowCount(tables, 'ledger')} · Budgets{' '}
              {rowCount(tables, 'budgets')} · Goals {rowCount(tables, 'goals')} · Categories{' '}
              {rowCount(tables, 'categories')}
            </div>
          </div>
        </div>
      )}

      {tab === 'add' && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>Quick add</h2>
          <p className="muted">Same flow as the FinUp app — saves locally and syncs to cloud.</p>
          <button className="btn btn-primary" type="button" onClick={() => openAdd('expense')}>
            Add expense
          </button>
          <button className="btn btn-ghost" type="button" onClick={() => openAdd('income')}>
            Add income
          </button>
        </div>
      )}

      <nav className="nav">
        {(
          [
            ['home', 'Home', '⌂'],
            ['activity', 'Activity', '☰'],
            ['add', 'Add', '+'],
            ['accounts', 'Accounts', '₹'],
          ] as const
        ).map(([id, label, ico]) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'active' : ''}
            onClick={() => (id === 'add' ? openAdd('expense') : setTab(id))}
          >
            <span className="ico">{ico}</span>
            {label}
          </button>
        ))}
      </nav>

      <AddSheet
        open={addOpen}
        preset={addPreset}
        onClose={() => setAddOpen(false)}
        onSaved={() => {
          setStatus('Saved & synced');
          refresh();
          setTab('home');
        }}
      />
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => (getToken() ? getUser() : null));
  const [booting, setBooting] = useState(!!getToken());

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    void api
      .me(token)
      .then(async (res) => {
        setSession(token, res.user);
        setRevision(res.sync.revision);
        await pullOnly();
        setUser(res.user);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          setUser(null);
        }
      })
      .finally(() => setBooting(false));
  }, []);

  if (booting) {
    return (
      <div className="auth-wrap">
        <p className="muted">Loading FinUp…</p>
      </div>
    );
  }

  if (!user) return <AuthScreen onAuthed={setUser} />;

  return (
    <Dashboard
      user={user}
      onLogout={() => {
        disconnectRealtime();
        clearSession();
        setUser(null);
      }}
    />
  );
}
