import type { City, Metric } from '@/api/types';
import { CITY_LABEL, fmtBetterThan, fmtValue, fmtValueParts } from '@/lib/format';
import { fmt, S } from '@/lib/strings';
import { t } from '@/lib/i18n';
import { META } from './text';

/**
 * One metric: value with units, city median and a within-city position bar (FR-10). The data year and source are
 * listed once per panel section (SectionSources), not on every row (D-156).
 */
export function MetricRow({ m, city, precision, rounded }: { m: Metric; city: City; precision?: number; rounded?: boolean }) {
  const hidden = m.status === 'suppressed' || m.status === 'not_available';
  // E-08: the source rounds its counts, so a 0 may be a small number.
  const nearZero = !hidden && rounded && m.value === 0;
  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 text-[14px] leading-snug text-ds-muted">{m.label}</span>
        <MetricValue m={m} hidden={hidden} nearZero={!!nearZero} precision={precision} />
      </div>
      {m.pct_city !== null && !hidden && (
        <div className="mt-2 flex items-center gap-2" aria-label={`Better than ${Math.round(m.pct_city)}% of ${CITY_LABEL[city]} areas`}>
          <div className="relative h-1.5 flex-1 rounded-full bg-ds-canvas">
            <div className="absolute inset-y-0 left-0 rounded-full bg-ds-accent-border" style={{ width: `${m.pct_city}%` }} />
            <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ds-card bg-ds-accent" style={{ left: `${m.pct_city}%` }} />
          </div>
          <span className={`w-[108px] shrink-0 whitespace-nowrap text-right ${META}`}>{fmtBetterThan(m.pct_city)}</span>
        </div>
      )}
      {m.city_median !== null && !hidden && (
        <p className={`mt-1 ${META}`}>{fmt(S.panel.cityMedian, { city: CITY_LABEL[city], value: fmtValue(m.city_median, m.unit, precision) })}</p>
      )}
      {nearZero && <p className={`mt-1 ${META}`}>{t('Rounded by source: the true figure may be a small number.', 'Arrondi par la source : le chiffre réel peut être un petit nombre.')}</p>}
      {m.status === 'suppressed' && <p className={`mt-1 ${META}`}>{S.panel.suppressed}</p>}
      {m.status === 'low_confidence' && <p className={`mt-1 ${META}`}>{S.panel.lowConfidence}: based on few residents or events.</p>}
      {m.status === 'stale' && <p className="mt-1 text-[12px] leading-snug text-ds-danger">{S.panel.stale}</p>}
    </div>
  );
}

/** The figure in medium-weight tabular numerals, the unit after it in regular weight. */
function MetricValue({ m, hidden, nearZero, precision }: { m: Metric; hidden: boolean; nearZero: boolean; precision?: number }) {
  if (hidden || nearZero) {
    const text = hidden ? (m.status === 'suppressed' ? t('Hidden', 'Masqué') : t('Not available', 'Non disponible')) : t('0 or near 0', '0 ou presque 0');
    return <span className="shrink-0 text-right text-[14px] text-ds-muted">{text}</span>;
  }
  const { num, unit } = fmtValueParts(m.value, m.unit, precision);
  return (
    <span className="max-w-[62%] text-right leading-snug [text-wrap:pretty]">
      <span className="whitespace-nowrap text-[16px] font-medium tabular-nums tracking-tight text-ds-text">{num}</span>
      {/* "3-yr" must not break at its hyphen: use a non-breaking hyphen (U+2011). */}
      {unit && <span className="text-[13px] font-normal text-ds-muted"> {unit.replace(/(\d)-(?=\p{L})/gu, '$1\u2011')}</span>}
    </span>
  );
}
