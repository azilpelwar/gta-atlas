import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { LayerMeta, Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { rampFor, type ThemeName } from '@/design/tokens';
import { layerIcon } from '@/lib/layer-icons';
import { SECTIONS, SECTION_OF } from '@/lib/sections';
import { S } from '@/lib/strings';
import { t } from '@/lib/i18n';

interface Item {
  id: string;
  name: string;
  icon: string;
  ramp: string;
  group: string;
  layer?: LayerMeta;
}

/** The dock's groups are the area panel's sections, so a layer sits under the same heading in both places. */
export function dockGroups(meta: Meta, hasPriorities: boolean): { id: string; title: string; icon: string; items: Item[] }[] {
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  const items: Item[] = [];
  for (const id of meta.dock_order) {
    if (id === 'match') {
      if (hasPriorities) items.push({ id: 'match', name: S.legend.matchTitle, icon: 'match', ramp: 'match', group: 'match' });
      continue;
    }
    const l = layers.get(id);
    if (l && l.kind === 'dock') items.push({ id: l.id, name: l.name, icon: l.icon, ramp: l.ramp, layer: l, group: SECTION_OF.get(l.metric) ?? 'more' });
  }
  const groups = [
    ...(hasPriorities ? [{ id: 'match', title: S.legend.matchTitle, icon: 'match' }] : []),
    ...SECTIONS.map((s) => ({ id: s.id, title: s.title, icon: s.icon as string })),
    { id: 'more', title: t('More', 'Plus'), icon: 'chart' },
  ];
  return groups.map((g) => ({ ...g, items: items.filter((i) => i.group === g.id) })).filter((g) => g.items.length > 0);
}

/**
 * FR-05, simplified (D-177): a row of topic tabs (the panel's sections), and under it only the layers of the chosen
 * topic. Picking a topic switches to its first layer, so the map always shows something. Arrow keys move between the
 * layer cards of the topic, and between the tabs.
 */
export function LayerDock({ meta, active, hasPriorities, theme, onPick, trailing }: { meta: Meta; active: string; hasPriorities: boolean; theme: ThemeName; onPick: (id: string) => void; trailing?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const groups = dockGroups(meta, hasPriorities);
  const current = groups.find((g) => g.items.some((i) => i.id === active)) ?? groups[0];
  const items = current?.items ?? [];

  // Keep the active card in view.
  useEffect(() => {
    const box = ref.current;
    const el = box?.querySelector<HTMLElement>(`[data-layer="${active}"]`);
    if (!box || !el) return;
    if (el.offsetLeft < box.scrollLeft || el.offsetLeft + el.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollTo({ left: Math.max(0, el.offsetLeft - 4) });
  }, [active, hasPriorities]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = items.findIndex((i) => i.id === active);
    const next = items[(idx + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    if (next) {
      onPick(next.id);
      ref.current?.querySelector<HTMLButtonElement>(`[data-layer="${next.id}"]`)?.focus();
    }
  };
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = groups.findIndex((g) => g.id === current?.id);
    const next = groups[(idx + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length];
    if (next?.items[0]) {
      onPick(next.items[0].id);
      tabsRef.current?.querySelector<HTMLButtonElement>(`[data-group="${next.id}"]`)?.focus();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <div
          ref={tabsRef}
          role="tablist"
          aria-label={t('Map topics', 'Thèmes de la carte')}
          onKeyDown={onTabKey}
          className="scrollbar-none flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-1"
        >
          {groups.map((g) => {
            const on = g.id === current?.id;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls="dock-layers"
                tabIndex={on ? 0 : -1}
                data-group={g.id}
                onClick={() => {
                  if (!on && g.items[0]) onPick(g.items[0].id);
                }}
                className={`map-float !rounded-full flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
                  on ? '!border-ds-accent-border !bg-ds-accent-soft text-ds-accent-text' : 'text-ds-text hover:!border-ds-border-strong'
                }`}
              >
                <Icon name={layerIcon(g.icon)} size={16} />
                {g.title}
              </button>
            );
          })}
        </div>
        {trailing}
      </div>
      {items.length > 0 && (
        <div
          ref={ref}
          id="dock-layers"
          role="radiogroup"
          aria-label={S.map.layers}
          onKeyDown={onKey}
          className="scrollbar-none flex snap-x gap-2 overflow-x-auto px-1 pb-1 [overflow-anchor:none]"
        >
          {items.map((it) => {
            const on = it.id === active;
            const ramp = rampFor(it.ramp, theme);
            return (
              <button
                key={it.id}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                data-layer={it.id}
                onClick={() => onPick(it.id)}
                title={it.layer?.caveat ? `${it.name}. ${it.layer.caveat}` : it.name}
                className={`map-float flex h-[60px] w-[150px] shrink-0 snap-start flex-col p-2.5 text-left transition-colors duration-200 ${
                  on ? '!border-ds-accent !bg-ds-accent-soft' : 'hover:!border-ds-border-strong'
                }`}
              >
                <span className="flex min-h-0 items-start gap-1.5">
                  <Icon name={layerIcon(it.icon)} size={16} className={`mt-px shrink-0 ${on ? 'text-ds-accent-text' : 'text-ds-muted'}`} />
                  <span className={`line-clamp-2 min-w-0 break-words text-[13px] font-medium leading-4 [hyphens:auto] ${on ? 'text-ds-accent-text' : 'text-ds-text'}`}>{it.name}</span>
                </span>
                <span className="mt-auto flex h-1.5 shrink-0 overflow-hidden rounded-full" aria-hidden="true">
                  {ramp.map((c) => (
                    <span key={c} className="flex-1" style={{ background: c }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
