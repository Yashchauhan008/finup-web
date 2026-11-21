import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError, type SyncPayload, type User } from './lib/api';
import {
  applyRemoteTables,
  connectRealtime,
  disconnectRealtime,
  forcePushLocal,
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
  markDirty,
  nextLocalId,
  setRevision,
  setSession,
  setTables,
} from './lib/storage';
import './index.css';

type AuthMode = 'login' | 'signup';

function money(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n || 0);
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
      await runSync();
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
            <p>Web · syncs with your phone</p>
          </div>
        </div>
        <div className="tabs">
          <button
            type="button"
            className={mode === 'login' ? 'active' : ''}
            onClick={() => setMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            className={mode === 'signup' ? 'active' : ''}
            onClick={() => setMode('signup')}
          >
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
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
            />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </label>
          {error && <div className="error">{error}</div>}
          <button className="btn btn-primary" disabled={busy} type="submit">
            {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Continue'}
          </button>
        </form>
        <p className="muted">
          Same account as the FinUp app. Changes sync both ways to{' '}
          <code>api.finup.yashchauhan.pro</code>.
        </p>
      </div>
    </div>
  );
}

function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [conflict, setConflict] = useState<SyncPayload | null>(null);

  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [accountId, setAccountId] = useState<number | ''>('');

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  const tables = useMemo(() => getTables(), [tick]);
  const accounts = tables.accounts || [];
  const categories = tables.categories || [];
  const transactions = useMemo(() => {
    const rows = [...(tables.transactions || [])];
    rows.sort((a, b) => Number(b.occurred_at || 0) - Number(a.occurred_at || 0));
    return rows.slice(0, 80);
  }, [tables]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const t of tables.transactions || []) {
      const amt = Number(t.amount) || 0;
      if (t.type === 'income') income += amt;
      if (t.type === 'expense') expense += amt;
    }
    const balance = accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0);
    return { income, expense, balance };
  }, [tables, accounts]);

  useEffect(() => {
    void (async () => {
      const res = await runSync();
      if (!res.ok && res.conflict) setConflict(res.conflict);
      else if (!res.ok) setStatus(res.error);
      else setStatus(res.pushed ? 'Pushed local changes' : res.pulled ? 'Pulled from cloud' : 'Up to date');
      refresh();
    })();
    const stop = connectRealtime(() => {
      setStatus('Updated from another device');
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

  useEffect(() => {
    if (accountId === '' && accounts[0]?.id != null) {
      setAccountId(Number(accounts[0].id));
    }
  }, [accounts, accountId]);

  async function syncNow(force = false) {
    setBusy(true);
    setStatus(null);
    setConflict(null);
    const res = force ? await forcePushLocal() : await runSync();
    if (!res.ok && res.conflict) {
      setConflict(res.conflict);
      setStatus(res.error);
    } else if (!res.ok) {
      setStatus(res.error);
    } else {
      setStatus(force ? 'Forced push to cloud' : 'Synced');
    }
    refresh();
    setBusy(false);
  }

  function addTxn(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setStatus('Enter a valid amount');
      return;
    }
    const next = structuredClone(getTables());
    const id = nextLocalId('transactions');
    const now = Date.now();
    const expenseCat = categories.find((c) => c.kind === 'expense');
    const incomeCat = categories.find((c) => c.kind === 'income');
    const cat = type === 'expense' ? expenseCat : incomeCat;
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
    setAmount('');
    setNote('');
    refresh();
    void syncNow();
  }

  function ensureAccount() {
    const next = structuredClone(getTables());
    const id = nextLocalId('accounts');
    const now = Date.now();
    next.accounts = next.accounts || [];
    next.accounts.push({
      id,
      name: 'Cash',
      type: 'cash',
      bank: null,
      last4: null,
      balance: 0,
      color_index: 0,
      balance_updated_at: now,
      archived: 0,
      created_at: now,
    });
    if (!(next.categories || []).length) {
      next.categories = [
        { id: 1, name: 'Food', icon: 'food', color: 0xe5677f, kind: 'expense', sort: 0 },
        { id: 2, name: 'Salary', icon: 'salary', color: 0x34b892, kind: 'income', sort: 1 },
      ];
    }
    setTables(next, { dirty: true });
    setAccountId(id);
    refresh();
    markDirty();
  }

  const catName = (id: unknown) =>
    categories.find((c) => Number(c.id) === Number(id))?.name?.toString() || '—';
  const accName = (id: unknown) =>
    accounts.find((a) => Number(a.id) === Number(id))?.name?.toString() || '—';

  return (
    <div className="app-shell stack">
      <div className="row">
        <div className="brand grow">
          <div className="brand-mark" />
          <div>
            <h1>FinUp</h1>
            <p>
              {user.name || user.email} · rev {getRevision()}
              {isDirty() ? ' · unsaved local' : ''}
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
        <span className={`pill ${isDirty() ? 'warn' : 'ok'}`}>
          {isDirty() ? 'Local changes pending' : 'In sync'}
        </span>
        <span className="muted">
          Last sync: {getLastSync() ? new Date(getLastSync()!).toLocaleString() : 'never'}
        </span>
      </div>

      {status && <div className="muted">{status}</div>}

      {conflict && (
        <div className="card stack banner" style={{ background: 'rgba(229,103,127,0.08)' }}>
          <strong>Sync conflict</strong>
          <span className="muted">
            Cloud revision {conflict.revision} is newer than this browser. Choose which copy to keep.
          </span>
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
            <button
              className="btn btn-danger"
              disabled={busy}
              onClick={() => syncNow(true)}
            >
              Keep this browser
            </button>
          </div>
        </div>
      )}

      <div className="stats">
        <div className="card stat">
          <h3>Balance</h3>
          <strong>{money(totals.balance)}</strong>
        </div>
        <div className="card stat">
          <h3>Income</h3>
          <strong className="amount income">{money(totals.income)}</strong>
        </div>
        <div className="card stat">
          <h3>Expense</h3>
          <strong className="amount expense">{money(totals.expense)}</strong>
        </div>
      </div>

      <div className="card stack">
        <div className="row">
          <strong className="grow">Add transaction</strong>
          {!accounts.length && (
            <button className="btn btn-ghost" type="button" onClick={ensureAccount}>
              Create Cash account
            </button>
          )}
        </div>
        <form className="stack" onSubmit={addTxn}>
          <div className="row">
            <label className="field grow">
              Type
              <select value={type} onChange={(e) => setType(e.target.value as 'expense' | 'income')}>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </label>
            <label className="field grow">
              Amount
              <input
                inputMode="decimal"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="500"
              />
            </label>
          </div>
          <div className="row">
            <label className="field grow">
              Account
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}
              >
                <option value="">None</option>
                {accounts.map((a) => (
                  <option key={String(a.id)} value={Number(a.id)}>
                    {String(a.name)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field grow">
              Note
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
            </label>
          </div>
          <button className="btn btn-primary" type="submit" disabled={!accounts.length}>
            Save & sync
          </button>
        </form>
      </div>

      <div className="card">
        <strong>Recent activity</strong>
        <div style={{ marginTop: 8 }}>
          {!transactions.length && <p className="muted">No transactions yet. Add one above or sync from the app.</p>}
          {transactions.map((t) => (
            <div className="txn" key={String(t.id)}>
              <div>
                <div>{String(t.note || catName(t.category_id))}</div>
                <div className="muted">
                  {accName(t.account_id)} ·{' '}
                  {t.occurred_at
                    ? new Date(Number(t.occurred_at)).toLocaleString()
                    : '—'}
                </div>
              </div>
              <div className={`amount ${t.type === 'income' ? 'income' : 'expense'}`}>
                {t.type === 'income' ? '+' : '−'}
                {money(Number(t.amount) || 0)}
              </div>
            </div>
          ))}
        </div>
      </div>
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
      .then((res) => {
        setSession(token, res.user);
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

  if (!user) {
    return <AuthScreen onAuthed={setUser} />;
  }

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
