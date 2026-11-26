import { useCallback, useEffect, useState } from 'react';
import { useStore } from './lib/store';
import { startBackgroundSync, syncNow } from './lib/sync';
import { applyTheme, getThemeMode, watchSystemTheme } from './lib/theme';
import { activeAccounts, relativeTime, type Row } from './lib/model';
import { AuthScreen } from './pages/auth';
import { Overview } from './pages/overview';
import { Transactions } from './pages/transactions';
import { Accounts } from './pages/accounts';
import { Plan } from './pages/plan';
import { People } from './pages/people';
import { Settings } from './pages/settings';
import { TxnDialog } from './components/txn-form';
import { Icon, type IconName } from './components/icons';
import { Logo } from './components/logo';

const ROUTES = [
  { id: 'overview', label: 'Overview', icon: 'home' },
  { id: 'transactions', label: 'Transactions', icon: 'list' },
  { id: 'accounts', label: 'Accounts', icon: 'wallet' },
  { id: 'plan', label: 'Plan', icon: 'target' },
  { id: 'people', label: 'People', icon: 'users' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: IconName }>;
type RouteId = (typeof ROUTES)[number]['id'];

function readRoute(): RouteId {
  const id = window.location.hash.replace(/^#\/?/, '');
  return ROUTES.some((r) => r.id === id) ? (id as RouteId) : 'overview';
}

function useRoute() {
  const [route, setRoute] = useState<RouteId>(readRoute);
  useEffect(() => {
    const fn = () => setRoute(readRoute());
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  const go = useCallback((id: string) => {
    window.location.hash = `/${id}`;
  }, []);
  return [route, go] as const;
}

function SyncPill() {
  const s = useStore();
  const pending = s.ops.length;
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);

  let tone = 'ok';
  let icon: IconName = 'check';
  let text = `Synced ${relativeTime(s.lastSync)}`;
  if (s.status === 'syncing') { tone = 'busy'; icon = 'sync'; text = 'Syncing…'; }
  else if (s.status === 'offline') { tone = 'warn'; icon = 'cloudOff'; text = pending ? `Offline · ${pending} waiting` : 'Offline'; }
  else if (s.status === 'error') { tone = 'danger'; icon = 'alert'; text = 'Sync problem — retry'; }
  else if (pending) { tone = 'warn'; icon = 'sync'; text = `${pending} to upload`; }
  else if (!s.lastSync) { text = 'Not synced yet'; }

  return (
    <button type="button" className={`pill ${tone}`} onClick={() => void syncNow()} disabled={s.status === 'syncing'} title={s.error ?? 'Sync now'}>
      <span className={s.status === 'syncing' ? 'spin' : ''}><Icon name={icon} size={16} /></span>
      <span>{text}</span>
    </button>
  );
}

function Shell() {
  const s = useStore();
  const [route, go] = useRoute();
  const [dialog, setDialog] = useState<{ open: boolean; editing: Row | null }>({ open: false, editing: null });
  const [toast, setToast] = useState('');

  useEffect(() => startBackgroundSync(), [s.token]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Move focus to the page heading on navigation (screen readers + keyboard).
  useEffect(() => {
    document.title = `${ROUTES.find((r) => r.id === route)!.label} · FinUp`;
    document.getElementById('page-title')?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [route]);

  const tables = s.view;
  const canAdd = activeAccounts(tables).length > 0;
  const openAdd = () => {
    if (!canAdd) { setToast('Add an account first (Accounts page).'); go('accounts'); return; }
    setDialog({ open: true, editing: null });
  };
  const openEdit = (t: Row) => setDialog({ open: true, editing: t });
  const label = ROUTES.find((r) => r.id === route)!.label;

  const nav = (cls: string, items: ReadonlyArray<(typeof ROUTES)[number]> = ROUTES) => (
    <nav className={cls} aria-label="Main">
      {items.map((r) => (
        <a key={r.id} href={`#/${r.id}`} aria-current={route === r.id ? 'page' : undefined} className="nav-link">
          <Icon name={r.icon} />
          <span>{r.label}</span>
        </a>
      ))}
    </nav>
  );

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="sidebar">
        <div className="brand"><Logo /><span className="display">FinUp</span></div>
        {nav('side-nav', ROUTES.filter((r) => r.id !== 'settings'))}
        <div className="side-foot">
          {nav('side-nav', ROUTES.filter((r) => r.id === 'settings'))}
          <div className="muted small">{s.user?.email}</div>
        </div>
      </aside>

      <div className="content">
        <header className="topbar">
          <h1 id="page-title" tabIndex={-1} className="display">{route === 'overview' ? `Hello, ${(s.user?.name || 'there').split(' ')[0]}` : label}</h1>
          <div className="top-actions">
            <SyncPill />
            <button type="button" className="btn btn-primary" onClick={openAdd}><Icon name="plus" size={18} /><span className="hide-sm">Add</span><span className="sr-only hide-lg"> transaction</span></button>
          </div>
        </header>

        {s.persistFailed && <p className="banner danger" role="alert">Your browser couldn’t save data locally (storage full or blocked). Changes will still sync while this tab stays open.</p>}
        {s.status === 'error' && s.error && <p className="banner danger" role="alert">{s.error}</p>}

        <main id="main" tabIndex={-1}>
          {route === 'overview' && <Overview tables={tables} name={s.user?.name ?? ''} goto={go} onEdit={openEdit} />}
          {route === 'transactions' && <Transactions tables={tables} onEdit={openEdit} onAdd={openAdd} />}
          {route === 'accounts' && <Accounts tables={tables} notify={setToast} />}
          {route === 'plan' && <Plan tables={tables} notify={setToast} />}
          {route === 'people' && <People tables={tables} />}
          {route === 'settings' && <Settings />}
        </main>
      </div>

      {nav('tabbar')}

      <TxnDialog
        open={dialog.open}
        editing={dialog.editing}
        tables={tables}
        onClose={() => setDialog((d) => ({ ...d, open: false }))}
        onDone={setToast}
      />
      <div className="toast-region" role="status" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
    </div>
  );
}

export default function App() {
  const s = useStore();
  useEffect(() => {
    applyTheme(getThemeMode());
    return watchSystemTheme();
  }, []);
  return s.token ? <Shell /> : <AuthScreen />;
}
