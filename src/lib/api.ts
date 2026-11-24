const API_URL =
  ((import.meta.env?.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '') ||
  'https://api.finup.yashchauhan.pro';

export { API_URL };

/** Tables mirrored from the FinUp app's SQLite backup (same list as the server). */
export const FINUP_TABLES = [
  'accounts',
  'categories',
  'transactions',
  'people',
  'ledger',
  'rules',
  'budgets',
  'goals',
  'tags',
  'txn_tags',
  'receipts',
  'deleted_refs',
] as const;

export type FinupTables = Record<string, Record<string, unknown>[]>;
export type User = { id: string; name: string; email: string };

export type SyncPayload = {
  revision: number;
  updatedAt: string | null;
  clientId: string | null;
  tables: FinupTables;
  meta?: Record<string, unknown>;
};

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/** True for failures where retrying later makes sense (offline, timeout, 5xx). */
export function isTransient(err: unknown) {
  if (err instanceof ApiError) return err.status === 0 || err.status >= 500;
  return false;
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

async function request<T>(
  path: string,
  opts: Omit<RequestInit, 'body'> & { token?: string | null; json?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const { token, json, timeoutMs = 30_000, ...init } = opts;
  const headers = new Headers(init.headers);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      body: json === undefined ? undefined : JSON.stringify(json),
      signal: ctrl.signal,
    });
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'AbortError';
    throw new ApiError(timedOut ? 'The server took too long to respond.' : 'You appear to be offline.', 0, null);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'message' in data
        ? String((data as { message: unknown }).message)
        : `Request failed (${res.status})`;
    // A rejected token on an authenticated call means the session is over.
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export type SyncMe = { revision: number; updatedAt: string | null; clientId: string | null };

export const api = {
  signup: (body: { name: string; email: string; password: string }) =>
    request<{ token: string; user: User }>('/auth/signup', { method: 'POST', json: body }),
  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: User }>('/auth/login', { method: 'POST', json: body }),
  me: (token: string) => request<{ user: User; sync: SyncMe }>('/sync/me', { token }),
  pull: (token: string) => request<SyncPayload>('/sync/pull', { token }),
  push: (
    token: string,
    body: { baseRevision: number; clientId: string; tables: FinupTables; meta?: Record<string, unknown>; force?: boolean },
  ) =>
    request<{ revision: number; updatedAt: string; clientId: string }>('/sync/push', {
      method: 'POST',
      token,
      json: body,
      timeoutMs: 60_000,
    }),
};
