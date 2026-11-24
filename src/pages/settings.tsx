import { useState } from 'react';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';
import { relativeTime, rows, num } from '../lib/model';
import { endSession, resetLocalData, useStore } from '../lib/store';
import { syncNow } from '../lib/sync';
import { Card, Segmented } from '../components/ui';

export function Settings() {
  const s = useStore();
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode);
  const pending = s.ops.length;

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
