const API_URL = (import.meta.env.VITE_API_URL as string)?.replace(/\/$/, '') ||
  'https://api.finup.yashchauhan.pro';

export { API_URL };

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

export type FinupTableName = (typeof FINUP_TABLES)[number];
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
    this.status = status;
    this.body = body;
  }
}

async function request<T>(
  path: string,
  opts: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const headers = new Headers(opts.headers);
  if (!headers.has('Content-Type') && opts.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (opts.token) headers.set('Authorization', `Bearer ${opts.token}`);

  const res = await fetch(`${API_URL}${path}`, { ...opts, headers });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data && 'message' in data
        ? String((data as { message: string }).message)
        : `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }
  return data as T;
}

export const api = {
  signup(body: { name: string; email: string; password: string }) {
    return request<{ token: string; user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  login(body: { email: string; password: string }) {
    return request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  me(token: string) {
    return request<{ user: User; sync: { revision: number; updatedAt: string | null; clientId: string | null } }>(
      '/sync/me',
      { token },
    );
  },
  pull(token: string) {
    return request<SyncPayload>('/sync/pull', { token });
  },
  push(
    token: string,
    body: {
      baseRevision: number;
      clientId: string;
      tables: FinupTables;
      meta?: Record<string, unknown>;
      force?: boolean;
    },
  ) {
    return request<{ revision: number; updatedAt: string; clientId: string }>('/sync/push', {
      method: 'POST',
      token,
      body: JSON.stringify(body),
    });
  },
};
