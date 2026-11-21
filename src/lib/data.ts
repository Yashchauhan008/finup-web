import type { FinupTables } from './api';

export type Row = Record<string, unknown>;

export function money(n: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

export function rowCount(tables: FinupTables, key = 'transactions') {
  return Array.isArray(tables[key]) ? tables[key].length : 0;
}

export function dataWeight(tables: FinupTables) {
  return (
    rowCount(tables, 'transactions') * 10 +
    rowCount(tables, 'accounts') * 3 +
    rowCount(tables, 'people') * 2 +
    rowCount(tables, 'ledger') +
    rowCount(tables, 'categories')
  );
}

export function activeAccounts(tables: FinupTables): Row[] {
  return (tables.accounts || []).filter((a) => Number(a.archived || 0) === 0);
}

export function sortedTransactions(tables: FinupTables, limit?: number): Row[] {
  const rows = [...(tables.transactions || [])];
  rows.sort((a, b) => Number(b.occurred_at || 0) - Number(a.occurred_at || 0));
  return limit ? rows.slice(0, limit) : rows;
}

export function totals(tables: FinupTables) {
  let income = 0;
  let expense = 0;
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let today = 0;
  for (const t of tables.transactions || []) {
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') income += amt;
    if (t.type === 'expense' && t.person_id == null) {
      expense += amt;
      if (Number(t.occurred_at || 0) >= start) today += amt;
    }
  }
  const balance = activeAccounts(tables).reduce((s, a) => s + (Number(a.balance) || 0), 0);
  return { income, expense, balance, today };
}

export function catName(tables: FinupTables, id: unknown) {
  const c = (tables.categories || []).find((x) => Number(x.id) === Number(id));
  return c?.name?.toString() || 'Uncategorised';
}

export function accName(tables: FinupTables, id: unknown) {
  const a = (tables.accounts || []).find((x) => Number(x.id) === Number(id));
  return a?.name?.toString() || '—';
}

export function fmtWhen(ms: unknown) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const d = new Date(n);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ACCOUNT_GRADIENTS = [
  'linear-gradient(135deg, #7471e3, #b7a2ea, #f1c6dd)',
  'linear-gradient(135deg, #3a36a0, #6f6bda)',
  'linear-gradient(135deg, #15151c, #3b3b4d)',
  'linear-gradient(135deg, #e79bc0, #f6d4c2)',
];
