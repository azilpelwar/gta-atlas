import { useState } from 'react';
import { Link } from 'react-router';
import type { City, LayerMeta, Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { MAP_NEUTRAL, rampFor, type ThemeName } from '@/design/tokens';
import { fmtShort, CITY_LABEL, UNIT_LABEL } from '@/lib/format';
import { fmt, S } from '@/lib/strings';
import { t } from '@/lib/i18n';
import { levelAtZoom } from '@/lib/map-style';

/** Why a layer has no colours in a city in this build (D-173), or null when the build does not say. */
function whyEmpty(l: LayerMeta, city: City): string | null {
  switch (l.availability?.[city]) {
    case 'no_source':
      return fmt(S.legend.noSource, { city: CITY_LABEL[city] });
    case 'not_loaded':
      return S.legend.notLoaded;
    case 'not_offered':
      return fmt(S.legend.notOffered, { city: CITY_LABEL[city] });
    default:
      return null;
  }
}

/**
 * FR-06, simplified (D-177): by default a compact card with the layer name, the colour ramp, its low and high values
 * and what the colours are ranked against at this zoom. "Details" opens the per-city breaks, no data and low
 * confidence keys, the caveat, overlay notes and the table and sources links.
 */
export function Legend({ meta, active, theme, zoom, overlays, tableHref, defaultOpen = false }: { meta: Meta; active: LayerMeta | 'match'; theme: ThemeName; zoom: number; overlays: string[]; tableHref: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const n = MAP_NEUTRAL[theme];
  const ramp = rampFor(active === 'match' ? 'match' : active.ramp, theme);
  const level = levelAtZoom(meta, active, zoom);
  const unitAtZoom = (city: City, l: LayerMeta): string | null => {
    const units = l.units[city] ?? [];
    if (units.includes('hex') && zoom >= meta.zoom.hex_from) return 'hex';
    if (units.includes('ct') && zoom >= meta.zoom.ct_from) return 'ct';
    return units.find((u) => u !== 'ct' && u !== 'hex') ?? null;
  };
  const onOverlays = meta.overlays.filter((o) => overlays.includes(o.id));
  const cities = meta.cities?.map((c) => c.id) ?? (['toronto', 'mississauga'] as City[]);
  // Low / high labels for the compact view: GTA-wide district breaks, else the first city with breaks.
  const compactBreaks: number[] | null =
    active === 'match'
      ? null
      : level === 'district'
        ? (active.district_classes ?? null)
        : (cities.map((c) => { const u = unitAtZoom(c, active); return u ? active.classes[c]?.[u] : null; }).find((b) => !!b) ?? null);
  const scope =
    level === 'district'
      ? t('Districts, ranked across the GTA', 'Districts, classés dans toute la RGT')
      : level === 'tract'
        ? t('Census tracts, ranked within each city', 'Secteurs de recensement, classés dans chaque ville')
        : t('Neighbourhoods, ranked within each city', 'Quartiers, classés dans chaque ville');

  return (
    <section aria-labelledby="legend-title" className="map-float w-[300px] max-w-[calc(100vw-24px)] p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="legend-title" className="text-[15px] font-medium tracking-tight text-ds-text">
            {active === 'match' ? S.legend.matchTitle : active.name}
          </h2>
          <p className="mt-0.5 text-[13px] leading-snug text-ds-muted">{active === 'match' ? S.legend.matchLabel : active.legend_label}</p>
        </div>
      </div>

      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full" aria-hidden="true">
        {ramp.map((c) => (
          <span key={c} className="flex-1" style={{ background: c }} />
        ))}
      </div>
      {active === 'match' ? (
        <div className="mt-1 flex justify-between text-[12px] tabular-nums text-ds-muted">
          <span>0</span><span>20</span><span>40</span><span>60</span><span>80</span><span>100</span>
        </div>
      ) : !open ? (
        <div className="mt-1 flex justify-between text-[12px] tabular-nums text-ds-muted">
          <span>{compactBreaks ? fmtShort(compactBreaks[0]!, active.value_unit, active.precision) : t('Lower', 'Plus bas')}</span>
          <span>{compactBreaks ? fmtShort(compactBreaks[5]!, active.value_unit, active.precision) : t('Higher', 'Plus haut')}</span>
        </div>
      ) : level === 'district' ? (
        <div className="mt-2">
          <div className="flex items-baseline justify-between text-[12px] text-ds-muted">
            <span className="font-medium text-ds-text">{t('All cities', 'Toutes les villes')}</span>
            <span>{UNIT_LABEL.district}</span>
          </div>
          {active.district_classes && (
            <div className="mt-0.5 grid grid-cols-6 text-[12px] tabular-nums text-ds-muted">
              {active.district_classes.map((b, i) => (
                <span key={i} className={i === 0 ? 'text-left' : i === 5 ? 'text-right' : 'text-center'}>
                  {fmtShort(b, active.value_unit, active.precision)}
                </span>
              ))}
            </div>
          )}
        </div>
      ) : (
        cities.map((city) => {
          const unit = unitAtZoom(city, active);
          const breaks = unit ? active.classes[city]?.[unit] : null;
          return (
            <div key={city} className="mt-2">
              <div className="flex items-baseline justify-between text-[12px] text-ds-muted">
                <span className="font-medium text-ds-text">{CITY_LABEL[city]}</span>
                <span>{unit ? UNIT_LABEL[unit] : ''}</span>
              </div>
              {breaks ? (
                <div className="mt-0.5 grid grid-cols-6 text-[12px] tabular-nums text-ds-muted">
                  {breaks.map((b, i) => (
                    <span key={i} className={i === 0 ? 'text-left' : i === 5 ? 'text-right' : 'text-center'}>
                      {fmtShort(b, active.value_unit, active.precision)}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="mt-0.5 text-[12px] text-ds-muted">{whyEmpty(active, city) ?? `${S.legend.noData}${!active.scored[city] && unit ? ' for ranking (fewer than 10 areas)' : ''}`}</p>
              )}
              {breaks && active.availability?.[city] === 'partial' && (
                <p className="mt-0.5 text-[12px] text-ds-muted">{fmt(S.legend.partial, { city: CITY_LABEL[city] })}</p>
              )}
            </div>
          );
        })
      )}

      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[12px] text-ds-muted" data-testid="legend-scope">{scope}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="legend-details"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex shrink-0 items-center gap-1 rounded-ds px-1.5 py-0.5 text-[12px] font-medium text-ds-accent-text hover:bg-ds-canvas"
        >
          {open ? t('Less', 'Moins') : t('Details', 'Détails')}
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} />
        </button>
      </div>

      {open && (
        <div id="legend-details">
          {level === 'district' && (
            <p className="mt-2 text-[12px] leading-snug text-ds-muted">
              {t(
                'Zoomed out, each district shows the population-weighted average of its neighbourhoods, ranked across the GTA. Zoom in to rank neighbourhoods within each city.',
                'En vue éloignée, chaque district montre la moyenne de ses quartiers pondérée par la population, classée dans toute la RGT. Zoomez pour classer les quartiers dans chaque ville.',
              )}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ds-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-[3px] border border-ds-border" style={{ background: n.noData }} aria-hidden="true" />
              {S.legend.noData}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className="inline-block h-3 w-3 rounded-[3px] border border-ds-border"
                style={{ background: `repeating-linear-gradient(135deg, ${n.hatch} 0 1.5px, ${n.lowConf} 1.5px 4px)` }}
                aria-hidden="true"
              />
              {S.legend.lowConf}
            </span>
          </div>

          {active !== 'match' && (
            <p className="mt-2 text-[12px] leading-snug text-ds-muted">
              {active.year && <span className="tabular-nums">{active.year}. </span>}
              {active.caveat}
              {active.stale && <span className="text-ds-danger"> {t('Showing the last good data.', 'Affichage des dernières données valides.')}</span>}
            </p>
          )}
          {onOverlays.length > 0 && (
            <ul className="mt-2 space-y-0.5 border-t border-ds-border pt-2 text-[12px] text-ds-muted">
              {onOverlays.map((o) => (
                <li key={o.id}>
                  <span className="font-medium text-ds-text">{o.name}:</span> {o.caveat}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex items-center gap-4 border-t border-ds-border pt-3 text-[13px]">
            <Link to={tableHref} className="inline-flex items-center gap-1.5 font-medium text-ds-accent-text hover:underline">
              <Icon name="table" size={16} /> {S.legend.viewTable}
            </Link>
            <Link to="/sources" className="inline-flex items-center gap-1.5 text-ds-muted hover:text-ds-text">
              <Icon name="database" size={16} /> {S.legend.sources}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
