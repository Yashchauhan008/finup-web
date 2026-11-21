import type { FinupTables, User } from './api';
import { FINUP_TABLES } from './api';

const KEYS = {
  token: 'finup.token',
  user: 'finup.user',
  clientId: 'finup.clientId',
  revision: 'finup.revision',
  dirty: 'finup.dirty',
  tables: 'finup.tables',
  lastSync: 'finup.lastSync',
} as const;

function emptyTables(): FinupTables {
  const t: FinupTables = {};
  for (const name of FINUP_TABLES) t[name] = [];
  return t;
}

export function getClientId(): string {
  let id = localStorage.getItem(KEYS.clientId);
  if (!id) {
    id = `web-${crypto.randomUUID()}`;
    localStorage.setItem(KEYS.clientId, id);
  }
  return id;
}

export function getToken(): string | null {
  return localStorage.getItem(KEYS.token);
}

export function setSession(token: string, user: User) {
  localStorage.setItem(KEYS.token, token);
  localStorage.setItem(KEYS.user, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(KEYS.token);
  localStorage.removeItem(KEYS.user);
}

export function getUser(): User | null {
  const raw = localStorage.getItem(KEYS.user);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function getRevision(): number {
  return Number(localStorage.getItem(KEYS.revision) || '0');
}

export function setRevision(n: number) {
  localStorage.setItem(KEYS.revision, String(n));
}

export function isDirty(): boolean {
  return localStorage.getItem(KEYS.dirty) === '1';
}

export function markDirty() {
  localStorage.setItem(KEYS.dirty, '1');
}

export function clearDirty() {
  localStorage.setItem(KEYS.dirty, '0');
}

export function getTables(): FinupTables {
  const raw = localStorage.getItem(KEYS.tables);
  if (!raw) return emptyTables();
  try {
    const parsed = JSON.parse(raw) as FinupTables;
    const out = emptyTables();
    for (const name of FINUP_TABLES) {
      out[name] = Array.isArray(parsed[name]) ? parsed[name] : [];
    }
    return out;
  } catch {
    return emptyTables();
  }
}

export function setTables(tables: FinupTables, { dirty = true }: { dirty?: boolean } = {}) {
  const out = emptyTables();
  for (const name of FINUP_TABLES) {
    out[name] = Array.isArray(tables[name]) ? tables[name] : [];
  }
  localStorage.setItem(KEYS.tables, JSON.stringify(out));
  if (dirty) markDirty();
}

export function getLastSync(): string | null {
  return localStorage.getItem(KEYS.lastSync);
}

export function setLastSync(iso: string) {
  localStorage.setItem(KEYS.lastSync, iso);
}

export function nextLocalId(table: string): number {
  const rows = getTables()[table] || [];
  let max = 0;
  for (const r of rows) {
    const id = Number(r.id);
    if (Number.isFinite(id) && id > max) max = id;
  }
  return max + 1;
}
