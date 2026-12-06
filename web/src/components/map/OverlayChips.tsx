import type { Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { layerIcon } from '@/lib/layer-icons';
import { S } from '@/lib/strings';

/** FR-07: overlay toggle chips above the dock. */
export function OverlayChips({ meta, on, onToggle }: { meta: Meta; on: string[]; onToggle: (id: string) => void }) {
  return (
    <div role="group" aria-label={S.map.overlays} className="scrollbar-none flex gap-2 overflow-x-auto px-1">
      {meta.overlays.filter((o) => o.enabled).map((o) => {
        const active = on.includes(o.id);
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={active}
            onClick={() => onToggle(o.id)}
            title={o.caveat}
            className={`map-float !rounded-full flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
              active ? '!border-ds-accent-border !bg-ds-accent-soft text-ds-accent-text' : 'text-ds-text hover:!border-ds-border-strong'
            }`}
          >
            <Icon name={active ? 'check' : layerIcon(o.icon)} size={16} />
            {o.name}
          </button>
        );
      })}
    </div>
  );
}
