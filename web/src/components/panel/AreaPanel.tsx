import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AreaIndexEntry, AreaRecord, LayerMeta, Meta } from '@/api/types';
import { Alert, Button, Icon, IconWell, Skeleton, SkeletonRows, type IconName } from '@/components/ui';
import { useArea } from '@/hooks/api';
import { CITY_LABEL, MAIN_UNITS, UNIT_LABEL, fmtDistance, fmtNumber, fmtShort } from '@/lib/format';
import { computeMatch, pctFromRecord } from '@/lib/match';
import { SECTIONS, SECTION_OF } from '@/lib/sections';
import { fmt, S } from '@/lib/strings';
import { BreakdownBars } from './BreakdownBars';
import { CostCalculator } from './CostCalculator';
import { MetricRow } from './MetricRow';
import { NearbyBlock } from './NearbyBlock';
import { AreaChildCareList, AreaSchoolList } from './PlaceLists';
import { ReportForm } from './ReportForm';
import { META } from './text';
import { t } from '@/lib/i18n';

export interface SectionSource { id: string; name: string; years: string[] }

/** Which sources (and data years) a set of metrics and breakdowns came from, in first-seen order. */
export function sourcesOf(items: { source: string; year: string }[], sourceName: Map<string, string>): SectionSource[] {
  const out = new Map<string, SectionSource>();
  for (const it of items) {
    const e = out.get(it.source) ?? { id: it.source, name: sourceName.get(it.source) ?? it.source, years: [] };
    if (it.year && !e.years.includes(it.year)) e.years.push(it.year);
    out.set(it.source, e);
  }
  return [...out.values()];
}

/** One "Sources" affordance per section (D-156): an info button in the header opens the list of sources and years. */
function Section({ id, title, icon, children, defaultOpen = true, sources, summary }: { id: string; title: string; icon: IconName; children: ReactNode; defaultOpen?: boolean; sources?: SectionSource[]; summary?: string | null }) {
  const [open, setOpen] = useState(defaultOpen);
  // Follows the map: switching layers opens that layer's section and folds the others (D-177).
  useEffect(() => setOpen(defaultOpen), [defaultOpen]);
  const [showSources, setShowSources] = useState(false);
  const hasSources = !!sources && sources.length > 0;
  return (
    <section aria-labelledby={`sec-${id}`} className="border-t border-ds-border px-5 py-4">
      <div className="flex items-center gap-1">
        <h3 id={`sec-${id}`} className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 text-left">
            <IconWell size="sm"><Icon name={icon} size={18} /></IconWell>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium tracking-tight text-ds-text">{title}</span>
              {!open && summary && <span className={`block truncate ${META}`}>{summary}</span>}
            </span>
            <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} className="text-ds-muted" />
          </button>
        </h3>
        {hasSources && open && (
          <button
            type="button"
            aria-expanded={showSources}
            aria-controls={`src-${id}`}
            aria-label={fmt(t('Sources for {section}', 'Sources : {section}'), { section: title })}
            title={t('Sources and data years', 'Sources et années des données')}
            onClick={() => setShowSources((v) => !v)}
            className={`rounded-ds p-1.5 transition-colors hover:bg-ds-canvas hover:text-ds-text ${showSources ? 'text-ds-text' : 'text-ds-muted'}`}
          >
            <Icon name="info" size={18} />
          </button>
        )}
      </div>
      {open && hasSources && showSources && (
        <div id={`src-${id}`} className={`mt-3 rounded-ds border border-ds-border bg-ds-canvas px-3 py-2.5 ${META}`}>
          <p className="font-medium uppercase tracking-wider text-[11px]">{t('Sources', 'Sources')}</p>
          <ul className="mt-1 space-y-1">
            {sources!.map((s) => (
              <li key={s.id}>
                <a href={`/sources#${s.id}`} className="text-ds-accent-text hover:underline">{s.name}</a>
                {s.years.length > 0 && <span> · {s.years.join(', ')}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && <div className="mt-2">{children}</div>}
    </section>
  );
}

export function AreaPanel({ meta, id, indexEntry, priorities, pin, inCompare, onCompare, onShare, onClose, onSelect, active, overlays = [] }: {
  meta: Meta;
  /** Overlays switched on: the section that holds each overlay's figure opens too (D-177). */
  overlays?: string[];
  /** The map's active layer: its section opens, the others fold to one line (D-177). */
  active?: LayerMeta | 'match';
  id: string;
  indexEntry?: AreaIndexEntry;
  priorities: Record<string, number>;
  pin: { lat: number; lng: number } | null;
  inCompare: boolean;
  onCompare: () => void;
  onShare: () => void;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const q = useArea(id);
  const [reporting, setReporting] = useState(false);
  const rec = q.data;
  const name = rec?.name ?? indexEntry?.name ?? '';
  const city = rec?.city ?? indexEntry?.city ?? 'toronto';
  const unit = rec?.unit ?? indexEntry?.unit;
  const sourceName = new Map(meta.sources.map((s) => [s.id, s.name]));
  const rounded = new Set(meta.sources.filter((s) => s.rounded).map((s) => s.id));
  const precisionOf = new Map(meta.layers.map((l) => [l.metric, l.precision]));
  const hasMatch = Object.values(priorities).some((w) => w > 0);
  const match = rec && hasMatch ? computeMatch(meta, priorities, pctFromRecord(meta, rec)) : null;

  return (
    <aside aria-labelledby="panel-title" className="flex h-full flex-col overflow-hidden bg-ds-card">
      <header className="px-5 pb-4 pt-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">
              {unit === 'ct_area' ? t('Area', 'Secteur') : unit ? UNIT_LABEL[unit] : ''} · {CITY_LABEL[city]}
              {(rec?.district ?? indexEntry?.district) ? <> · {rec?.district ?? indexEntry?.district}</> : null}
            </p>
            <h2 id="panel-title" className="mt-1 text-[24px] font-medium leading-tight tracking-tight text-ds-text">{name || <Skeleton className="h-7 w-48" />}</h2>
            {rec?.tract && (
              <p className={`mt-0.5 ${META}`}>{t('Census tract', 'Secteur de recensement')} {rec.tract}</p>
            )}
            {rec && (
              <p className="mt-1 text-[13px] text-ds-muted">
                {rec.population !== null && <span className="tabular-nums">{fmtNumber(rec.population)} {t('residents', 'habitants')}</span>}
                {rec.parent && (
                  <>
                    {' · in '}
                    <button type="button" className="text-ds-accent-text hover:underline" onClick={() => onSelect(rec.parent!)}>
                      {meta.areas_index.find((a) => a.id === rec.parent)?.name ?? 'parent area'}
                    </button>
                  </>
                )}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={S.panel.close} className="rounded-ds p-2 text-ds-muted transition-colors hover:bg-ds-canvas hover:text-ds-text">
            <Icon name="close" size={20} />
          </button>
        </div>

        {match && (
          <div className="mt-4 flex items-center gap-4 rounded-ds-md border border-ds-border bg-ds-canvas px-4 py-3">
            {match.score === null ? (
              <p className="text-[14px] text-ds-muted">{S.legend.notEnough} for your priorities.</p>
            ) : (
              <>
                <p className="text-4xl font-medium tabular-nums tracking-tight text-ds-text">{match.score}</p>
                <div className="text-[13px] leading-snug">
                  <p className="font-medium text-ds-text">{t('Match / 100', 'Correspondance / 100')}</p>
                  <p className="text-ds-muted">{t('Ranked within', 'Classé à')} {CITY_LABEL[city]}</p>
                  {match.used < match.chosen && <p className="text-ds-muted">{fmt(S.panel.partialMatch, { used: match.used, chosen: match.chosen })}</p>}
                </div>
              </>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant={inCompare ? 'secondary' : 'primary'} size="sm" onClick={onCompare} disabled={!rec}>
            <Icon name={inCompare ? 'check' : 'add'} size={16} /> {inCompare ? S.panel.inCompare : S.panel.compare}
          </Button>
          <Button variant="secondary" size="sm" onClick={onShare}><Icon name="share" size={16} /> {S.panel.share}</Button>
          {rec && unit && MAIN_UNITS.includes(unit) && (
            <Link to={`/${city}/${rec.slug}`} className="inline-flex items-center gap-1.5 rounded-ds px-3 py-1.5 text-sm font-medium text-ds-muted hover:bg-ds-canvas hover:text-ds-text">
              <Icon name="link" size={16} /> {t('Page', 'Page')}
            </Link>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain pb-8">
        {q.isError && (
          <div className="px-5 pb-4">
            <Alert tone="error">
              {S.panel.couldNotLoad} <Button variant="secondary" size="sm" onClick={() => q.refetch()}>{S.panel.retry}</Button>
            </Alert>
          </div>
        )}
        {q.isPending && <div className="space-y-4 px-5"><SkeletonRows rows={6} label={t('Loading area', 'Chargement du secteur')} /></div>}
        {rec && <PanelBody meta={meta} rec={rec} pin={pin} sourceName={sourceName} rounded={rounded} precisionOf={precisionOf} onReport={() => setReporting(true)} openIds={openSections(meta, active, priorities, overlays)} childCareFirst={active !== undefined && active !== 'match' && active.metric.startsWith('childcare_')} />}
      </div>
      {rec && <ReportForm area={rec} open={reporting} onClose={() => setReporting(false)} />}
    </aside>
  );
}

/** Sections to open for the map's layer: its own, or for My match the sections of the chosen priorities. */
const OVERLAY_SECTION: Record<string, string> = { dev_apps: 'homes', schools: 'schools', transit: 'getting_around', flood: 'environment' };

/** Sections to open: the map layer's own (for My match, the sections of the chosen priorities) plus each on overlay's. */
export function openSections(meta: Meta, active: LayerMeta | 'match' | undefined, priorities: Record<string, number>, overlays: string[] = []): Set<string> | null {
  if (!active) return null;
  let ids: string[];
  if (active !== 'match') ids = [SECTION_OF.get(active.metric) ?? 'more'];
  else {
    const layers = new Map(meta.layers.map((l) => [l.id, l]));
    ids = meta.chips
      .filter((c) => (priorities[c.id] ?? 0) > 0)
      .flatMap((c) => c.inputs.map((i) => SECTION_OF.get(layers.get(i.layer)?.metric ?? '')))
      .filter((x): x is string => !!x);
    if (!ids.length) return null;
  }
  for (const o of overlays) if (OVERLAY_SECTION[o]) ids.push(OVERLAY_SECTION[o]);
  return new Set(ids);
}

/** One line for a folded section: its first metric with a value, e.g. "Major crimes 18.4 per 1,000 residents". */
function summaryOf(rec: AreaRecord, metrics: string[], precisionOf: Map<string, number>): string | null {
  for (const id of metrics) {
    const m = rec.metrics[id];
    if (m && m.value !== null) return `${m.label} ${fmtShort(m.value, m.unit, precisionOf.get(id))}`;
  }
  return null;
}

function PanelBody({ meta, rec, pin, sourceName, rounded, precisionOf, onReport, openIds, childCareFirst = false }: {
  openIds: Set<string> | null;
  /** The Child care layer is on: its named centres lead the Schools section (D-182). */
  childCareFirst?: boolean;
  meta: Meta;
  rec: AreaRecord;
  pin: { lat: number; lng: number } | null;
  sourceName: Map<string, string>;
  rounded: Set<string>;
  precisionOf: Map<string, number>;
  onReport: () => void;
}) {
  const city = rec.city;
  const more = Object.keys(rec.metrics).filter((m) => !SECTION_OF.has(m));
  return (
    <>
      {rec.low_confidence_reason && (
        <div className="px-5 pb-4"><Alert tone="info">{rec.low_confidence_reason}.</Alert></div>
      )}
      {rec.unit === 'ct' && <p className="px-5 pb-3 text-[13px] text-ds-muted">{S.panel.censusTract}</p>}
      {pin && (
        <Section id="nearby" title={S.nearby.title} icon="pin">
          <NearbyBlock pin={pin} />
        </Section>
      )}
      {SECTIONS.map((sec) => {
        const ms = sec.metrics.filter((m) => rec.metrics[m]);
        const bs = (sec.breakdowns ?? []).filter((b) => rec.breakdowns[b]);
        const reason = ms.length === 0 && bs.length === 0 ? (sec.id === 'safety' && city === 'durham' ? t('Durham Regional Police crime data is not loaded yet.', 'Les données de criminalité de la police régionale de Durham ne sont pas encore chargées.') : t('No published data for this area yet.', 'Aucune donnée publiée pour ce secteur pour le moment.')) : null;
        return (
          <Section key={sec.id} id={sec.id} title={sec.title} icon={sec.icon} defaultOpen={openIds ? openIds.has(sec.id) : sec.id !== 'people'} summary={summaryOf(rec, ms, precisionOf)} sources={sourcesOf([...ms.map((m) => rec.metrics[m]!), ...bs.map((b) => rec.breakdowns[b]!)].filter((x) => x.status !== 'not_available'), sourceName)}>
            {reason ? (
              <p className="py-2 text-[14px] text-ds-muted">{S.panel.notAvailable}. {reason}</p>
            ) : (
              <>
                {sec.note && <p className="pb-1 text-[13px] text-ds-muted">{sec.note}</p>}
                <div className="divide-y divide-ds-border">
                  {ms.map((m) => <MetricRow key={m} m={rec.metrics[m]!} city={city} precision={precisionOf.get(m)} rounded={rounded.has(rec.metrics[m]!.source)} />)}
                </div>
                {bs.length > 0 && <div className="mt-4 space-y-5">{bs.map((b) => <BreakdownBars key={b} b={rec.breakdowns[b]!} />)}</div>}
                {sec.id === 'schools' && rec.unit !== 'peel_div' && (() => {
                  const schools = <AreaSchoolList key="schools" schools={rec.nearby_schools ?? []} />;
                  const care = rec.metrics.childcare_count_1km?.status !== 'not_available'
                    ? <AreaChildCareList key="care" centres={rec.nearby_child_care ?? []} total={rec.metrics.childcare_count_1km?.value ?? null} />
                    : null;
                  return <div className="mt-4 space-y-5">{childCareFirst ? [care, schools] : [schools, care]}</div>;
                })()}
                {sec.id === 'homes' && rec.nearby_permits.length > 0 && (
                  <div className="mt-4">
                    <p className="text-[13px] font-medium text-ds-text">{fmt(S.panel.nearbyPermits, { period: (rec.metrics.major_permits_1km?.year ?? '').replace('-', '–') })}</p>
                    <p className="text-[12px] text-ds-muted">{S.panel.nearbyPermitsNote}</p>
                    <ul className="mt-1 divide-y divide-ds-border">
                      {rec.nearby_permits.map((p, i) => (
                        <li key={`${p.address}-${i}`} className="flex justify-between gap-3 py-2 text-[13px]">
                          <span className="min-w-0 truncate text-ds-text">{p.address}</span>
                          <span className="shrink-0 tabular-nums text-ds-muted">{p.units ? `${fmtNumber(p.units)} homes · ` : ''}{p.year ?? ''} · {fmtDistance(p.distance_m)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </Section>
        );
      })}
      {more.length > 0 && (
        <Section id="more" title={t('More', 'Plus')} icon="chart" defaultOpen={!!openIds?.has('more')} sources={sourcesOf(more.map((m) => rec.metrics[m]!).filter((x) => x.status !== 'not_available'), sourceName)}>
          <div className="divide-y divide-ds-border">
            {more.map((m) => <MetricRow key={m} m={rec.metrics[m]!} city={city} rounded={rounded.has(rec.metrics[m]!.source)} />)}
          </div>
        </Section>
      )}
      <Section id="costs" title={S.costs.title} icon="calculator" defaultOpen={!openIds || openIds.has('homes')}>
        <CostCalculator rates={meta.rates} city={city} />
      </Section>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ds-border px-5 py-4 text-[13px]">
        <button type="button" onClick={onReport} className="inline-flex items-center gap-1.5 font-medium text-ds-muted hover:text-ds-text">
          <Icon name="flag" size={16} /> {S.panel.report}
        </button>
        <span className={META}>
          {fmt(S.panel.updated, { date: rec.updated })} · <Link to="/sources" className="hover:text-ds-text hover:underline">{t('All sources', 'Toutes les sources')}</Link>
        </span>
      </div>
    </>
  );
}
