import type { Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { layerIcon } from '@/lib/layer-icons';
import { fmt, S } from '@/lib/strings';

/** FR-07: overlay toggle chips above the dock. */
export function OverlayChips({ meta, on, onToggle, vertical = false }: { meta: Meta; on: string[]; onToggle: (id: string) => void; vertical?: boolean }) {
  return (
    <div role="group" aria-label={S.map.overlays} className={vertical ? 'flex flex-col items-stretch gap-1.5' : 'scrollbar-none flex gap-2 overflow-x-auto px-1'}>
      {meta.overlays.filter((o) => o.enabled).map((o) => {
        const active = on.includes(o.id);
        // An overlay with no features in this build says so instead of toggling an empty layer (D-173).
        const empty = o.rows === 0;
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={active}
            aria-disabled={empty && !active ? true : undefined}
            aria-describedby={empty ? `overlay-empty-${o.id}` : undefined}
            onClick={() => (empty && !active ? undefined : onToggle(o.id))}
            title={empty ? fmt(S.map.overlayUnavailableHint, { name: o.name }) : o.caveat}
            className={`${vertical ? 'rounded-ds border border-ds-border bg-ds-card' : 'map-float !rounded-full'} flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-left text-[13px] font-medium transition-colors duration-200 ${
              active ? '!border-ds-accent-border !bg-ds-accent-soft text-ds-accent-text' : empty ? 'cursor-not-allowed text-ds-muted' : 'text-ds-text hover:!border-ds-border-strong'
            }`}
          >
            <Icon name={active ? 'check' : layerIcon(o.icon)} size={16} />
            {o.name}
            {empty && (
              <span id={`overlay-empty-${o.id}`} className="font-normal text-ds-muted">
                · {S.map.overlayUnavailable}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
