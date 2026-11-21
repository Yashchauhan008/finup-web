import type { FinupTables } from './api';

/** Last N days expense totals for spark/area charts. */
export function dailyExpenses(tables: FinupTables, days = 14): number[] {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (days - 1));
  const buckets = Array.from({ length: days }, () => 0);
  for (const t of tables.transactions || []) {
    if (t.type !== 'expense' || t.person_id != null) continue;
    const ms = Number(t.occurred_at || 0);
    if (!ms) continue;
    const d = new Date(ms);
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const idx = Math.round((day.getTime() - start.getTime()) / 86400000);
    if (idx >= 0 && idx < days) buckets[idx] += Number(t.amount) || 0;
  }
  return buckets;
}

export function dailyIncome(tables: FinupTables, days = 14): number[] {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - (days - 1));
  const buckets = Array.from({ length: days }, () => 0);
  for (const t of tables.transactions || []) {
    if (t.type !== 'income') continue;
    const ms = Number(t.occurred_at || 0);
    if (!ms) continue;
    const d = new Date(ms);
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const idx = Math.round((day.getTime() - start.getTime()) / 86400000);
    if (idx >= 0 && idx < days) buckets[idx] += Number(t.amount) || 0;
  }
  return buckets;
}

export function monthExpense(tables: FinupTables): number {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let s = 0;
  for (const t of tables.transactions || []) {
    if (t.type !== 'expense' || t.person_id != null) continue;
    if (Number(t.occurred_at || 0) >= from) s += Number(t.amount) || 0;
  }
  return s;
}

export function monthIncome(tables: FinupTables): number {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let s = 0;
  for (const t of tables.transactions || []) {
    if (t.type !== 'income') continue;
    if (Number(t.occurred_at || 0) >= from) s += Number(t.amount) || 0;
  }
  return s;
}

/** Smooth SVG path from values. */
export function areaPath(values: number[], w: number, h: number, pad = 8) {
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? (w - pad * 2) / (values.length - 1) : 0;
  const pts = values.map((v, i) => {
    const x = pad + i * step;
    const y = h - pad - (v / max) * (h - pad * 2);
    return [x, y] as const;
  });
  if (!pts.length) return { line: '', area: '' };
  let d = `M ${pts[0]![0]} ${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  const area = `${d} L ${pts[pts.length - 1]![0]} ${h - pad} L ${pts[0]![0]} ${h - pad} Z`;
  return { line: d, area };
}

export function barsPath(values: number[], w: number, h: number) {
  const max = Math.max(...values, 1);
  const gap = 3;
  const barW = Math.max(4, (w - gap * (values.length + 1)) / values.length);
  return values.map((v, i) => {
    const bh = Math.max(2, (v / max) * (h - 8));
    const x = gap + i * (barW + gap);
    const y = h - bh;
    return { x, y, w: barW, h: bh };
  });
}
