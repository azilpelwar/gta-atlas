import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Meta, TableRow } from '@/api/types';
import { Alert, Button, Card, CardHeader, DataTable, EmptyState, Input, PageShell, Select, SkeletonRows, type Column } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { useTable } from '@/hooks/api';
import { CITIES, CITY_LABEL, fmtBetterThan, fmtNumber, fmtValue, isCity } from '@/lib/format';
import { computeMatch } from '@/lib/match';
import { readPrefs } from '@/state/atlas';
import { S } from '@/lib/strings';
import { t } from '@/lib/i18n';

/** "View as table" (§8 Accessibility) and the no-WebGL fallback (E-28): every area sorted by the chosen measure. */
export function AreasList({ meta }: { meta: Meta }) {
  const [params, setParams] = useSearchParams();
  const table = useTable(meta.tiles.table);
  const [q, setQ] = useState('');
  const priorities = useMemo(() => readPrefs().priorities ?? {}, []);
  const hasMatch = Object.values(priorities).some((w) => w > 0);
  const dockLayers = meta.layers.filter((l) => l.kind === 'dock');
  const layerParam = params.get('layer');
  const layerId = layerParam === 'match' && hasMatch ? 'match' : dockLayers.some((l) => l.id === layerParam) ? layerParam! : 'l03';
  const cityParam = params.get('city');
  const city = isCity(cityParam) ? cityParam : 'all';
  const layer = dockLayers.find((l) => l.id === layerId);

  const rows = useMemo(() => {
    const all = (table.data ?? []).filter((r) => (city === 'all' || r.city === city) && r.name.toLowerCase().includes(q.trim().toLowerCase()));
    const score = (r: TableRow): number | null => {
      if (layerId === 'match') {
        const byLayer = new Map(meta.layers.map((l) => [l.id, l]));
        return computeMatch(meta, priorities, (id) => {
          const l = byLayer.get(id);
          const p = l ? r.p[l.metric] : undefined;
          if (!l || p === undefined) return null;
          return l.direction === 'lower_better' ? 100 - p : p;
        }).score;
      }
      return layer ? r.v[layer.metric] ?? null : null;
    };
    const withScore = all.map((r) => ({ r, s: score(r) }));
    const desc = layerId === 'match' || layer?.direction !== 'lower_better';
    return withScore.sort((a, b) => (a.s === null ? 1 : b.s === null ? -1 : desc ? b.s - a.s : a.s - b.s) || a.r.name.localeCompare(b.r.name));
  }, [table.data, city, q, layerId, layer, meta, priorities]);

  type Row = (typeof rows)[number];
  const cols: Column<Row>[] = [
    { key: 'rank', header: '#', cell: (x) => <span className="tabular-nums text-ds-muted">{x.s === null ? '—' : rows.indexOf(x) + 1}</span>, numeric: true },
    { key: 'name', header: t('Area', 'Secteur'), cell: (x) => <Link to={`/${x.r.city}/${x.r.slug}`} className="font-medium text-ds-accent-text hover:underline">{x.r.name}</Link> },
    { key: 'city', header: t('City', 'Ville'), cell: (x) => CITY_LABEL[x.r.city], hideOnMobile: true },
    { key: 'pop', header: t('Residents', 'Habitants'), cell: (x) => (x.r.population === null ? '—' : fmtNumber(x.r.population)), numeric: true, hideOnMobile: true },
    {
      key: 'value', header: layerId === 'match' ? t('Match / 100', 'Correspondance / 100') : layer?.name ?? '', numeric: true,
      cell: (x) => {
        const st = layer ? x.r.s[layer.metric] : undefined;
        if (x.s === null) return <span className="text-ds-muted">{st === 'suppressed' ? t('Hidden', 'Masqué') : t('No data', 'Aucune donnée')}</span>;
        return <span>{layerId === 'match' ? x.s : fmtValue(x.s, layer!.value_unit, layer!.precision)}{st === 'low_confidence' && <span className="ml-1 text-[12px] text-ds-muted">({t('low confidence', 'fiabilité faible')})</span>}</span>;
      },
    },
    {
      key: 'pct', header: t('Within city', 'Dans la ville'), numeric: true, hideOnMobile: true,
      cell: (x) => {
        const p = layer ? x.r.p[layer.metric] : undefined;
        return p === undefined ? <span className="text-ds-muted">—</span> : <span className="text-ds-muted">{fmtBetterThan(p)}</span>;
      },
    },
  ];

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    n.set(k, v);
    setParams(n, { replace: true });
  };

  return (
    <SiteShell>
      <PageShell
        title={S.pages.areas.title}
        description={params.get('nowebgl') ? S.map.noWebgl : S.pages.areas.description}
        actions={<Link to={`/?v=1&layer=${layerId}`} className="inline-flex items-center rounded-ds border border-ds-border px-3.5 py-2 text-sm font-medium text-ds-text hover:bg-ds-canvas">{t('Back to map', 'Retour à la carte')}</Link>}
      >
        <Card>
          <div className="grid gap-4 md:grid-cols-3">
            <Input label={t('Filter by name', 'Filtrer par nom')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('e.g. Riverdale', 'p. ex. Riverdale')} maxLength={80} />
            <Select label={t('Measure', 'Mesure')} value={layerId} onChange={(e) => set('layer', e.target.value)} options={[...(hasMatch ? [{ value: 'match', label: S.legend.matchTitle }] : []), ...dockLayers.map((l) => ({ value: l.id, label: l.name }))]} />
            <Select label={t('City', 'Ville')} value={city} onChange={(e) => set('city', e.target.value)} options={[{ value: 'all', label: t('All cities', 'Toutes les villes') }, ...CITIES.map((c) => ({ value: c, label: CITY_LABEL[c] }))]} />
          </div>
          {layer && <p className="mt-3 text-[13px] text-ds-muted">{layer.legend_label}. {layer.year}. {S.legend.withinCity}.</p>}
        </Card>
        <Card flush>
          <CardHeader title={layerId === 'match' ? t('Areas by My match', 'Secteurs selon Ma correspondance') : `${t('Areas by', 'Secteurs selon')} ${layer?.name.toLowerCase()}`} description={`${rows.length} ${t('areas', 'secteurs')}`} />
          {table.isPending ? (
            <div className="p-6"><SkeletonRows rows={10} label={t('Loading areas', 'Chargement des secteurs')} /></div>
          ) : table.isError ? (
            <div className="p-6"><Alert tone="error">{table.error.message} <Button variant="secondary" size="sm" onClick={() => table.refetch()}>{S.panel.retry}</Button></Alert></div>
          ) : rows.length === 0 ? (
            <div className="p-6"><EmptyState title={t('No areas match', 'Aucun secteur ne correspond')} description={t('Clear the filter to see every area.', 'Effacez le filtre pour voir tous les secteurs.')} action={<Button variant="secondary" onClick={() => setQ('')}>{t('Clear filter', 'Effacer le filtre')}</Button>} /></div>
          ) : (
            <DataTable caption={t('Areas sorted by the selected measure', 'Secteurs triés selon la mesure choisie')} columns={cols} rows={rows} rowKey={(x) => x.r.id} />
          )}
        </Card>
      </PageShell>
    </SiteShell>
  );
}
