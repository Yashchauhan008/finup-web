import { io, type Socket } from 'socket.io-client';
import { api, ApiError, API_URL, isTransient, setUnauthorizedHandler, type FinupTables, type SyncPayload } from './api';
import {
  addOp,
  adoptCloud,
  endSession,
  getClientId,
  getState,
  markPushed,
  replaceAllData,
  setState,
  touchLastSync,
} from './store';
import type { Op } from './ops';
import { normalizeTables } from './ops';

/**
 * Two-way sync.
 *
 *  - Nothing pending  → cheap `/sync/me` revision check, pull only if the cloud moved.
 *  - Edits pending    → push `replay(base, ops)` against our base revision.
 *                       A 409 hands back the newer cloud snapshot; we make it the
 *                       new base, replay the same ops on top and push again.
 *
 * There is no "which side wins" prompt: edits are replayed, not overwritten.
 */

const MAX_ATTEMPTS = 5;
let running: Promise<void> | null = null;
let again = false;

function errMessage(err: unknown) {
  return err instanceof Error ? err.message : 'Sync failed';
}

async function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  // Guards against two open tabs pushing at once.
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  return locks ? locks.request('finup-sync', fn) : fn();
}

async function pullIfNewer(token: string) {
  const s = getState();
  const me = await api.me(token);
  if (me.sync.revision === s.revision && s.lastSync) {
    touchLastSync();
    return;
  }
  const remote = await api.pull(token);
  adoptCloud(remote.tables, remote.revision);
}

async function pushPending(token: string) {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const s = getState();
    const count = s.ops.length;
    if (!count) return;
    try {
      const res = await api.push(token, {
        baseRevision: s.revision,
        clientId: getClientId(),
        tables: s.view,
        meta: { source: 'web', exportedAt: new Date().toISOString() },
      });
      markPushed(count, res.revision);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const remote = (err.body as { sync?: SyncPayload } | null)?.sync;
        if (remote) {
          // Rebase: cloud becomes the base, our ops replay on top, loop pushes again.
          setState({ base: normalizeTables(remote.tables), revision: remote.revision }, { persist: true });
          continue;
        }
      }
      throw err;
    }
  }
  throw new Error('Cloud kept changing while syncing. Will retry shortly.');
}

async function cycle() {
  do {
    again = false;
    const { token } = getState();
    if (!token) return;
    setState({ status: 'syncing', error: null });
    try {
      await runExclusive(async () => {
        if (getState().ops.length) await pushPending(token);
        else await pullIfNewer(token);
      });
      setState({ status: 'idle', error: null });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return; // handled by unauthorized handler
      setState({ status: isTransient(err) ? 'offline' : 'error', error: errMessage(err) });
      return;
    }
  } while (again || getState().ops.length > 0);
}

/** Sync now. Concurrent calls coalesce into one extra pass. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = cycle().finally(() => {
    running = null;
  });
  return running;
}

let debounce: ReturnType<typeof setTimeout> | undefined;

/** Record an edit locally (instant UI) and push shortly after. */
export function commit(op: Op) {
  addOp(op);
  clearTimeout(debounce);
  debounce = setTimeout(() => void syncNow(), 600);
}

/* ---------- background triggers ---------- */

let socket: Socket | null = null;

export function startBackgroundSync(): () => void {
  setUnauthorizedHandler(() => {
    stop();
    endSession();
  });

  const token = getState().token;
  if (token) {
    socket = io(API_URL, {
      transports: ['websocket'],
      auth: { token: `Bearer ${token}` },
      reconnectionDelayMax: 15_000,
    });
    socket.on('sync:updated', (p: { clientId?: string }) => {
      if (p?.clientId && p.clientId === getClientId()) return;
      void syncNow();
    });
    // After a drop we may have missed events.
    socket.io.on('reconnect', () => void syncNow());
    socket.on('connect_error', () => {
      /* polling + online events cover us; avoid noisy UI */
    });
  }

  const onOnline = () => void syncNow();
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);
  const poll = setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, 60_000);

  void syncNow();

  function stop() {
    clearTimeout(debounce);
    clearInterval(poll);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisible);
    socket?.disconnect();
    socket = null;
    setUnauthorizedHandler(null);
  }
  return stop;
}

/** Make an imported backup the cloud copy too (explicit overwrite). */
export async function importBackup(tables: FinupTables): Promise<void> {
  const token = getState().token;
  if (!token) throw new Error('Not signed in.');
  replaceAllData(tables);
  setState({ status: 'syncing', error: null });
  try {
    const res = await api.push(token, {
      baseRevision: getState().revision,
      clientId: getClientId(),
      tables: getState().view,
      meta: { source: 'web-import', exportedAt: new Date().toISOString() },
      force: true,
    });
    adoptCloud(getState().view, res.revision);
    setState({ status: 'idle', error: null });
  } catch (err) {
    setState({ status: isTransient(err) ? 'offline' : 'error', error: errMessage(err) });
    throw err;
  }
}
