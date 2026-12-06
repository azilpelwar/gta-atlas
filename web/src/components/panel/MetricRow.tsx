import type { City, Metric } from '@/api/types';
import { CITY_LABEL, fmtBetterThan, fmtValue } from '@/lib/format';
import { fmt, S } from '@/lib/strings';
import { t } from '@/lib/i18n';

/** One metric: value with units, city median, a within-city position bar, year and source (FR-10). */
export function MetricRow({ m, city, precision, sourceName, rounded }: { m: Metric; city: City; precision?: number; sourceName?: string; rounded?: boolean }) {
  const hidden = m.status === 'suppressed' || m.status === 'not_available';
  // E-08: the source rounds its counts, so a 0 may be a small number.
  const nearZero = !hidden && rounded && m.value === 0;
  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[14px] text-ds-muted">{m.label}</span>
        <span className={`text-right text-[15px] font-medium tabular-nums ${hidden ? 'text-ds-muted' : 'text-ds-text'}`}>
          {hidden ? (m.status === 'suppressed' ? t('Hidden', 'Masqué') : t('Not available', 'Non disponible')) : nearZero ? t('0 or near 0', '0 ou presque 0') : fmtValue(m.value, m.unit, precision)}
        </span>
      </div>
      {m.pct_city !== null && !hidden && (
        <div className="mt-2 flex items-center gap-2" aria-label={`Better than ${Math.round(m.pct_city)}% of ${CITY_LABEL[city]} areas`}>
          <div className="relative h-1.5 flex-1 rounded-full bg-ds-canvas">
            <div className="absolute inset-y-0 left-0 rounded-full bg-ds-accent-border" style={{ width: `${m.pct_city}%` }} />
            <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ds-card bg-ds-accent" style={{ left: `${m.pct_city}%` }} />
          </div>
          <span className="w-[108px] shrink-0 whitespace-nowrap text-right text-[12px] tabular-nums text-ds-muted">{fmtBetterThan(m.pct_city)}</span>
        </div>
      )}
      <p className="mt-1 text-[12px] text-ds-muted">
        {m.city_median !== null && !hidden && <>{fmt(S.panel.cityMedian, { city: CITY_LABEL[city], value: fmtValue(m.city_median, m.unit, precision) })} · </>}
        <span className="tabular-nums">{m.year}</span>
        {sourceName && (
          <>
            {' · '}
            <a href={`/sources#${m.source}`} className="hover:text-ds-text hover:underline">{sourceName}</a>
          </>
        )}
      </p>
      {nearZero && <p className="mt-1 text-[12px] text-ds-muted">{t('Rounded by source: the true figure may be a small number.', 'Arrondi par la source : le chiffre réel peut être un petit nombre.')}</p>}
      {m.status === 'suppressed' && <p className="mt-1 text-[12px] text-ds-muted">{S.panel.suppressed}</p>}
      {m.status === 'low_confidence' && <p className="mt-1 text-[12px] text-ds-muted">{S.panel.lowConfidence}: based on few residents or events.</p>}
      {m.status === 'stale' && <p className="mt-1 text-[12px] text-ds-danger">{S.panel.stale}</p>}
    </div>
  );
}
