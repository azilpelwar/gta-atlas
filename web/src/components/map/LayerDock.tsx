import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { LayerMeta, Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { rampFor, type ThemeName } from '@/design/tokens';
import { layerIcon } from '@/lib/layer-icons';
import { S } from '@/lib/strings';

/** FR-05: bottom row of layer cards with a mini 5-colour legend. Arrow keys move between cards. */
export function LayerDock({ meta, active, hasPriorities, theme, onPick }: { meta: Meta; active: string; hasPriorities: boolean; theme: ThemeName; onPick: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  const items: { id: string; name: string; icon: string; ramp: string; layer?: LayerMeta }[] = [];
  for (const id of meta.dock_order) {
    if (id === 'match') {
      if (hasPriorities) items.push({ id: 'match', name: S.legend.matchTitle, icon: 'match', ramp: 'match' });
      continue;
    }
    const l = layers.get(id);
    if (l && l.kind === 'dock') items.push({ id: l.id, name: l.name, icon: l.icon, ramp: l.ramp, layer: l });
  }

  // Keep the active card in view (e.g. when "My match" is inserted at the start).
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

  return (
    <div
      ref={ref}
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
            className={`map-float flex h-[72px] w-[132px] shrink-0 snap-start flex-col p-2.5 text-left transition-colors duration-200 ${
              on ? '!border-ds-accent !bg-ds-accent-soft' : 'hover:!border-ds-border-strong'
            }`}
          >
            {/* Long names (French especially) wrap to two lines; the ramp stays pinned to the card's bottom edge. */}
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
  );
}
