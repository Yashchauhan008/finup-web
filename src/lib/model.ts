import type { FinupTables } from './api';

export type Row = Record<string, unknown>;

export type Txn = {
  id: number;
  account_id: number | null;
  to_account_id: number | null;
  goal_id: number | null;
  type: 'expense' | 'income' | 'transfer' | 'invest' | string;
  amount: number;
  category_id: number | null;
  person_id: number | null;
  counterparty: string | null;
  note: string | null;
  ref: string | null;
  sms_body: string | null;
  status: string;
  occurred_at: number;
  created_at: number;
  affects_balance: number;
};

export const num = (v: unknown, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

export const rows = (t: FinupTables, k: string): Row[] => (Array.isArray(t[k]) ? t[k] : []);

/* ---------- formatting ---------- */

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inrPrecise = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });

export const money = (n: number, precise = false) => (precise ? inrPrecise : inr).format(n || 0);
export const moneyCompact = (n: number) => `₹${compact.format(n || 0)}`;

const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' });
const shortFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });

export const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export function dayLabel(ms: number, now = Date.now()) {
  const diff = Math.round((startOfDay(now) - startOfDay(ms)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return dayFmt.format(ms);
}
export const timeLabel = (ms: number) => timeFmt.format(ms);
export const shortDate = (ms: number) => shortFmt.format(ms);

export function relativeTime(iso: string | null) {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** yyyy-mm-ddThh:mm in local time, for <input type="datetime-local">. */
export function toLocalInput(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- selectors ---------- */

export const activeAccounts = (t: FinupTables) => rows(t, 'accounts').filter((a) => num(a.archived) === 0);

export const byId = (list: Row[]) => {
  const m = new Map<number, Row>();
  for (const r of list) m.set(num(r.id), r);
  return m;
};

/** Counts toward personal spend/income (person-ledger and transfers/invest excluded). */
export const isSpend = (t: Row) => t.type === 'expense' && t.person_id == null;
export const isEarn = (t: Row) => t.type === 'income' && t.person_id == null;

export function sortedTxns(t: FinupTables): Row[] {
  return [...rows(t, 'transactions')].sort(
    (a, b) => num(b.occurred_at) - num(a.occurred_at) || num(b.id) - num(a.id),
  );
}

export function monthRange(offset = 0, now = new Date()) {
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1).getTime();
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1).getTime();
  return { from, to };
}

export function sumBetween(list: Row[], pred: (t: Row) => boolean, from: number, to: number) {
  let s = 0;
  for (const t of list) {
    const at = num(t.occurred_at);
    if (at >= from && at < to && pred(t)) s += num(t.amount);
  }
  return s;
}

export function dailySeries(list: Row[], pred: (t: Row) => boolean, days: number, now = Date.now()) {
  const today = startOfDay(now);
  const first = new Date(today);
  first.setDate(first.getDate() - (days - 1));
  const start = first.getTime();
  const out = Array.from({ length: days }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    return { at: d.getTime(), value: 0 };
  });
  for (const t of list) {
    if (!pred(t)) continue;
    const at = num(t.occurred_at);
    if (at < start) continue;
    const idx = Math.round((startOfDay(at) - start) / 86_400_000);
    if (idx >= 0 && idx < days) out[idx]!.value += num(t.amount);
  }
  return out;
}

export function categoryBreakdown(t: FinupTables, from: number, to: number) {
  const cats = byId(rows(t, 'categories'));
  const sums = new Map<number | null, number>();
  for (const x of rows(t, 'transactions')) {
    const at = num(x.occurred_at);
    if (!isSpend(x) || at < from || at >= to) continue;
    const k = x.category_id == null ? null : num(x.category_id);
    sums.set(k, (sums.get(k) ?? 0) + num(x.amount));
  }
  return [...sums.entries()]
    .map(([id, value]) => ({
      id,
      name: id == null ? 'Uncategorised' : String(cats.get(id)?.name ?? 'Uncategorised'),
      value,
    }))
    .sort((a, b) => b.value - a.value);
}

export const accountName = (accounts: Map<number, Row>, id: unknown) =>
  id == null ? '—' : String(accounts.get(num(id))?.name ?? '—');

export function txnTitle(t: Row, cats: Map<number, Row>, people: Map<number, Row>) {
  const note = String(t.note ?? '').trim();
  if (note) return note;
  const cp = String(t.counterparty ?? '').trim();
  if (cp) return cp;
  if (t.person_id != null) {
    const p = people.get(num(t.person_id));
    if (p) return String(p.name);
  }
  if (t.type === 'transfer') return 'Transfer';
  if (t.type === 'invest') return num(t.amount) < 0 ? 'Goal withdrawal' : 'Goal contribution';
  if (t.category_id != null) return String(cats.get(num(t.category_id))?.name ?? 'Transaction');
  return 'Transaction';
}

/* Same palette as the Flutter app (AppColors.cardGradients). */
export const ACCOUNT_GRADIENTS = [
  'linear-gradient(135deg, #7471e3, #b7a2ea, #f1c6dd)',
  'linear-gradient(135deg, #3a36a0, #6f6bda)',
  'linear-gradient(135deg, #15151c, #3b3b4d)',
  'linear-gradient(135deg, #e79bc0, #f6d4c2)',
];
export const gradientAt = (i: unknown) => ACCOUNT_GRADIENTS[Math.abs(num(i)) % ACCOUNT_GRADIENTS.length]!;

/** Group an already-sorted list by calendar day. */
export function groupByDay(list: Row[]) {
  const groups: Array<{ label: string; at: number; items: Row[] }> = [];
  for (const t of list) {
    const label = dayLabel(num(t.occurred_at));
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(t);
    else groups.push({ label, at: num(t.occurred_at), items: [t] });
  }
  return groups;
}
