import { useRef, useState } from 'react';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';
import { relativeTime, rows, num } from '../lib/model';
import { endSession, resetLocalData, useStore } from '../lib/store';
import { importBackup, syncNow } from '../lib/sync';
import { FINUP_TABLES, type FinupTables } from '../lib/api';
import { Icon } from '../components/icons';
import { Card, Segmented } from '../components/ui';

export function Settings() {
  const s = useStore();
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode);
  const pending = s.ops.length;
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const exportBackup = () => {
    const payload = { app: 'finup', version: 1, exportedAt: new Date().toISOString(), user: s.user?.email ?? null, tables: s.view };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `finup-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg({ ok: true, text: 'Backup downloaded.' });
  };

  const onPickFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const obj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
      const src = (obj.tables && typeof obj.tables === 'object' ? obj.tables : obj) as FinupTables;
      if (!FINUP_TABLES.some((t) => Array.isArray(src[t]))) throw new Error('This file is not a FinUp backup.');
      const count = Array.isArray(src.transactions) ? src.transactions.length : 0;
      if (!window.confirm(`Import ${count} transactions? This REPLACES all current data here and in the cloud (and on your phone after it syncs). Export a backup first if unsure.`)) return;
      await importBackup(src);
      setMsg({ ok: true, text: `Imported backup (${count} transactions).` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Import failed.' });
    }
  };

  return (
    <div className="stack-lg narrow">
      <Card title="Appearance">
        <Segmented
          label="Theme"
          value={theme}
          onChange={(m) => { setTheme(m); setThemeMode(m); }}
          options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]}
        />
      </Card>

      <Card title="Sync">
        <dl className="facts">
          <div><dt>Status</dt><dd>{s.status === 'syncing' ? 'Syncing…' : s.status === 'offline' ? 'Offline — will retry' : s.status === 'error' ? 'Problem' : pending ? 'Waiting to upload' : 'Up to date'}</dd></div>
          <div><dt>Last synced</dt><dd>{relativeTime(s.lastSync)}</dd></div>
          <div><dt>Unsynced changes</dt><dd>{pending}</dd></div>
          <div><dt>Cloud revision</dt><dd>{s.revision}</dd></div>
          <div><dt>Records</dt><dd>{rows(s.view, 'transactions').length} transactions · {rows(s.view, 'accounts').filter((a) => num(a.archived) === 0).length} accounts</dd></div>
        </dl>
        {s.error && <p className="banner danger" role="alert">{s.error}</p>}
        <p className="muted">Changes made here are merged with changes from your phone — nothing is overwritten.</p>
        <div className="row-actions">
          <button type="button" className="btn btn-primary" disabled={s.status === 'syncing'} onClick={() => void syncNow()}>Sync now</button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              const warn = pending ? `You have ${pending} unsynced change${pending === 1 ? '' : 's'} that will be lost. ` : '';
              if (window.confirm(`${warn}Discard this browser’s copy and download everything from the cloud again?`)) {
                resetLocalData();
                void syncNow();
              }
            }}
          >
            Re-download from cloud
          </button>
        </div>
      </Card>

      <Card title="Backup">
        <p className="muted">Export all your data to a file, or restore from a previous backup.</p>
        {msg && <p className={`banner ${msg.ok ? '' : 'danger'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        <div className="row-actions">
          <button type="button" className="btn btn-primary" onClick={exportBackup}><Icon name="download" size={18} /> Export backup</button>
          <button type="button" className="btn btn-ghost" disabled={s.status === 'syncing'} onClick={() => fileRef.current?.click()}><Icon name="upload" size={18} /> Import backup</button>
          <input ref={fileRef} className="file-input" type="file" accept="application/json,.json" onChange={(e) => void onPickFile(e.target.files?.[0])} />
        </div>
      </Card>

      <Card title="Account">
        <p>{s.user?.name} <span className="muted">· {s.user?.email}</span></p>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            const warn = pending ? `You have ${pending} unsynced change${pending === 1 ? '' : 's'} that will be lost. ` : '';
            if (window.confirm(`${warn}Log out of FinUp on this browser?`)) endSession();
          }}
        >
          Log out
        </button>
      </Card>
    </div>
  );
}
