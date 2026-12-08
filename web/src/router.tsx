import { lazy, Suspense } from 'react';
import { createBrowserRouter, Outlet, useParams } from 'react-router';
import type { Meta } from '@/api/types';
import { Alert, Button, Skeleton } from '@/components/ui';
import { useMeta } from '@/hooks/api';
import { AtlasStateProvider } from '@/state/atlas';
import { AreasList } from '@/pages/AreasList';
import { Methodology } from '@/pages/Methodology';
import { NotFound } from '@/pages/NotFound';
import { Sources } from '@/pages/Sources';
import { StaticPage } from '@/pages/StaticPage';
import { S } from '@/lib/strings';
import { isCity } from '@/lib/format';

// The map page (and MapLibre, ~280 KB gzipped on its own) loads as a separate chunk, so content pages stay light
// and the map library downloads in parallel with /meta (docs/DECISIONS.md D-123).
const loadMap = () => import('@/pages/MapPage').then((m) => ({ default: m.MapPage }));
const MapPage = lazy(loadMap);
// Start the download right away on map routes instead of waiting for /meta.
if (typeof window !== 'undefined' && /^\/($|toronto\/|mississauga\/|brampton\/|durham\/)/.test(window.location.pathname)) void loadMap();

function MapSkeleton() {
  return (
    <div className="fixed inset-0 flex flex-col bg-ds-canvas" role="status" aria-label="Loading the map">
      <div className="m-3 h-16 rounded-ds-md border border-ds-border bg-ds-card" />
      <div className="flex-1" />
      <div className="m-3 flex gap-2">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-[72px] w-[120px] rounded-ds-md" />)}</div>
    </div>
  );
}

function LazyMap({ meta }: { meta: Meta }) {
  return (
    <Suspense fallback={<MapSkeleton />}>
      <MapPage meta={meta} />
    </Suspense>
  );
}

/** Pages that need /meta wait for it here, with the four states (loading, error, success). */
function WithMeta({ children }: { children: (meta: Meta) => React.ReactNode }) {
  const meta = useMeta();
  if (meta.isPending) return <MapSkeleton />;
  if (meta.isError) {
    const noData = (meta.error as { code?: string }).code === 'NO_LIVE_DATA';
    return (
      <div className="flex min-h-screen items-center justify-center bg-ds-canvas p-6">
        <div className="w-full max-w-md space-y-4">
          <Alert tone="error">{noData ? 'The first data load is still running. Try again in a minute.' : `${S.map.error} ${meta.error.message}`}</Alert>
          <Button variant="secondary" onClick={() => meta.refetch()}>{S.map.retry}</Button>
        </div>
      </div>
    );
  }
  return <AtlasStateProvider meta={meta.data}>{children(meta.data)}</AtlasStateProvider>;
}

function CityArea() {
  const { city, slug } = useParams();
  if (!isCity(city)) return <NotFound />;
  return <WithMeta>{(meta) => (meta.areas_index.some((a) => a.city === city && a.slug === slug) ? <LazyMap meta={meta} /> : <NotFound />)}</WithMeta>;
}

function MetaPage({ render }: { render: (meta: Meta | undefined, error: Error | null, retry: () => void) => React.ReactNode }) {
  const m = useMeta();
  return <>{render(m.data, m.error, () => void m.refetch())}</>;
}

/** About shows the live data version's date, so it reads /meta; the page itself never waits for it. */
function AboutPage() {
  const m = useMeta();
  return <StaticPage page="about" meta={m.data} metaLoading={m.isPending} />;
}

export const router = createBrowserRouter([
  {
    element: <Outlet />,
    children: [
      { path: '/', element: <WithMeta>{(meta) => <LazyMap meta={meta} />}</WithMeta> },
      { path: '/areas', element: <WithMeta>{(meta) => <AreasList meta={meta} />}</WithMeta> },
      { path: '/sources', element: <MetaPage render={(m, e, r) => <Sources meta={m} error={e} retry={r} />} /> },
      { path: '/methodology', element: <MetaPage render={(m) => <Methodology meta={m} />} /> },
      { path: '/about', element: <AboutPage /> },
      { path: '/privacy', element: <StaticPage page="privacy" /> },
      { path: '/disclaimer', element: <StaticPage page="disclaimer" /> },
      { path: '/accessibility', element: <StaticPage page="accessibility" /> },
      { path: '/:city/:slug', element: <CityArea /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
