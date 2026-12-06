import type { Breakdown } from '@/api/types';
import { fmtNumber } from '@/lib/format';
import { META } from './text';

/** Horizontal bars for a census breakdown. One series, accent only; values always printed (never colour alone). */
export function BreakdownBars({ b, limit = 8 }: { b: Breakdown; limit?: number }) {
  const items = b.items.filter((i) => i.value !== null).sort((x, y) => (y.value ?? 0) - (x.value ?? 0));
  const ordered = /age|size|income|dwelling_age/i.test(b.label) ? b.items.filter((i) => i.value !== null) : items.slice(0, limit);
  const max = Math.max(1, ...ordered.map((i) => i.value ?? 0));
  if (b.status === 'suppressed' || ordered.length === 0) return <p className="text-[13px] text-ds-muted">Hidden by the publisher to protect privacy.</p>;
  return (
    <figure>
      <figcaption className="mb-2 flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ds-text">{b.label}</span>
        <span className={META}>{b.unit}</span>
      </figcaption>
      <ul className="space-y-1.5">
        {ordered.map((i) => (
          <li key={i.label} className="grid grid-cols-[minmax(0,1fr)_96px_44px] items-center gap-2 text-[13px]">
            <span className="truncate text-ds-muted" title={i.label}>{i.label}</span>
            <span className="h-2 rounded-full bg-ds-canvas">
              <span className="block h-2 rounded-full bg-ds-accent" style={{ width: `${((i.value ?? 0) / max) * 100}%`, opacity: 0.85 }} />
            </span>
            <span className="text-right tabular-nums text-ds-text">{fmtNumber(i.value, 1)}%</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
