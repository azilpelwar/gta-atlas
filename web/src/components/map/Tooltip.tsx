import type { LayerMeta, Meta } from '@/api/types';
import { useArea } from '@/hooks/api';
import { useDebounced } from '@/hooks/useDebounced';
import { CITY_LABEL, UNIT_LABEL, fmtShort, fmtValue, isCity } from '@/lib/format';
import { computeMatch, pctFromTileProps } from '@/lib/match';
import { fmt, S } from '@/lib/strings';
import type { HoverInfo } from './MapView';
import { t } from '@/lib/i18n';

/** FR-08: name, unit, active value with units, match score if set, top 3 facts. Follows the pointer. */
export function Tooltip({ meta, hover, active, priorities }: { meta: Meta; hover: HoverInfo; active: LayerMeta | 'match'; priorities: Record<string, number> }) {
  // Districts (D-176) are tile-only: no area record to fetch.
  const isDistrict = hover.unit === 'district';
  const area = useArea(useDebounced(isDistrict ? null : hover.id, 120));
  const city = isCity(hover.city) ? hover.city : 'toronto';
  const hasMatch = Object.values(priorities).some((w) => w > 0);
  const match = hasMatch ? computeMatch(meta, priorities, pctFromTileProps(hover.props)) : null;

  let valueLine: string | null = null;
  if (active !== 'match') {
    const m = area.data?.metrics[active.metric];
    if (m && m.value !== null) valueLine = fmtValue(m.value, m.unit || active.value_unit, active.precision);
    else if (m && (m.status === 'suppressed' || m.status === 'not_available')) valueLine = m.status === 'suppressed' ? S.panel.suppressed : S.panel.notAvailable;
    else {
      const c = Number(hover.props[`c_${active.id}`]);
      const breaks = isDistrict ? active.district_classes : active.classes[city]?.[hover.unit];
      if (breaks && c >= 0 && c <= 4) valueLine = `${fmtShort(breaks[c]!, active.value_unit, active.precision)} to ${fmtShort(breaks[c + 1]!, active.value_unit, active.precision)}`;
    }
  }
  const facts = area.data
    ? meta.layers
        .filter((l) => l.kind === 'dock' && (active === 'match' || l.id !== active.id) && l.direction !== 'neutral')
        .map((l) => ({ l, m: area.data!.metrics[l.metric] }))
        .filter((x) => x.m && x.m.status === 'ok' && x.m.value !== null && x.m.pct_city !== null)
        .sort((a, b) => b.m!.pct_city! - a.m!.pct_city!)
        .slice(0, 3)
    : [];

  const left = Math.min(hover.x + 16, window.innerWidth - 300);
  const top = Math.min(hover.y + 16, window.innerHeight - 220);
  return (
    <div role="tooltip" className="map-float pointer-events-none absolute z-30 w-[280px] p-3.5 animate-fade-in" style={{ left, top }}>
      <p className="text-[15px] font-medium leading-tight text-ds-text">{hover.name}</p>
      <p className="mt-0.5 text-[12px] text-ds-muted">
        {UNIT_LABEL[hover.unit] ?? hover.unit} · {CITY_LABEL[city]}
      </p>
      {isDistrict && <p className="mt-0.5 text-[12px] text-ds-muted">{t('Ranked across the GTA. Average of its neighbourhoods, weighted by population.', 'Classé dans toute la RGT. Moyenne de ses quartiers, pondérée par la population.')}</p>}
      {valueLine && (
        <p className="mt-2 text-[14px] text-ds-text">
          <span className="text-ds-muted">{active !== 'match' ? active.tooltip_label : ''}: </span>
          <span className="font-medium tabular-nums">{valueLine}</span>
        </p>
      )}
      {match && (
        <p className="mt-1.5 text-[14px] text-ds-text">
          {match.score === null ? (
            <span className="text-ds-muted">{S.legend.notEnough}</span>
          ) : (
            <>
              <span className="font-medium tabular-nums">{isDistrict ? fmt(t('Match {score} / 100 across the GTA', 'Correspondance {score} / 100 dans la RGT'), { score: match.score }) : fmt(S.panel.match, { score: match.score, city: CITY_LABEL[city] })}</span>
              {match.used < match.chosen && <span className="block text-[12px] text-ds-muted">{fmt(S.panel.partialMatch, { used: match.used, chosen: match.chosen })}</span>}
            </>
          )}
        </p>
      )}
      {facts.length > 0 && (
        <ul className="mt-2 space-y-0.5 border-t border-ds-border pt-2 text-[13px] text-ds-muted">
          {facts.map(({ l, m }) => (
            <li key={l.id} className="flex justify-between gap-2">
              <span className="truncate">{l.name}</span>
              <span className="shrink-0 tabular-nums text-ds-text">{fmtShort(m!.value, m!.unit || l.value_unit, l.precision)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[12px] text-ds-muted">{isDistrict ? t('Click to zoom in to its neighbourhoods', 'Cliquez pour voir ses quartiers') : t('Click for details', 'Cliquez pour les détails')}</p>
    </div>
  );
}
