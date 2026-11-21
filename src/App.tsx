import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type SyncPayload, type User } from './lib/api';
import {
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
type Tab = 'home' | 'activity' | 'accounts' | 'more';
type TxnFilter = 'all' | 'expense' | 'income';
type ThemeMode = 'light' | 'dark' | 'system';

const THEME_KEY = 'finup.theme';

function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return mode;
}

function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY) as ThemeMode | null;
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  });
  const applied = resolveTheme(mode);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', applied);
    localStorage.setItem(THEME_KEY, mode);
  }, [mode, applied]);

  useEffect(() => {
    if (mode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => document.documentElement.setAttribute('data-theme', resolveTheme('system'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  return { mode, setMode, applied };
}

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
      <div className="auth-card stack">
        <div className="brand-row">
          <div className="logo" />
          <div>
            <h1>FinUp</h1>
            <p>Same data as your phone</p>
          </div>
        </div>
        <div className="seg">
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>
            Log in
          </button>
          <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>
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
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Continue'}
          </button>
        </form>
        <p className="muted">
          Phone already has data? Sync there first (Settings → Cloud sync → Sync now), then log in here with the same email.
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
  preset: 'expense' | 'income';
}) {
  const tables = getTables();
  const accounts = activeAccounts(tables);
  const categories = tables.categories || [];
  const [type, setType] = useState<'expense' | 'income'>(preset);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setType(preset);
    setAmount('');
    setNote('');
    setError(null);
    setAccountId(accounts[0]?.id != null ? Number(accounts[0].id) : '');
    const cats = categories.filter((c) => c.kind === preset);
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
      setError('No accounts — sync from the FinUp app first.');
      return;
    }
    setBusy(true);
    const next = structuredClone(getTables());
    const id = nextLocalId('transactions');
    const now = Date.now();
    const cat = kindCats.find((c) => Number(c.id) === Number(categoryId)) || kindCats[0];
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
    <div className="backdrop" onClick={onClose}>
      <div className="sheet stack" onClick={(e) => e.stopPropagation()}>
        <div className="handle" />
        <h3>Add {type}</h3>
        <form className="stack" onSubmit={save}>
          <div className="filters">
            <button type="button" className={type === 'expense' ? 'on' : ''} onClick={() => setType('expense')}>Expense</button>
            <button type="button" className={type === 'income' ? 'on' : ''} onClick={() => setType('income')}>Income</button>
          </div>
          <label className="field">Amount
            <input inputMode="decimal" required autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="500" />
          </label>
          <label className="field">Account
            <select value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
              {accounts.map((a) => <option key={String(a.id)} value={Number(a.id)}>{String(a.name)}</option>)}
            </select>
          </label>
          <label className="field">Category
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
              {kindCats.map((c) => <option key={String(c.id)} value={Number(c.id)}>{String(c.name)}</option>)}
            </select>
          </label>
          <label className="field">Note
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save & sync'}</button>
        </form>
      </div>
    </div>
  );
}

function TxnRow({ t, tables }: { t: Row; tables: ReturnType<typeof getTables> }) {
  const kind = String(t.type || 'expense');
  const cls = kind === 'income' ? 'income' : kind === 'transfer' ? 'transfer' : 'expense';
  const title = String(t.note || t.counterparty || catName(tables, t.category_id));
  return (
    <div className="txn">
      <div className={`txn-ico ${cls}`}>{title.slice(0, 1).toUpperCase()}</div>
      <div>
        <div className="txn-title">{title}</div>
        <div className="txn-sub">{accName(tables, t.account_id)} · {catName(tables, t.category_id)} · {fmtWhen(t.occurred_at)}</div>
      </div>
      <div className={cls === 'income' ? 'amt-income' : 'amt-expense'}>
        {cls === 'income' ? '+' : '−'}{money(Number(t.amount) || 0)}
      </div>
    </div>
  );
}

function Dashboard({
  user,
  onLogout,
  themeMode,
  setThemeMode,
}: {
  user: User;
  onLogout: () => void;
  themeMode: ThemeMode;
  setThemeMode: (m: ThemeMode) => void;
}) {
  const [tab, setTab] = useState<Tab>('home');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SyncPayload | null>(null);
  const [hide, setHide] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addPreset, setAddPreset] = useState<'expense' | 'income'>('expense');
  const [filter, setFilter] = useState<TxnFilter>('all');

  const refresh = useCallback(() => setTick((n) => n + 1), []);
  const tables = useMemo(() => getTables(), [tick]);
  const accounts = activeAccounts(tables);
  const t = totals(tables);
  const recent = sortedTransactions(tables, 10);
  const allTxns = useMemo(() => {
    const rows = sortedTransactions(tables);
    return filter === 'all' ? rows : rows.filter((x) => x.type === filter);
  }, [tables, filter]);
  const emptyCloud = rowCount(tables, 'transactions') === 0;
  const greet = user.name ? `Hi, ${user.name}` : 'Hello there';
  const showAmt = (n: number) => (hide ? '₹ • • • •' : money(n));

  useEffect(() => {
    void (async () => {
      const res = await runSync();
      if (!res.ok && res.conflict) setConflict(res.conflict);
      else if (!res.ok) setStatus(res.error);
      else setStatus(res.pulled ? 'Updated from cloud' : 'Up to date');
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
    setConflict(null);
    const res = force ? await forcePushLocal() : await runSync();
    if (!res.ok && res.conflict) setConflict(res.conflict);
    setStatus(res.ok ? (res.pulled ? 'Pulled from cloud' : 'Synced') : res.error);
    refresh();
    setBusy(false);
  }

  return (
    <div className="app">
      {tab === 'home' && (
        <>
          <header className="hero">
            <div className="hero-top">
              <div className="logo" style={{ width: 34, height: 34, borderRadius: 11 }} />
              <div className="greet">{greet}</div>
              {busy && <span className="muted" style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12 }}>…</span>}
              <button className="btn-icon" type="button" title="Hide amounts" onClick={() => setHide((v) => !v)}>
                {hide ? '🙈' : '👁'}
              </button>
              <button className="btn-icon" type="button" title="Sync" disabled={busy} onClick={() => syncNow(false)}>
                ↻
              </button>
              <button className="btn-icon" type="button" title="More" onClick={() => setTab('more')}>
                ⚙
              </button>
            </div>
            <div className="hero-balance">
              <div className="amt">{showAmt(t.balance)}</div>
              <div className="hint">
                Total balance · {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
              </div>
            </div>
            <div className="hero-accounts-head">
              <h2>My Accounts</h2>
              <button type="button" onClick={() => setTab('accounts')}>See all</button>
            </div>
            <div className="rail">
              {accounts.length === 0 && (
                <div className="acc-card g1">
                  <div>
                    <div className="name">No accounts yet</div>
                    <div className="meta">Sync from the FinUp app</div>
                  </div>
                  <div className="bal">₹0</div>
                </div>
              )}
              {accounts.map((a, i) => (
                <div key={String(a.id)} className={`acc-card g${Number(a.color_index ?? i) % 4}`}>
                  <div>
                    <div className="name">{String(a.name)}</div>
                    <div className="meta">
                      {String(a.type || 'account')}
                      {a.last4 ? ` · ••${a.last4}` : ''}
                    </div>
                  </div>
                  <div className="bal">{showAmt(Number(a.balance) || 0)}</div>
                </div>
              ))}
            </div>
          </header>

          {emptyCloud && (
            <div className="banner warn">
              <b>Phone data isn’t in cloud yet.</b>
              <div style={{ marginTop: 6 }}>
                On phone: Settings → Cloud sync → Sync now (choose Keep this phone if asked). Then sync here.
              </div>
              <div className="actions">
                <button className="btn btn-primary" style={{ width: 'auto', padding: '10px 16px' }} disabled={busy} onClick={() => syncNow(false)}>
                  Pull again
                </button>
              </div>
            </div>
          )}

          {conflict && (
            <div className="banner warn">
              <b>Sync conflict</b>
              <div style={{ marginTop: 6 }}>Cloud changed on another device. Prefer cloud if the phone has your full ledger.</div>
              <div className="actions">
                <button className="btn btn-primary" style={{ width: 'auto' }} onClick={() => { applyRemoteTables(conflict); setConflict(null); refresh(); }}>
                  Keep cloud
                </button>
                <button className="btn btn-ghost" disabled={busy} onClick={() => syncNow(true)}>Keep browser</button>
              </div>
            </div>
          )}

          <div className="body">
            <div className="toolbar" style={{ padding: 0, marginBottom: 12 }}>
              <span className={`pill ${isDirty() ? 'warn' : 'ok'}`}>{isDirty() ? 'Pending sync' : 'In sync'}</span>
              <span className="muted" style={{ fontSize: 12 }}>
                {getLastSync() ? new Date(getLastSync()!).toLocaleString() : 'Never synced'}
                {status ? ` · ${status}` : ''}
              </span>
            </div>

            <div className="row2">
              <div className="stat-card">
                <div className="stat-ico" style={{ background: 'rgba(52,184,146,0.15)', color: 'var(--income)' }}>↓</div>
                <div className="lbl">Income</div>
                <div className="val" style={{ color: 'var(--income)' }}>{showAmt(t.income)}</div>
              </div>
              <div className="stat-card">
                <div className="stat-ico" style={{ background: 'rgba(229,103,127,0.15)', color: 'var(--expense)' }}>↑</div>
                <div className="lbl">Expense</div>
                <div className="val" style={{ color: 'var(--expense)' }}>{showAmt(t.expense)}</div>
              </div>
            </div>

            <div className="quick">
              <button type="button" onClick={() => { setAddPreset('expense'); setAddOpen(true); }}>
                <span className="bub" style={{ background: 'rgba(229,103,127,0.16)', color: 'var(--expense)' }}>−</span>
                Expense
              </button>
              <button type="button" onClick={() => { setAddPreset('income'); setAddOpen(true); }}>
                <span className="bub" style={{ background: 'rgba(52,184,146,0.16)', color: 'var(--income)' }}>＋</span>
                Income
              </button>
              <button type="button" onClick={() => setTab('activity')}>
                <span className="bub" style={{ background: 'rgba(142,139,234,0.16)', color: 'var(--lavender)' }}>☰</span>
                Activity
              </button>
            </div>

            <div className="section">
              <h2>Recent</h2>
              <button type="button" onClick={() => setTab('activity')}>See all</button>
            </div>
            <div className="card">
              {!recent.length && <p className="muted" style={{ padding: 12 }}>No transactions yet. Sync from your phone.</p>}
              {recent.map((row) => <TxnRow key={String(row.id)} t={row} tables={tables} />)}
            </div>
          </div>
        </>
      )}

      {tab === 'activity' && (
        <div className="page-pad">
          <h1 className="page-title">Activity</h1>
          <div className="filters">
            {(['all', 'expense', 'income'] as TxnFilter[]).map((f) => (
              <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {f[0].toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <div className="card">
            {!allTxns.length && <p className="muted" style={{ padding: 12 }}>Nothing here yet.</p>}
            {allTxns.map((row) => <TxnRow key={String(row.id)} t={row} tables={tables} />)}
          </div>
        </div>
      )}

      {tab === 'accounts' && (
        <div className="page-pad stack">
          <h1 className="page-title">Accounts</h1>
          <p className="muted" style={{ marginTop: -8 }}>{showAmt(t.balance)} total</p>
          {accounts.map((a, i) => (
            <div key={String(a.id)} className={`acc-card g${Number(a.color_index ?? i) % 4}`} style={{ flex: 'none', maxWidth: 'none' }}>
              <div>
                <div className="name">{String(a.name)}</div>
                <div className="meta">{String(a.type || 'account')}{a.last4 ? ` · ••${a.last4}` : ''}</div>
              </div>
              <div className="bal">{showAmt(Number(a.balance) || 0)}</div>
            </div>
          ))}
          {!accounts.length && <div className="card" style={{ padding: 16 }}><p className="muted">No accounts. Sync from the app.</p></div>}
        </div>
      )}

      {tab === 'more' && (
        <div className="page-pad stack">
          <h1 className="page-title">Settings</h1>
          <div className="card" style={{ padding: 16 }}>
            <div style={{ fontWeight: 700 }}>{user.name || 'FinUp user'}</div>
            <div className="muted">{user.email}</div>
            <div className="muted" style={{ marginTop: 8 }}>Revision {getRevision()}</div>
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <strong>Appearance</strong>
            <div className="seg">
              {([
                ['light', 'Light'],
                ['dark', 'Dark'],
                ['system', 'System'],
              ] as const).map(([id, label]) => (
                <button key={id} type="button" className={themeMode === id ? 'on' : ''} onClick={() => setThemeMode(id)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="card stack" style={{ padding: 16 }}>
            <strong>Cloud</strong>
            <span className="muted">
              {isDirty() ? 'Local changes pending' : 'In sync'} · {getLastSync() ? new Date(getLastSync()!).toLocaleString() : 'never'}
            </span>
            <button className="btn btn-primary" disabled={busy} onClick={() => syncNow(false)}>Sync now</button>
          </div>
          <div className="card" style={{ padding: 16 }}>
            <div className="muted">
              People {rowCount(tables, 'people')} · Budgets {rowCount(tables, 'budgets')} · Goals {rowCount(tables, 'goals')} · Categories {rowCount(tables, 'categories')}
            </div>
          </div>
          <button className="btn btn-ghost" onClick={onLogout}>Log out</button>
        </div>
      )}

      <nav className="nav">
        {(
          [
            ['home', 'Home', '⌂'],
            ['activity', 'Activity', '☰'],
            ['accounts', 'Accounts', '₹'],
            ['more', 'More', '⚙'],
          ] as const
        ).map(([id, label, ico]) => (
          <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            <span className="dot">{ico}</span>
            {label}
          </button>
        ))}
      </nav>

      <AddSheet
        open={addOpen}
        preset={addPreset}
        onClose={() => setAddOpen(false)}
        onSaved={() => { setStatus('Saved'); refresh(); setTab('home'); }}
      />
    </div>
  );
}

export default function App() {
  const { mode, setMode } = useTheme();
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
    return <div className="auth-wrap"><p className="muted">Loading FinUp…</p></div>;
  }
  if (!user) return <AuthScreen onAuthed={setUser} />;

  return (
    <Dashboard
      user={user}
      themeMode={mode}
      setThemeMode={setMode}
      onLogout={() => {
        disconnectRealtime();
        clearSession();
        setUser(null);
      }}
    />
  );
}
