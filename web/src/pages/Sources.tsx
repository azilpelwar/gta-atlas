import { useEffect } from 'react';
import type { Meta, SourceMeta } from '@/api/types';
import { Alert, Card, CardHeader, DataTable, PageShell, SkeletonRows, StatusDot, Button, type Column } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { S } from '@/lib/strings';

export function Sources({ meta, error, retry }: { meta: Meta | undefined; error: Error | null; retry: () => void }) {
  useEffect(() => {
    if (meta && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [meta]);
  const cols: Column<SourceMeta>[] = [
    {
      key: 'name', header: 'Dataset', cell: (s) => (
        <div id={s.id} className="min-w-[220px] scroll-mt-24">
          <a href={s.url} target="_blank" rel="noreferrer" className="font-medium text-ds-accent-text hover:underline">{s.name}</a>
          <p className="text-[13px] text-ds-muted">{s.publisher}</p>
          {s.limits && <p className="mt-1 text-[12px] text-ds-muted">{s.limits}</p>}
        </div>
      ),
    },
    { key: 'licence', header: 'Licence', cell: (s) => <span className="text-[13px]">{s.licence}</span>, hideOnMobile: true },
    { key: 'period', header: 'Period', cell: (s) => <span className="tabular-nums">{s.period || '—'}</span>, hideOnMobile: true },
    { key: 'refreshed', header: 'Last refreshed', cell: (s) => <span className="whitespace-nowrap tabular-nums">{s.last_refreshed?.slice(0, 10) ?? '—'}</span>, numeric: true },
    { key: 'status', header: 'Status', cell: (s) => <span className="whitespace-nowrap"><StatusDot tone={s.status === 'ok' ? 'success' : s.status === 'stale' ? 'danger' : 'muted'} label={s.status === 'ok' ? 'CURRENT' : s.status === 'stale' ? 'STALE' : 'NOT LOADED'} /></span> },
  ];
  return (
    <SiteShell>
      <PageShell title={S.pages.sources.title} description={S.pages.sources.description}>
        <Card flush>
          <CardHeader title="Datasets" description="Every number on the map links back to one of these." />
          {error ? (
            <div className="p-6"><Alert tone="error">{error.message} <Button variant="secondary" size="sm" onClick={retry}>{S.panel.retry}</Button></Alert></div>
          ) : !meta ? (
            <div className="p-6"><SkeletonRows rows={8} label="Loading sources" /></div>
          ) : (
            <DataTable caption="Data sources" columns={cols} rows={meta.sources} rowKey={(s) => s.id} />
          )}
        </Card>
        {meta && (
          <Card>
            <h2 className="text-lg font-medium tracking-tight text-ds-text">Attribution</h2>
            <ul className="mt-3 space-y-1.5 text-[14px] text-ds-muted">
              {[...new Set(meta.sources.map((s) => s.attribution).filter(Boolean))].map((a) => <li key={a}>{a}</li>)}
              <li>Basemap © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles.</li>
            </ul>
          </Card>
        )}
      </PageShell>
    </SiteShell>
  );
}
