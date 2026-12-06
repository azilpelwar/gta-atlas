import type { AreaRecord, Meta } from '@/api/types';
import { Alert, Button, EmptyState, Icon, SkeletonRows } from '@/components/ui';
import { useCompare } from '@/hooks/api';
import { CITY_LABEL, UNIT_LABEL, fmtBetterThan, fmtShort } from '@/lib/format';
import { SECTIONS } from '@/lib/sections';
import { fmt, S } from '@/lib/strings';
import { t } from '@/lib/i18n';

/**
 * FR-13: side-by-side table, one row per metric with unit and year in the row label, the better value marked with
 * text and weight (never colour alone). Mixed cities: raw values only plus a banner (E-17).
 */
export function CompareView({ meta, ids, onRemove, onClose, onOpen }: { meta: Meta; ids: string[]; onRemove: (id: string) => void; onClose: () => void; onOpen: (id: string) => void }) {
  const q = useCompare(ids);
  const directions = new Map(Object.values(meta.layers).map((l) => [l.metric, l.direction]));
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="compare-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 md:items-center md:p-6" onClick={onClose}>
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-ds-lg border border-ds-border bg-ds-card animate-scale-in md:rounded-ds-lg" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-ds-border px-6 py-4">
          <h2 id="compare-title" className="text-lg font-medium tracking-tight text-ds-text">{S.compare.title}</h2>
          <Button variant="secondary" size="sm" onClick={onClose} autoFocus>{S.compare.close}</Button>
        </div>
        <div className="overflow-auto">
          {ids.length === 0 ? (
            <div className="p-6"><EmptyState title={S.compare.empty} description={t('Open an area and press + Compare.', 'Ouvrez un secteur et appuyez sur + Comparer.')} /></div>
          ) : q.isPending ? (
            <div className="p-6"><SkeletonRows rows={8} label={t('Loading comparison', 'Chargement de la comparaison')} /></div>
          ) : q.isError ? (
            <div className="p-6"><Alert tone="error">{q.error.message} <Button variant="secondary" size="sm" onClick={() => q.refetch()}>{S.panel.retry}</Button></Alert></div>
          ) : (
            <CompareTable areas={q.data.areas} mixed={q.data.mixed_cities} directions={directions} onRemove={onRemove} onOpen={onOpen} />
          )}
        </div>
      </div>
    </div>
  );
}

function CompareTable({ areas, mixed, directions, onRemove, onOpen }: { areas: AreaRecord[]; mixed: boolean; directions: Map<string, string>; onRemove: (id: string) => void; onOpen: (id: string) => void }) {
  const metricIds = SECTIONS.flatMap((s) => s.metrics).filter((m) => areas.some((a) => a.metrics[m]));
  const first = (m: string) => areas.map((a) => a.metrics[m]).find(Boolean)!;
  return (
    <>
      {mixed && <div className="px-6 pt-4"><Alert tone="info">{S.compare.mixed}</Alert></div>}
      <table className="w-full min-w-[640px] border-collapse text-[14px]">
        <caption className="sr-only">Comparison of {areas.map((a) => a.name).join(', ')}</caption>
        <thead>
          <tr className="border-b border-ds-border bg-ds-canvas">
            <th scope="col" className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-ds-muted">{t('Measure', 'Mesure')}</th>
            {areas.map((a) => (
              <th key={a.id} scope="col" className="px-4 py-3 text-right align-bottom">
                <button type="button" onClick={() => onOpen(a.id)} className="block w-full text-right text-[15px] font-medium normal-case tracking-tight text-ds-text hover:underline">{a.name}</button>
                <span className="block text-[12px] font-normal normal-case text-ds-muted">{UNIT_LABEL[a.unit]} · {CITY_LABEL[a.city]}</span>
                <button type="button" onClick={() => onRemove(a.id)} aria-label={fmt(S.compare.remove, { name: a.name })} className="mt-1 inline-flex items-center gap-1 text-[12px] font-normal normal-case text-ds-muted hover:text-ds-text">
                  <Icon name="close" size={14} /> Remove
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metricIds.map((m) => {
            const dir = directions.get(m) ?? 'neutral';
            const vals = areas.map((a) => (a.metrics[m]?.status === 'ok' || a.metrics[m]?.status === 'stale' ? a.metrics[m]!.value : null));
            const present = vals.filter((v): v is number => v !== null);
            const best = dir === 'neutral' || present.length < 2 ? null : dir === 'higher_better' ? Math.max(...present) : Math.min(...present);
            const unique = best !== null && present.filter((v) => v === best).length === 1;
            const f = first(m);
            return (
              <tr key={m} className="border-b border-ds-border hover:bg-ds-canvas">
                <th scope="row" className="px-6 py-3 text-left font-normal">
                  <span className="text-ds-text">{f.label}</span>
                  <span className="block text-[12px] text-ds-muted">{f.unit}{f.year ? `, ${f.year}` : ''}</span>
                </th>
                {areas.map((a, i) => {
                  const mm = a.metrics[m];
                  const isBest = unique && vals[i] === best;
                  return (
                    <td key={a.id} className={`px-4 py-3 text-right tabular-nums ${isBest ? 'font-medium text-ds-text' : 'text-ds-text'}`}>
                      {mm ? (vals[i] === null ? <span className="text-ds-muted">{mm.status === 'suppressed' ? t('Hidden', 'Masqué') : '—'}</span> : fmtShort(vals[i]!, mm.unit)) : <span className="text-ds-muted">—</span>}
                      {isBest && <span className="ml-1.5 rounded-ds-sm border border-ds-accent-border bg-ds-accent-soft px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wider text-ds-accent-text">{S.compare.better}</span>}
                      {!mixed && mm?.pct_city !== null && mm?.pct_city !== undefined && vals[i] !== null && <span className="block text-[12px] font-normal text-ds-muted">{fmtBetterThan(mm.pct_city)}</span>}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
