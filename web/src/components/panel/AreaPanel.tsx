import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AreaIndexEntry, AreaRecord, Meta } from '@/api/types';
import { Alert, Button, Icon, IconWell, Skeleton, SkeletonRows, type IconName } from '@/components/ui';
import { useArea } from '@/hooks/api';
import { CITY_LABEL, MAIN_UNITS, UNIT_LABEL, fmtDistance, fmtNumber } from '@/lib/format';
import { computeMatch, pctFromRecord } from '@/lib/match';
import { SECTIONS, SECTION_OF } from '@/lib/sections';
import { fmt, S } from '@/lib/strings';
import { BreakdownBars } from './BreakdownBars';
import { CostCalculator } from './CostCalculator';
import { MetricRow } from './MetricRow';
import { NearbyBlock } from './NearbyBlock';
import { ReportForm } from './ReportForm';
import { t } from '@/lib/i18n';

function Section({ id, title, icon, children, defaultOpen = true }: { id: string; title: string; icon: IconName; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section aria-labelledby={`sec-${id}`} className="border-t border-ds-border px-5 py-4">
      <h3 id={`sec-${id}`}>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 text-left">
          <IconWell size="sm"><Icon name={icon} size={18} /></IconWell>
          <span className="flex-1 text-[15px] font-medium tracking-tight text-ds-text">{title}</span>
          <Icon name={open ? 'chevronUp' : 'chevronDown'} size={18} className="text-ds-muted" />
        </button>
      </h3>
      {open && <div className="mt-2">{children}</div>}
    </section>
  );
}

export function AreaPanel({ meta, id, indexEntry, priorities, pin, inCompare, onCompare, onShare, onClose, onSelect }: {
  meta: Meta;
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
              {unit ? UNIT_LABEL[unit] : ''} · {CITY_LABEL[city]}
            </p>
            <h2 id="panel-title" className="mt-1 text-[24px] font-medium leading-tight tracking-tight text-ds-text">{name || <Skeleton className="h-7 w-48" />}</h2>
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
        {rec && <PanelBody meta={meta} rec={rec} pin={pin} sourceName={sourceName} rounded={rounded} precisionOf={precisionOf} onReport={() => setReporting(true)} />}
      </div>
      {rec && <ReportForm area={rec} open={reporting} onClose={() => setReporting(false)} />}
    </aside>
  );
}

function PanelBody({ meta, rec, pin, sourceName, rounded, precisionOf, onReport }: {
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
  const usedSources = [...new Set([...Object.values(rec.metrics).map((m) => m.source), ...Object.values(rec.breakdowns).map((b) => b.source)])];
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
          <Section key={sec.id} id={sec.id} title={sec.title} icon={sec.icon} defaultOpen={sec.id !== 'people'}>
            {reason ? (
              <p className="py-2 text-[14px] text-ds-muted">{S.panel.notAvailable}. {reason}</p>
            ) : (
              <>
                {sec.note && <p className="pb-1 text-[13px] text-ds-muted">{sec.note}</p>}
                <div className="divide-y divide-ds-border">
                  {ms.map((m) => <MetricRow key={m} m={rec.metrics[m]!} city={city} precision={precisionOf.get(m)} sourceName={sourceName.get(rec.metrics[m]!.source)} rounded={rounded.has(rec.metrics[m]!.source)} />)}
                </div>
                {bs.length > 0 && <div className="mt-4 space-y-5">{bs.map((b) => <BreakdownBars key={b} b={rec.breakdowns[b]!} />)}</div>}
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
        <Section id="more" title={t('More', 'Plus')} icon="chart" defaultOpen={false}>
          <div className="divide-y divide-ds-border">
            {more.map((m) => <MetricRow key={m} m={rec.metrics[m]!} city={city} sourceName={sourceName.get(rec.metrics[m]!.source)} rounded={rounded.has(rec.metrics[m]!.source)} />)}
          </div>
        </Section>
      )}
      <Section id="costs" title={S.costs.title} icon="calculator">
        <CostCalculator rates={meta.rates} city={city} />
      </Section>
      <Section id="sources" title={S.panel.sourcesTitle} icon="database" defaultOpen={false}>
        <ul className="space-y-1.5 text-[13px]">
          {usedSources.map((s) => (
            <li key={s}><a href={`/sources#${s}`} className="text-ds-accent-text hover:underline">{sourceName.get(s) ?? s}</a></li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-ds-muted">{fmt(S.panel.updated, { date: rec.updated })} · version {rec.version}</p>
      </Section>
      <div className="border-t border-ds-border px-5 py-4">
        <button type="button" onClick={onReport} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ds-muted hover:text-ds-text">
          <Icon name="flag" size={16} /> {S.panel.report}
        </button>
      </div>
    </>
  );
}
