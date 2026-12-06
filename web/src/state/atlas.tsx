/**
 * Map state lives in the URL (FR-19). This hook parses it once per URL change and writes updates back with
 * `replace` (no history spam). Layer and priorities are also remembered in localStorage for returning visitors
 * (FR-02); the site works without it.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import type { Meta } from '@/api/types';
import { parseState, serializeState, type MapState } from '@/lib/url-state';

const STORE_KEY = 'gta-atlas:prefs';

interface Prefs {
  layer?: string;
  priorities?: Record<string, number>;
  welcomed?: boolean;
}

export function readPrefs(): Prefs {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Prefs;
  } catch {
    return {};
  }
}

export function writePrefs(p: Prefs): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...readPrefs(), ...p }));
  } catch {
    /* private mode: fine */
  }
}

interface Ctx {
  state: MapState;
  dropped: string[];
  update: (patch: Partial<MapState> | ((s: MapState) => Partial<MapState>)) => void;
}

const AtlasCtx = createContext<Ctx | null>(null);

export function AtlasStateProvider({ meta, children }: { meta: Meta; children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const known = useMemo(
    () => ({ layers: new Set(meta.layers.filter((l) => l.kind === 'dock').map((l) => l.id)), overlays: new Set(meta.overlays.map((o) => o.id)), chips: new Set(meta.chips.map((c) => c.id)) }),
    [meta],
  );
  const { state, dropped } = useMemo(() => {
    const parsed = parseState(params, known);
    if (!params.has('v')) {
      // First visit or a plain link: restore the returning visitor's layer and priorities.
      const prefs = readPrefs();
      if (!parsed.state.layer && prefs.layer && (prefs.layer === 'match' || known.layers.has(prefs.layer))) parsed.state.layer = prefs.layer;
      if (Object.keys(parsed.state.priorities).length === 0 && prefs.priorities) {
        for (const [k, w] of Object.entries(prefs.priorities)) if (known.chips.has(k) && w >= 0 && w <= 3) parsed.state.priorities[k] = w;
      }
    }
    if (parsed.state.layer === 'match' && Object.keys(parsed.state.priorities).length === 0) parsed.state.layer = null;
    return parsed;
  }, [params, known]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const update = useCallback<Ctx['update']>(
    (patch) => {
      const next = { ...stateRef.current, ...(typeof patch === 'function' ? patch(stateRef.current) : patch) };
      stateRef.current = next;
      setParams(serializeState(next), { replace: true });
    },
    [setParams],
  );

  useEffect(() => {
    writePrefs({ layer: state.layer ?? undefined, priorities: state.priorities });
  }, [state.layer, state.priorities]);

  const value = useMemo(() => ({ state, dropped, update }), [state, dropped, update]);
  return <AtlasCtx.Provider value={value}>{children}</AtlasCtx.Provider>;
}

export function useAtlas(): Ctx {
  const c = useContext(AtlasCtx);
  if (!c) throw new Error('useAtlas outside AtlasStateProvider');
  return c;
}

/** Same as useAtlas, but null outside the provider (components that also render standalone). */
export function useAtlasOptional(): Ctx | null {
  return useContext(AtlasCtx);
}

/** Active layer id: the URL's, else Schools (D-03 / FR-02). */
export function activeLayerId(state: MapState): string {
  return state.layer ?? 'l03';
}
