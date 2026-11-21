import { api, ApiError, API_URL, type FinupTables, type SyncPayload } from './api';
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

/**
 * Two-way sync:
 * - dirty → push (baseRevision); 409 returns cloud payload for UI resolve
 * - clean → pull if remote revision differs
 * - force → overwrite cloud with local tables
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

  try {
    if (opts.force || isDirty()) {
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
    } else {
      const remote = await api.pull(token);
      if (remote.revision !== revision) {
        applyRemoteTables(remote);
        pulled = true;
        revision = remote.revision;
      } else {
        setLastSync(new Date().toISOString());
      }
    }

    return { ok: true, revision, pulled, pushed };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    return { ok: false, error: message };
  }
}

/** Overwrite cloud with the given local tables (explicit LWW). */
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
    void runSync().then(() => onUpdate());
  });
  return () => disconnectRealtime();
}

export function disconnectRealtime() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
