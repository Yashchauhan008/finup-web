import { api, ApiError, API_URL, type FinupTables, type SyncPayload } from './api';
import { dataWeight } from './data';
import {
  clearDirty,
  getClientId,
  getRevision,
  getTables,
  getToken,
  isDirty,
  setLastSync,
  setRevision,
  setTables,
} from './storage';
import { io, type Socket } from 'socket.io-client';

export type SyncResult =
  | { ok: true; revision: number; pulled: boolean; pushed: boolean }
  | { ok: false; error: string; conflict?: SyncPayload };

let socket: Socket | null = null;
let syncInFlight: Promise<SyncResult> | null = null;

export function applyRemoteTables(payload: SyncPayload) {
  setTables(payload.tables || {}, { dirty: false });
  setRevision(payload.revision);
  clearDirty();
  setLastSync(new Date().toISOString());
}

/** Always pull cloud snapshot into local storage (does not push). */
export async function pullOnly(): Promise<SyncResult> {
  const token = getToken();
  if (!token) return { ok: false, error: 'Not signed in' };
  try {
    const remote = await api.pull(token);
    applyRemoteTables(remote);
    return { ok: true, revision: remote.revision, pulled: true, pushed: false };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Pull failed' };
  }
}

/**
 * Two-way sync with safety:
 * - Prefer pull when local is empty/sparse vs richer cloud
 * - Never silently push empty local over non-empty cloud unless force
 */
export async function runSync(opts: { force?: boolean } = {}): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = doSync(opts).finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function doSync(opts: { force?: boolean }): Promise<SyncResult> {
  const token = getToken();
  if (!token) return { ok: false, error: 'Not signed in' };

  const clientId = getClientId();
  let revision = getRevision();
  let pulled = false;
  let pushed = false;
  const local = getTables();
  const localWeight = dataWeight(local);

  try {
    // Always refresh from cloud first when local is empty or not dirty.
    if (!opts.force && (!isDirty() || localWeight === 0)) {
      const remote = await api.pull(token);
      const remoteWeight = dataWeight(remote.tables || {});
      if (remote.revision !== revision || remoteWeight > localWeight) {
        applyRemoteTables(remote);
        pulled = true;
        revision = remote.revision;
      } else {
        setLastSync(new Date().toISOString());
      }
      if (!isDirty()) {
        return { ok: true, revision, pulled, pushed };
      }
    }

    if (opts.force || isDirty()) {
      // Guard: don't overwrite richer cloud with sparse browser unless forced.
      if (!opts.force) {
        const remote = await api.pull(token);
        const remoteWeight = dataWeight(remote.tables || {});
        if (remoteWeight > localWeight * 2 && remoteWeight >= 10) {
          applyRemoteTables(remote);
          return {
            ok: true,
            revision: remote.revision,
            pulled: true,
            pushed: false,
          };
        }
        revision = remote.revision;
        setRevision(revision);
      }

      try {
        const res = await api.push(token, {
          baseRevision: revision,
          clientId,
          tables: getTables(),
          force: !!opts.force,
          meta: { source: 'web', exportedAt: new Date().toISOString() },
        });
        setRevision(res.revision);
        clearDirty();
        setLastSync(new Date().toISOString());
        revision = res.revision;
        pushed = true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          const body = err.body as { sync?: SyncPayload };
          if (body?.sync) {
            return {
              ok: false,
              error:
                'Cloud data changed on another device. Choose Keep cloud or Keep this browser.',
              conflict: body.sync,
            };
          }
        }
        throw err;
      }
    }

    return { ok: true, revision, pulled, pushed };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return { ok: false, error: message };
  }
}

export async function forcePushLocal(tables?: FinupTables): Promise<SyncResult> {
  if (tables) setTables(tables, { dirty: true });
  return runSync({ force: true });
}

export function connectRealtime(onUpdate: () => void) {
  const token = getToken();
  if (!token) return () => undefined;

  disconnectRealtime();
  socket = io(API_URL, {
    transports: ['websocket'],
    auth: { token: `Bearer ${token}` },
  });
  socket.on('sync:updated', (payload: { clientId?: string }) => {
    if (payload?.clientId && payload.clientId === getClientId()) return;
    void pullOnly().then(() => onUpdate());
  });
  return () => disconnectRealtime();
}

export function disconnectRealtime() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
