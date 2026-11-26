import { useSyncExternalStore } from 'react';
import type { FinupTables, User } from './api';
import { emptyTables, normalizeTables, replay, type Op } from './ops';

/**
 * Single source of truth for the web client.
 *
 *   view = replay(base, ops)
 *
 * `base` is the last cloud snapshot we saw, `ops` are edits not yet accepted by
 * the server. Both survive reloads (localStorage) so the site works offline.
 */

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';

export type State = {
  user: User | null;
  token: string | null;
  base: FinupTables;
  revision: number;
  ops: readonly Op[];
  lastSync: string | null;
  status: SyncStatus;
  error: string | null;
  /** base + pending ops (what the UI renders). */
  view: FinupTables;
  /** Set when localStorage refused a write (quota/private mode). */
  persistFailed: boolean;
};

const K = {
  session: 'finup.session',
  data: 'finup.v2.data',
  client: 'finup.clientId',
  legacy: ['finup.token', 'finup.user', 'finup.revision', 'finup.dirty', 'finup.tables', 'finup.lastSync'],
} as const;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function load(): State {
  try {
    for (const k of K.legacy) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  const session = read<{ token: string; user: User }>(K.session);
  const data = read<{ base: FinupTables; revision: number; ops: Op[]; lastSync: string | null }>(K.data);
  const base = data ? normalizeTables(data.base) : emptyTables();
  const ops = data && Array.isArray(data.ops) ? data.ops : [];
  return {
    user: session?.user ?? null,
    token: session?.token ?? null,
    base,
    revision: data?.revision ?? 0,
    ops,
    lastSync: data?.lastSync ?? null,
    status: 'idle',
    error: null,
    view: replay(base, ops),
    persistFailed: false,
  };
}

let state: State = load();
const listeners = new Set<() => void>();

export const getState = () => state;

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useStore(): State {
  return useSyncExternalStore(subscribe, getState, getState);
}

function persist(next: State): boolean {
  const ok = write(K.data, { base: next.base, revision: next.revision, ops: next.ops, lastSync: next.lastSync });
  return ok;
}

/** Replace state; recompute `view` only when base/ops changed. */
export function setState(patch: Partial<Omit<State, 'view'>>, opts: { persist?: boolean } = {}) {
  const next: State = { ...state, ...patch };
  if (patch.base !== undefined || patch.ops !== undefined) next.view = replay(next.base, next.ops);
  if (opts.persist) next.persistFailed = !persist(next);
  state = next;
  for (const l of listeners) l();
}

/* ---------- session ---------- */

export function getClientId(): string {
  try {
    let id = localStorage.getItem(K.client);
    if (!id) {
      id = `web-${crypto.randomUUID()}`;
      localStorage.setItem(K.client, id);
    }
    return id;
  } catch {
    return `web-${crypto.randomUUID()}`;
  }
}

export function startSession(token: string, user: User) {
  write(K.session, { token, user });
  // A different account must never inherit someone else's cached data.
  if (state.user && state.user.id !== user.id) wipeData();
  setState({ token, user, status: 'idle', error: null });
}

function wipeData() {
  try {
    localStorage.removeItem(K.data);
  } catch {
    /* ignore */
  }
  const base = emptyTables();
  state = { ...state, base, revision: 0, ops: [], lastSync: null, view: base };
}

export function endSession() {
  try {
    localStorage.removeItem(K.session);
  } catch {
    /* ignore */
  }
  wipeData();
  setState({ user: null, token: null, status: 'idle', error: null });
}

/** Drop the local cache and pending edits; next sync re-downloads everything. */
export function resetLocalData() {
  wipeData();
  setState({ status: 'idle', error: null });
}

/* ---------- data ---------- */

export function addOp(op: Op) {
  setState({ ops: [...state.ops, op] }, { persist: true });
}

export const hasPending = (s: State = state) => s.ops.length > 0;

/** Cloud tables with no pending local edits are fully replaced. */
export function adoptCloud(tables: FinupTables, revision: number) {
  setState(
    { base: normalizeTables(tables), revision, lastSync: new Date().toISOString() },
    { persist: true },
  );
}

/** Our first `count` ops were accepted by the server at `revision`. */
export function markPushed(count: number, revision: number) {
  setState(
    {
      base: replay(state.base, state.ops.slice(0, count)),
      ops: state.ops.slice(count),
      revision,
      lastSync: new Date().toISOString(),
    },
    { persist: true },
  );
}

export function touchLastSync() {
  setState({ lastSync: new Date().toISOString() }, { persist: true });
}

/* Another tab changed the data: follow it. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === K.data || e.key === K.session || e.key === null) {
      const fresh = load();
      state = { ...fresh, status: state.status, error: state.error };
      for (const l of listeners) l();
    }
  });
}

/** Replace everything (base + pending edits) with an imported backup. */
export function replaceAllData(tables: FinupTables) {
  setState({ base: normalizeTables(tables), ops: [] }, { persist: true });
}
