import { number } from '@/lib/format';

/** A share as a ranked list with thin bars: easier to read than a donut, and it states the numbers. */
export function ShareList({ rows, label }: { rows: { label: string; value: number }[]; label: string }) {
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const max = Math.max(1, ...sorted.map((r) => r.value));
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {sorted.map((r, i) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink">{r.label}</span>
            <span className="font-mono text-xs text-ink-secondary">{number(r.value)}</span>
          </div>
          <div className="mt-1.5 h-1 rounded-full bg-raised" aria-hidden="true">
            <div className={`h-1 rounded-full ${i === 0 ? 'bg-brand-600' : 'bg-slate-300'}`} style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
