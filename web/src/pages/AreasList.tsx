import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { Meta, TableRow } from '@/api/types';
import { Alert, Button, Card, CardHeader, DataTable, EmptyState, Input, PageShell, Select, SkeletonRows, type Column } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { useTable } from '@/hooks/api';
import { CITY_LABEL, fmtBetterThan, fmtValue } from '@/lib/format';
import { computeMatch } from '@/lib/match';
import { readPrefs } from '@/state/atlas';
import { S } from '@/lib/strings';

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
  const city = params.get('city') === 'toronto' || params.get('city') === 'mississauga' ? params.get('city')! : 'all';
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
    { key: 'name', header: 'Area', cell: (x) => <Link to={`/${x.r.city}/${x.r.slug}`} className="font-medium text-ds-accent-text hover:underline">{x.r.name}</Link> },
    { key: 'city', header: 'City', cell: (x) => CITY_LABEL[x.r.city], hideOnMobile: true },
    { key: 'pop', header: 'Residents', cell: (x) => (x.r.population === null ? '—' : x.r.population.toLocaleString('en-CA')), numeric: true, hideOnMobile: true },
    {
      key: 'value', header: layerId === 'match' ? 'Match / 100' : layer?.name ?? '', numeric: true,
      cell: (x) => {
        const st = layer ? x.r.s[layer.metric] : undefined;
        if (x.s === null) return <span className="text-ds-muted">{st === 'suppressed' ? 'Hidden' : 'No data'}</span>;
        return <span>{layerId === 'match' ? x.s : fmtValue(x.s, layer!.value_unit, layer!.precision)}{st === 'low_confidence' && <span className="ml-1 text-[12px] text-ds-muted">(low confidence)</span>}</span>;
      },
    },
    {
      key: 'pct', header: 'Within city', numeric: true, hideOnMobile: true,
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
        actions={<Link to={`/?v=1&layer=${layerId}`} className="inline-flex items-center rounded-ds border border-ds-border px-3.5 py-2 text-sm font-medium text-ds-text hover:bg-ds-canvas">Back to map</Link>}
      >
        <Card>
          <div className="grid gap-4 md:grid-cols-3">
            <Input label="Filter by name" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Riverdale" maxLength={80} />
            <Select label="Measure" value={layerId} onChange={(e) => set('layer', e.target.value)} options={[...(hasMatch ? [{ value: 'match', label: 'My match' }] : []), ...dockLayers.map((l) => ({ value: l.id, label: l.name }))]} />
            <Select label="City" value={city} onChange={(e) => set('city', e.target.value)} options={[{ value: 'all', label: 'Both cities' }, { value: 'toronto', label: 'Toronto' }, { value: 'mississauga', label: 'Mississauga' }]} />
          </div>
          {layer && <p className="mt-3 text-[13px] text-ds-muted">{layer.legend_label}. {layer.year}. {S.legend.withinCity}.</p>}
        </Card>
        <Card flush>
          <CardHeader title={layerId === 'match' ? 'Areas by My match' : `Areas by ${layer?.name.toLowerCase()}`} description={`${rows.length} areas`} />
          {table.isPending ? (
            <div className="p-6"><SkeletonRows rows={10} label="Loading areas" /></div>
          ) : table.isError ? (
            <div className="p-6"><Alert tone="error">{table.error.message} <Button variant="secondary" size="sm" onClick={() => table.refetch()}>{S.panel.retry}</Button></Alert></div>
          ) : rows.length === 0 ? (
            <div className="p-6"><EmptyState title="No areas match" description="Clear the filter to see every area." action={<Button variant="secondary" onClick={() => setQ('')}>Clear filter</Button>} /></div>
          ) : (
            <DataTable caption="Areas sorted by the selected measure" columns={cols} rows={rows} rowKey={(x) => x.r.id} />
          )}
        </Card>
      </PageShell>
    </SiteShell>
  );
}
