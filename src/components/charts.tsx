import { useId } from 'react';
import { money, moneyCompact, shortDate } from '../lib/model';

type Point = { at: number; value: number };

function smooth(points: Array<[number, number]>) {
  if (!points.length) return '';
  let d = `M ${points[0]![0]} ${points[0]![1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    const cx = (x0 + x1) / 2;
    d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
  }
  return d;
}

/** Spend-over-time area chart. Described by `label`; the raw numbers are in the sr-only table. */
export function AreaChart({ data, label, height = 190 }: { data: Point[]; label: string; height?: number }) {
  const id = useId();
  const w = 640;
  const padX = 8;
  const padTop = 12;
  const padBottom = 24;
  const max = Math.max(...data.map((d) => d.value), 1);
  const step = data.length > 1 ? (w - padX * 2) / (data.length - 1) : 0;
  const pts = data.map((d, i) => [padX + i * step, height - padBottom - (d.value / max) * (height - padTop - padBottom)] as [number, number]);
  const line = smooth(pts);
  const area = pts.length ? `${line} L ${pts[pts.length - 1]![0]} ${height - padBottom} L ${pts[0]![0]} ${height - padBottom} Z` : '';
  const total = data.reduce((s, d) => s + d.value, 0);
  const ticks = [0, Math.floor((data.length - 1) / 2), data.length - 1].filter((v, i, a) => data.length && a.indexOf(v) === i);

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${w} ${height}`} role="img" aria-label={`${label}. Total ${money(total)} over ${data.length} days, peak ${money(max)}.`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart)" stopOpacity="0.38" />
            <stop offset="100%" stopColor="var(--chart)" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={padX} x2={w - padX} y1={padTop + f * (height - padTop - padBottom)} y2={padTop + f * (height - padTop - padBottom)} className="grid-line" />
        ))}
        <path d={area} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke="var(--chart)" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {ticks.map((i) => (
          <text key={i} x={pts[i]![0]} y={height - 6} textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} className="axis">
            {shortDate(data[i]!.at)}
          </text>
        ))}
      </svg>
      <figcaption className="sr-only">{label}</figcaption>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead>
          <tr><th scope="col">Date</th><th scope="col">Amount</th></tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.at}><th scope="row">{shortDate(d.at)}</th><td>{money(d.value)}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function Sparkline({ values, tone = 'chart' }: { values: number[]; tone?: 'chart' | 'inverse' }) {
  const w = 160;
  const h = 44;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? (w - 4) / (values.length - 1) : 0;
  const pts = values.map((v, i) => [2 + i * step, h - 3 - (v / max) * (h - 8)] as [number, number]);
  const line = smooth(pts);
  return (
    <svg className={`spark ${tone}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {pts.length > 0 && <path d={`${line} L ${pts[pts.length - 1]![0]} ${h} L ${pts[0]![0]} ${h} Z`} className="spark-fill" />}
      <path d={line} className="spark-line" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Meter({ value, label, tone = 'accent' }: { value: number; label: string; tone?: 'accent' | 'warn' | 'danger' | 'ok' }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`meter ${tone}`}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-valuetext={`${Math.round(value)}%`}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

const SLICE_COLORS = ['#8e8bea', '#ebb9d6', '#5b57c4', '#34b892', '#f0a95c', '#e5677f', '#6fb8e8', '#b7a2ea'];

/** Spending by category. Always paired with a legend list so colour is never the only cue. */
export function Donut({ data, total, label }: { data: Array<{ name: string; value: number }>; total: number; label: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const offsets = data.reduce<number[]>((a, d, i) => [...a, (a[i] ?? 0) + (total ? (d.value / total) * c : 0)], [0]);
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${label}. Total ${money(total)}.`}>
        <circle cx="70" cy="70" r={r} fill="none" stroke="var(--bg-soft)" strokeWidth="18" />
        {total > 0 &&
          data.map((d, i) => {
            const len = (d.value / total) * c;
            return (
              <circle
                key={d.name}
                cx="70"
                cy="70"
                r={r}
                fill="none"
                stroke={SLICE_COLORS[i % SLICE_COLORS.length]}
                strokeWidth="18"
                strokeDasharray={`${Math.max(0, len - 1.5)} ${c}`}
                strokeDashoffset={-offsets[i]!}
                transform="rotate(-90 70 70)"
              />
            );
          })}
        <text x="70" y="68" textAnchor="middle" className="donut-total">{moneyCompact(total)}</text>
        <text x="70" y="84" textAnchor="middle" className="axis">spent</text>
      </svg>
      <ul className="legend">
        {data.map((d, i) => (
          <li key={d.name}>
            <span className="dot" style={{ background: SLICE_COLORS[i % SLICE_COLORS.length] }} aria-hidden="true" />
            <span className="legend-name">{d.name}</span>
            <span className="legend-val">{money(d.value)}</span>
            <span className="legend-pct">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
