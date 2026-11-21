import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type SyncPayload, type User } from './lib/api';
import { areaPath, barsPath, dailyExpenses, dailyIncome, monthExpense, monthIncome } from './lib/charts';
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
import { applyTheme, getThemeMode, setThemeMode, type ThemeMode } from './lib/theme';
import './index.css';

type Tab = 'home' | 'activity' | 'accounts' | 'settings';
type AuthMode = 'login' | 'signup';

function AuthScreen({ onAuthed }: { onAuthed: (u: User) => void }) {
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
        <div className="row">
          <div className="side-logo" style={{ margin: 0 }}>F</div>
          <div>
            <h1 className="display" style={{ margin: 0, fontSize: '1.5rem' }}>FinUp</h1>
            <p className="muted" style={{ margin: 0 }}>
              Same money on phone & web
            </p>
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
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            Password
            <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">
            {busy ? 'Please wait…' : 'Continue'}
          </button>
        </form>
      </div>
    </div>
  );
}

function SparkBars({ values }: { values: number[] }) {
  const bars = barsPath(values, 220, 54);
  return (
    <svg className="mini-chart" viewBox="0 0 220 54" preserveAspectRatio="none">
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill="var(--chart)" opacity={0.35 + (i / bars.length) * 0.65} />
      ))}
    </svg>
  );
}

function SparkLine({ values, accent = false }: { values: number[]; accent?: boolean }) {
  const { line, area } = areaPath(values, 220, 54, 4);
  const stroke = accent ? 'rgba(255,255,255,0.95)' : 'var(--chart)';
  const fill = accent ? 'rgba(255,255,255,0.2)' : 'var(--chart-fill)';
  return (
    <svg className="mini-chart" viewBox="0 0 220 54" preserveAspectRatio="none">
      <path d={area} fill={fill} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

function AreaChart({ values }: { values: number[] }) {
  const { line, area } = areaPath(values, 640, 180, 12);
  return (
    <div className="chart-wrap">
      <svg viewBox="0 0 640 180" preserveAspectRatio="none">
        <defs>
          <linearGradient id="finFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--chart)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#finFill)" />
        <path d={line} fill="none" stroke="var(--chart)" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function Gauge({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, pct));
  const r = 62;
  const c = Math.PI * r;
  const dash = (p / 100) * c;
  return (
    <div className="gauge">
      <svg viewBox="0 0 160 100">
        <path
          d="M 18 90 A 62 62 0 0 1 142 90"
          fill="none"
          stroke="var(--bg-soft)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <path
          d="M 18 90 A 62 62 0 0 1 142 90"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
      </svg>
      <div className="center">{Math.round(p)}%</div>
    </div>
  );
}

function AddSheet({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const tables = getTables();
  const accounts = activeAccounts(tables);
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount('');
    setNote('');
    setError(null);
    setAccountId(accounts[0]?.id != null ? Number(accounts[0].id) : '');
  }, [open]);

  if (!open) return null;
  const cats = (tables.categories || []).filter((c) => c.kind === type);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return setError('Enter a valid amount');
    if (!accounts.length) return setError('Sync from phone first, or add an account there.');
    setBusy(true);
    const next = structuredClone(getTables());
    const id = nextLocalId('transactions');
    const now = Date.now();
    const cat = cats[0];
    next.transactions = [...(next.transactions || []), {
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
    }];
    if (accountId !== '') {
      next.accounts = (next.accounts || []).map((a) => {
        if (Number(a.id) !== accountId) return a;
        const bal = Number(a.balance) || 0;
        return { ...a, balance: type === 'expense' ? bal - amt : bal + amt, balance_updated_at: now };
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
        <h3>Add transaction</h3>
        <form className="stack" onSubmit={save}>
          <div className="seg" style={{ width: 'fit-content' }}>
            <button type="button" className={type === 'expense' ? 'on' : ''} onClick={() => setType('expense')}>Expense</button>
            <button type="button" className={type === 'income' ? 'on' : ''} onClick={() => setType('income')}>Income</button>
          </div>
          <label className="field">Amount<input inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
          <label className="field">
            Account
            <select value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
              {accounts.map((a) => <option key={String(a.id)} value={Number(a.id)}>{String(a.name)}</option>)}
            </select>
          </label>
          <label className="field">Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save & sync'}</button>
        </form>
      </div>
    </div>
  );
}

function TxnRow({ t, tables }: { t: Row; tables: ReturnType<typeof getTables> }) {
  const kind = t.type === 'income' ? 'income' : 'expense';
  const title = String(t.note || t.counterparty || catName(tables, t.category_id));
  return (
    <div className="txn-row">
      <div className={`txn-ico ${kind}`}>{title.slice(0, 1).toUpperCase()}</div>
      <div>
        <div style={{ fontWeight: 650 }}>{title}</div>
        <div className="muted">{accName(tables, t.account_id)} · {fmtWhen(t.occurred_at)}</div>
      </div>
      <div className={`amt ${kind}`}>{kind === 'income' ? '+' : '−'}{money(Number(t.amount) || 0)}</div>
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
  const [q, setQ] = useState('');
  const [theme, setTheme] = useState<ThemeMode>(() => getThemeMode());
  const [range, setRange] = useState<'weekly' | 'monthly'>('monthly');

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const tables = useMemo(() => getTables(), [tick]);
  const accounts = activeAccounts(tables);
  const t = totals(tables);
  const expenseSeries = dailyExpenses(tables, range === 'weekly' ? 7 : 30);
  const incomeSeries = dailyIncome(tables, 14);
  const mExp = monthExpense(tables);
  const mInc = monthIncome(tables);
  const saveRate = mInc > 0 ? Math.max(0, ((mInc - mExp) / mInc) * 100) : 0;
  const spendRatio = mInc > 0 ? Math.min(100, (mExp / mInc) * 100) : mExp > 0 ? 100 : 0;
  const empty = rowCount(tables, 'transactions') === 0;

  const filtered = useMemo(() => {
    const rows = sortedTransactions(tables);
    const qq = q.trim().toLowerCase();
    if (!qq) return rows;
    return rows.filter((r) => {
      const hay = `${r.note || ''} ${r.counterparty || ''} ${catName(tables, r.category_id)} ${accName(tables, r.account_id)}`.toLowerCase();
      return hay.includes(qq);
    });
  }, [tables, q]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    void (async () => {
      const res = await runSync();
      if (!res.ok && res.conflict) setConflict(res.conflict);
      else if (!res.ok) setStatus(res.error);
      else setStatus(res.pulled ? 'Pulled from cloud' : 'Up to date');
      refresh();
    })();
    const stop = connectRealtime(() => {
      setStatus('Updated from phone');
      refresh();
    });
    return () => {
      stop();
      disconnectRealtime();
    };
  }, [refresh]);

  async function syncNow(force = false) {
    setBusy(true);
    setConflict(null);
    const res = force ? await forcePushLocal() : await runSync();
    if (!res.ok && res.conflict) setConflict(res.conflict);
    setStatus(res.ok ? 'Synced' : res.error);
    refresh();
    setBusy(false);
  }

  function cycleTheme() {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(theme) + 1) % order.length]!;
    setTheme(next);
    setThemeMode(next);
  }

  const first = (user.name || 'there').split(' ')[0];

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="side-logo">F</div>
        <button className={`side-btn ${tab === 'home' ? 'active' : ''}`} title="Home" onClick={() => setTab('home')}>⌂</button>
        <button className={`side-btn ${tab === 'activity' ? 'active' : ''}`} title="Activity" onClick={() => setTab('activity')}>☰</button>
        <button className="side-btn" title="Add" onClick={() => setAddOpen(true)}>+</button>
        <button className={`side-btn ${tab === 'accounts' ? 'active' : ''}`} title="Accounts" onClick={() => setTab('accounts')}>₹</button>
        <button className={`side-btn ${tab === 'settings' ? 'active' : ''}`} title="Settings" onClick={() => setTab('settings')}>⚙</button>
        <div className="side-spacer" />
        <button className="side-btn" title="Theme" onClick={cycleTheme}>{theme === 'dark' ? '☾' : '☀'}</button>
        <button className="side-btn" title="Log out" onClick={onLogout}>⎋</button>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="hello">
            <h1>Hello, {first}!</h1>
            <p>Explore balances, spending and activity across FinUp.</p>
          </div>
          <div className="top-actions">
            <label className="search">
              <span>⌕</span>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search transactions" />
            </label>
            <button className="btn btn-ghost" disabled={busy} onClick={() => syncNow(false)}>Sync</button>
            <button className="icon-btn" title="Theme" onClick={cycleTheme}>{theme === 'dark' ? '☾' : '☀'}</button>
          </div>
        </header>

        <div className="row">
          <span className={`pill ${isDirty() ? 'warn' : 'ok'}`}>{isDirty() ? 'Pending sync' : 'In sync'}</span>
          <span className="muted">rev {getRevision()} · {getLastSync() ? new Date(getLastSync()!).toLocaleString() : 'never synced'}</span>
          {status && <span className="muted">{status}</span>}
        </div>

        {empty && (
          <div className="banner warn stack">
            <strong>Phone data not in cloud yet</strong>
            <span>On FinUp app → Settings → Cloud sync → Sync now (Keep this phone if asked). Then Sync here.</span>
          </div>
        )}

        {conflict && (
          <div className="card stack banner warn">
            <strong>Sync conflict</strong>
            <div className="row">
              <button className="btn btn-primary" onClick={() => { applyRemoteTables(conflict); setConflict(null); refresh(); }}>Keep cloud</button>
              <button className="btn btn-ghost" onClick={() => syncNow(true)}>Keep browser</button>
            </div>
          </div>
        )}

        {tab === 'home' && (
          <>
            <section className="grid-kpi">
              <div className="card kpi">
                <div className="label">Spent this month</div>
                <div className="value">{money(mExp)}</div>
                <div className={`delta ${mExp > 0 ? 'down' : ''}`}>Today {money(t.today)}</div>
                <SparkBars values={expenseSeries.slice(-10)} />
              </div>
              <div className="card kpi">
                <div className="label">Income this month</div>
                <div className="value">{money(mInc)}</div>
                <div className="delta up">All time {money(t.income)}</div>
                <SparkLine values={incomeSeries} />
              </div>
              <div className="card kpi">
                <div className="label">Expense all time</div>
                <div className="value">{money(t.expense)}</div>
                <div className="delta">{rowCount(tables, 'transactions')} transactions</div>
              </div>
              <div className="card kpi kpi-accent">
                <div className="label">Balance</div>
                <div className="value">{money(t.balance)}</div>
                <div className="delta">{accounts.length} accounts</div>
                <SparkLine values={expenseSeries.slice(-12)} accent />
              </div>
            </section>

            <section className="grid-mid">
              <div className="card">
                <div className="card-head">
                  <h3>Balance</h3>
                  <div className="seg">
                    <button type="button" className={range === 'weekly' ? 'on' : ''} onClick={() => setRange('weekly')}>Weekly</button>
                    <button type="button" className={range === 'monthly' ? 'on' : ''} onClick={() => setRange('monthly')}>Monthly</button>
                  </div>
                </div>
                <div className="stat-row">
                  <div className="s">
                    <div className="l">Save rate</div>
                    <div className="v">{saveRate.toFixed(1)}%</div>
                  </div>
                  <div className="s">
                    <div className="l">Balance</div>
                    <div className="v">{money(t.balance)}</div>
                  </div>
                </div>
                <AreaChart values={expenseSeries} />
              </div>

              <div className="card">
                <div className="card-head"><h3>Total expense</h3></div>
                <div className="display" style={{ fontSize: '1.45rem', marginTop: 4 }}>{money(mExp)}</div>
                <p className="muted">
                  {mInc > 0
                    ? `${spendRatio.toFixed(0)}% of this month’s income`
                    : 'Add income on phone or web to see ratio'}
                </p>
                <Gauge pct={spendRatio || (mExp > 0 ? 65 : 0)} />
              </div>

              <div className="card profile">
                <div className="avatar">{(user.name || user.email || 'F').slice(0, 1).toUpperCase()}</div>
                <div className="name">{user.name || 'FinUp user'}</div>
                <div className="mail">{user.email}</div>
                <div className="profile-stats">
                  <div><strong>{accounts.length}</strong><span>Accounts</span></div>
                  <div><strong>{rowCount(tables, 'transactions')}</strong><span>Txns</span></div>
                  <div><strong>{rowCount(tables, 'people')}</strong><span>People</span></div>
                </div>
              </div>
            </section>

            <section className="grid-bot">
              <div className="card">
                <div className="card-head">
                  <h3>Your accounts</h3>
                  <button className="btn btn-primary" type="button" onClick={() => setTab('accounts')}>View all</button>
                </div>
                <p className="muted" style={{ margin: 0 }}>Synced from phone & web</p>
                <div className="account-list">
                  {!accounts.length && (
                    <div className="wallet-card">
                      <div className="wallet-chip" style={{ background: ACCOUNT_GRADIENTS[0] }}>₹</div>
                      <div className="wallet-meta">
                        <div className="nm">No accounts yet</div>
                        <div className="mt">Sync from FinUp app</div>
                      </div>
                      <div className="wallet-bal">—</div>
                    </div>
                  )}
                  {accounts.slice(0, 4).map((a, i) => (
                    <button
                      key={String(a.id)}
                      type="button"
                      className="wallet-card"
                      style={{ width: '100%', textAlign: 'left', cursor: 'pointer' }}
                      onClick={() => setTab('accounts')}
                    >
                      <div
                        className="wallet-chip"
                        style={{ background: ACCOUNT_GRADIENTS[Number(a.color_index || i) % ACCOUNT_GRADIENTS.length] }}
                      >
                        {String(a.name || 'A').slice(0, 1).toUpperCase()}
                      </div>
                      <div className="wallet-meta">
                        <div className="nm">{String(a.name)}</div>
                        <div className="mt">{String(a.type || 'account')}</div>
                      </div>
                      <div className="wallet-bal">{money(Number(a.balance) || 0)}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="card">
                <div className="card-head"><h3>Your transfers</h3></div>
                <div className="txn-list">
                  {!filtered.length && <p className="muted">No transactions yet.</p>}
                  {filtered.slice(0, 6).map((row) => (
                    <TxnRow key={String(row.id)} t={row} tables={tables} />
                  ))}
                </div>
              </div>

              <div className="card stack" style={{ alignContent: 'center' }}>
                <div style={{
                  width: 64, height: 64, borderRadius: 20, display: 'grid', placeItems: 'center',
                  background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: 28,
                }}>☁</div>
                <h3 style={{ margin: 0 }}>Keep you synced</h3>
                <p className="muted">Two-way sync with the FinUp Android app. Offline on phone, same ledger on web.</p>
                <button className="btn btn-primary" disabled={busy} onClick={() => syncNow(false)}>Sync now</button>
              </div>
            </section>
          </>
        )}

        {tab === 'activity' && (
          <div className="card">
            <h2 className="page-title">Activity</h2>
            <div className="txn-list">
              {!filtered.length && <p className="muted">Nothing matched.</p>}
              {filtered.map((row) => <TxnRow key={String(row.id)} t={row} tables={tables} />)}
            </div>
          </div>
        )}

        {tab === 'accounts' && (
          <div className="stack">
            <h2 className="page-title">Accounts</h2>
            <div className="account-list" style={{ maxWidth: 560 }}>
              {!accounts.length && <p className="muted">No accounts synced yet.</p>}
              {accounts.map((a, i) => (
                <div key={String(a.id)} className="wallet-card" style={{ padding: '16px 18px' }}>
                  <div
                    className="wallet-chip"
                    style={{
                      width: 52, height: 52, borderRadius: 16, fontSize: '1.1rem',
                      background: ACCOUNT_GRADIENTS[Number(a.color_index || i) % ACCOUNT_GRADIENTS.length],
                    }}
                  >
                    {String(a.name || 'A').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="wallet-meta">
                    <div className="nm" style={{ maxWidth: 280, fontSize: '1.05rem' }}>{String(a.name)}</div>
                    <div className="mt">{String(a.type || 'account')}</div>
                  </div>
                  <div className="wallet-bal" style={{ fontSize: '1.05rem' }}>{money(Number(a.balance) || 0)}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="card stack" style={{ maxWidth: 520 }}>
            <h2 className="page-title">Settings</h2>
            <div className="row"><span className="muted">Theme</span>
              <div className="seg">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                  <button key={m} type="button" className={theme === m ? 'on' : ''} onClick={() => { setTheme(m); setThemeMode(m); }}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <p className="muted">Signed in as {user.email}</p>
            <button className="btn btn-ghost" onClick={onLogout}>Log out</button>
          </div>
        )}
      </main>

      <AddSheet open={addOpen} onClose={() => setAddOpen(false)} onSaved={() => { setStatus('Saved'); refresh(); setTab('home'); }} />
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(() => (getToken() ? getUser() : null));
  const [booting, setBooting] = useState(!!getToken());

  useEffect(() => {
    applyTheme();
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
