import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Meta, SearchResult } from '@/api/types';
import { Button, Dialog, Icon } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { CompareTray } from '@/components/map/CompareTray';
import { LayerDock } from '@/components/map/LayerDock';
import { Legend } from '@/components/map/Legend';
import { MapView, type HoverInfo } from '@/components/map/MapView';
import { OverlayMenu } from '@/components/map/OverlayMenu';
import { PrioritiesPanel, WelcomeCard } from '@/components/map/Priorities';
import { TopBar } from '@/components/map/TopBar';
import { Tooltip } from '@/components/map/Tooltip';
import { AreaPanel } from '@/components/panel/AreaPanel';
import { useArea } from '@/hooks/api';
import { useReducedMotion, useTheme } from '@/hooks/useTheme';
import { activeLayerId, readPrefs, useAtlas, writePrefs } from '@/state/atlas';
import { S } from '@/lib/strings';
import { CITY_LABEL, MAIN_UNITS } from '@/lib/format';
import { levelAtZoom } from '@/lib/map-style';
import { t } from '@/lib/i18n';

const LEVEL_LABEL = {
  district: { now: t('Showing districts', 'Districts affichés'), next: t('zoom in for neighbourhoods', 'zoomez pour les quartiers') },
  area: { now: t('Showing neighbourhoods', 'Quartiers affichés'), next: t('zoom in for census tracts', 'zoomez pour les secteurs de recensement') },
  tract: { now: t('Showing census tracts', 'Secteurs de recensement affichés'), next: '' },
} as const;

const CompareView = lazy(() => import('@/components/CompareView').then((m) => ({ default: m.CompareView })));

function useIsDesktop() {
  const [d, setD] = useState(() => window.matchMedia?.('(min-width: 768px)').matches ?? true);
  useEffect(() => {
    const mq = window.matchMedia?.('(min-width: 768px)');
    const on = () => setD(mq.matches);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);
  return d;
}

export function MapPage({ meta }: { meta: Meta }) {
  const { state, dropped, update } = useAtlas();
  const params = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const desktop = useIsDesktop();
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [zoom, setZoom] = useState(state.zoom ?? 9.5);
  const [focus, setFocus] = useState<{
    bbox?: [number, number, number, number];
    center?: [number, number];
    zoom?: number;
    key: string;
  } | null>(null);
  const [welcome, setWelcome] = useState(
    () =>
      !readPrefs().welcomed &&
      Object.keys(state.priorities).length === 0 &&
      !state.area &&
      state.compare.length === 0 &&
      !state.pin &&
      !params.slug,
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [prioOpen, setPrioOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [replaceFor, setReplaceFor] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState<'peek' | 'full'>('full');
  const [legendOpen, setLegendOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia?.('(min-width: 768px)').matches,
  );
  const fitOnLoad = useRef<string | null>(null);

  const layersById = useMemo(() => new Map(meta.layers.map((l) => [l.id, l])), [meta]);
  const hasPriorities = Object.values(state.priorities).some((w) => w > 0);
  const layerId = activeLayerId(state);
  const active = layerId === 'match' && hasPriorities ? 'match' : (layersById.get(layerId) ?? layersById.get('l03')!);
  const indexEntry = state.area ? meta.areas_index.find((a) => a.id === state.area) : undefined;

  // Area pages: /<city>/:slug (toronto, mississauga, brampton, durham) open the panel on that area (FR-18).
  const pageArea = params.slug
    ? meta.areas_index.find(
        (a) => a.slug === params.slug && a.city === params.city && MAIN_UNITS.includes(a.unit),
      )
    : undefined;
  useEffect(() => {
    if (pageArea && state.area !== pageArea.id) {
      fitOnLoad.current = pageArea.id;
      update({ area: pageArea.id });
    }
  }, [pageArea?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pageArea)
      document.title = `${pageArea.name}, ${CITY_LABEL[pageArea.city]} | GTA Atlas`;
    else document.title = 'GTA Atlas: compare GTA neighbourhoods';
  }, [pageArea]);
  // A shared link with a selected area fits the map to it once loaded.
  useEffect(() => {
    if (state.area && !state.center) fitOnLoad.current = state.area;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const selected = useArea(state.area);
  useEffect(() => {
    if (selected.data && fitOnLoad.current === selected.data.id) {
      fitOnLoad.current = null;
      setFocus({ bbox: selected.data.bbox, key: `fit-${selected.data.id}-${Date.now()}` });
    }
  }, [selected.data]);

  useEffect(() => {
    if (dropped.length) toast(S.toast.dropped);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || compareOpen) return;
      if (welcome) closeWelcome();
      else if (state.area) update({ area: null, pin: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const closeWelcome = () => {
    setWelcome(false);
    writePrefs({ welcomed: true });
  };

  const selectArea = useCallback(
    (id: string | null) => {
      setHover(null);
      if (!id) {
        if (welcome) closeWelcome();
        return;
      }
      if (!desktop) {
        // FR-09: first tap peeks, second tap on the same area opens the full sheet.
        setMobilePanel(state.area === id && mobilePanel === 'peek' ? 'full' : 'peek');
      }
      if (welcome) closeWelcome();
      update({ area: id, pin: state.area === id ? state.pin : null });
      if (params.slug) navigate({ pathname: '/', search: window.location.search }, { replace: true });
    },
    [desktop, state.area, state.pin, mobilePanel, welcome, update, params.slug, navigate],  
  );

  const onPick = (r: SearchResult) => {
    setMobilePanel('full');
    if (r.type === 'area' && r.area_id) {
      fitOnLoad.current = r.area_id;
      update({ area: r.area_id, pin: null });
      setFocus({ center: [r.lng, r.lat], zoom: 12, key: `s-${r.area_id}-${Date.now()}` });
    } else {
      update({ area: r.area_id, pin: { lat: r.lat, lng: r.lng } });
      setFocus({ center: [r.lng, r.lat], zoom: r.approximate ? 14 : 15, key: `p-${r.lat}-${r.lng}-${Date.now()}` });
    }
    if (welcome) closeWelcome();
  };

  const share = async () => {
    const url = window.location.href;
    if (!desktop && navigator.share) {
      try {
        await navigator.share({ title: 'GTA Atlas', url });
        return;
      } catch {
        /* cancelled */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(S.share.copied);
    } catch {
      toast(url);
    }
  };

  const addCompare = (id: string) => {
    if (state.compare.includes(id)) return update({ compare: state.compare.filter((x) => x !== id) });
    // Census tracts compare only with census tracts (D-130): a different kind starts a new comparison.
    const level = (x: string) => (x.startsWith('ct_') ? 'ct' : 'area');
    if (state.compare.length > 0 && level(state.compare[0]!) !== level(id)) {
      toast(S.compare.newKind);
      return update({ compare: [id] });
    }
    if (state.compare.length >= 3) return setReplaceFor(id);
    update({ compare: [...state.compare, id] });
  };

  const showMe = () => {
    const pr: Record<string, number> = {};
    for (const c of picked) pr[c] = 1;
    update({ priorities: pr, layer: 'match' });
    closeWelcome();
    setPrioOpen(true);
  };

  const panelOpen = !!state.area;
  const level = levelAtZoom(meta, active, zoom);
  // Layers drawn only by CMHC zone or police division have no district / neighbourhood / tract steps.
  const showsMainAreas = active === 'match' || Object.values(active.units).some((us) => us.some((u) => MAIN_UNITS.includes(u)));
  const tableHref = `/areas?layer=${active === 'match' ? 'match' : active.id}`;

  return (
    <div
      className="atlas-map fixed inset-0 overflow-hidden bg-ds-canvas"
      data-panel={panelOpen && desktop ? 'open' : undefined}
    >
      <h1 className="sr-only">GTA Atlas map of Toronto, Mississauga, Brampton and Durham Region</h1>
      <MapView
        meta={meta}
        theme={theme}
        active={active}
        priorities={state.priorities}
        overlays={state.overlays}
        selectedId={state.area}
        compareIds={state.compare}
        pin={state.pin}
        initialView={state.center && state.zoom !== null ? { center: state.center, zoom: state.zoom } : null}
        focus={focus}
        reducedMotion={reducedMotion}
        onHover={desktop ? setHover : () => {}}
        onSelect={selectArea}
        onMove={(c, z) => {
          setZoom(z);
          update({ center: c, zoom: z });
        }}
        onError={() => navigate('/areas?nowebgl=1', { replace: true })}
      />

      <TopBar
        onPick={onPick}
        onPriorities={() => (hasPriorities ? setPrioOpen((o) => !o) : setWelcome(true))}
        onShare={share}
        prioritiesOpen={prioOpen || welcome}
      />

      {/* Left column: welcome card or priorities panel. */}
      <div className="pointer-events-none absolute left-3 top-[88px] z-30 flex flex-col gap-3">
        {welcome && (
          <div className="pointer-events-auto">
            <WelcomeCard
              meta={meta}
              picked={picked}
              onToggle={(id) =>
                setPicked((s) => {
                  const n = new Set(s);
                  if (n.has(id)) n.delete(id);
                  else n.add(id);
                  return n;
                })
              }
              onShow={showMe}
              onSkip={closeWelcome}
            />
          </div>
        )}
        {!welcome && prioOpen && hasPriorities && (
          <div className="pointer-events-auto">
            <PrioritiesPanel
              meta={meta}
              priorities={state.priorities}
              onWeight={(id, w) => update({ priorities: { ...state.priorities, [id]: w }, layer: 'match' })}
              onAdd={(id) => update({ priorities: { ...state.priorities, [id]: 1 }, layer: 'match' })}
              onClear={() => {
                update({ priorities: {}, layer: 'l03' });
                setPrioOpen(false);
              }}
              onClose={() => setPrioOpen(false)}
            />
          </div>
        )}
      </div>

      {zoom < 8.3 ? (
        <div className="pointer-events-none absolute left-1/2 top-24 z-20 -translate-x-1/2">
          <p className="map-float !rounded-full px-4 py-2 text-[13px] font-medium text-ds-text">{S.map.zoomIn}</p>
        </div>
      ) : (
        !welcome &&
        showsMainAreas && (
          // Which areas the colours are drawn for at this zoom (D-176), and what zooming in shows next.
          <div className={`pointer-events-none absolute left-1/2 top-[92px] z-20 -translate-x-1/2 ${panelOpen && desktop ? 'lg:-ml-[210px]' : ''}`}>
            <p role="status" className="map-float !rounded-full whitespace-nowrap px-3.5 py-1.5 text-[12px] text-ds-muted">
              <span className="font-medium text-ds-text">{LEVEL_LABEL[level].now}</span>
              {LEVEL_LABEL[level].next && <> · {LEVEL_LABEL[level].next}</>}
            </p>
          </div>
        )
      )}

      {hover && desktop && !hover.id.startsWith('peel') && (
        <Tooltip meta={meta} hover={hover} active={active} priorities={state.priorities} />
      )}

      {/* Bottom: compact legend (left), compare tray (right), then topic tabs + overlays menu and the topic's layers. */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2 p-3 ${panelOpen && desktop ? 'lg:pr-[436px]' : ''}`}
      >
        <div className="flex items-end justify-between gap-3">
          <div className="pointer-events-auto">
            {welcome ? null : legendOpen || desktop ? (
              <div className="relative">
                <Legend
                  meta={meta}
                  active={active}
                  theme={theme}
                  zoom={zoom}
                  overlays={state.overlays}
                  tableHref={tableHref}
                />
                {!desktop && (
                  <button
                    type="button"
                    aria-label="Hide legend"
                    onClick={() => setLegendOpen(false)}
                    className="absolute right-2 top-2 rounded-ds p-1 text-ds-muted"
                  >
                    <Icon name="close" size={16} />
                  </button>
                )}
              </div>
            ) : (
              <Button variant="secondary" size="sm" className="!bg-ds-card" onClick={() => setLegendOpen(true)}>
                <Icon name="layers" size={16} /> Legend
              </Button>
            )}
          </div>
          {state.compare.length > 0 && (
            <div className="pointer-events-auto shrink-0">
              <CompareTray
                meta={meta}
                ids={state.compare}
                onRemove={(id) => update({ compare: state.compare.filter((x) => x !== id) })}
                onOpen={() => setCompareOpen(true)}
              />
            </div>
          )}
        </div>
        <div className="pointer-events-auto">
          <LayerDock
            meta={meta}
            active={active === 'match' ? 'match' : active.id}
            hasPriorities={hasPriorities}
            theme={theme}
            onPick={(id) => update({ layer: id })}
            trailing={
              <OverlayMenu
                meta={meta}
                on={state.overlays}
                onToggle={(id) =>
                  update({
                    overlays: state.overlays.includes(id)
                      ? state.overlays.filter((x) => x !== id)
                      : [...state.overlays, id],
                  })
                }
              />
            }
          />
        </div>
      </div>

      {/* Area panel: right side on desktop (400 px), bottom sheet on mobile. */}
      {panelOpen &&
        state.area &&
        (desktop ? (
          <div className="absolute bottom-3 right-3 top-[88px] z-30 w-[400px] max-w-[calc(100vw-24px)] overflow-hidden rounded-ds-md border border-ds-border animate-fade-in md:w-[360px] lg:w-[420px]">
            <AreaPanel
              meta={meta}
              id={state.area}
              indexEntry={indexEntry}
              priorities={state.priorities}
              active={active}
              overlays={state.overlays}
              pin={state.pin}
              inCompare={state.compare.includes(state.area)}
              onCompare={() => addCompare(state.area!)}
              onShare={share}
              onClose={() => update({ area: null, pin: null })}
              onSelect={(id) => {
                fitOnLoad.current = id;
                update({ area: id });
              }}
            />
          </div>
        ) : (
          <div
            className={`absolute inset-x-0 bottom-0 z-40 overflow-hidden rounded-t-ds-lg border-t border-ds-border transition-[height] duration-300 ${mobilePanel === 'peek' ? 'h-[30vh]' : 'h-[90vh]'}`}
          >
            <button
              type="button"
              aria-label={mobilePanel === 'peek' ? 'Show full details' : 'Show less'}
              onClick={() => setMobilePanel((m) => (m === 'peek' ? 'full' : 'peek'))}
              className="absolute left-1/2 top-1.5 z-10 h-1.5 w-12 -translate-x-1/2 rounded-full bg-ds-border-strong"
            />
            <AreaPanel
              meta={meta}
              id={state.area}
              indexEntry={indexEntry}
              priorities={state.priorities}
              active={active}
              overlays={state.overlays}
              pin={state.pin}
              inCompare={state.compare.includes(state.area)}
              onCompare={() => addCompare(state.area!)}
              onShare={share}
              onClose={() => update({ area: null, pin: null })}
              onSelect={(id) => update({ area: id })}
            />
          </div>
        ))}

      {compareOpen && (
        <Suspense fallback={null}>
          <CompareView
            meta={meta}
            ids={state.compare}
            onRemove={(id) => update({ compare: state.compare.filter((x) => x !== id) })}
            onClose={() => setCompareOpen(false)}
            onOpen={(id) => {
              setCompareOpen(false);
              fitOnLoad.current = id;
              update({ area: id });
            }}
          />
        </Suspense>
      )}

      <Dialog open={replaceFor !== null} onClose={() => setReplaceFor(null)} title={S.compare.tray}>
        <p className="text-[15px] text-ds-text">{S.compare.replace}</p>
        <div className="mt-4 flex flex-col gap-2">
          {state.compare.map((id) => (
            <Button
              key={id}
              variant="secondary"
              onClick={() => {
                update({ compare: state.compare.map((x) => (x === id ? replaceFor! : x)) });
                setReplaceFor(null);
              }}
            >
              Replace {meta.areas_index.find((a) => a.id === id)?.name ?? id}
            </Button>
          ))}
        </div>
      </Dialog>
    </div>
  );
}
