import { useEffect, useRef, useState } from 'react';
import type { Meta } from '@/api/types';
import { Icon } from '@/components/ui';
import { S } from '@/lib/strings';
import { t } from '@/lib/i18n';
import { OverlayChips } from './OverlayChips';

/**
 * FR-07, simplified (D-177): one "Overlays" button (with how many are on) instead of a permanent row of chips.
 * It opens a small menu with the same toggles; Esc or a click outside closes it.
 */
export function OverlayMenu({ meta, on, onToggle }: { meta: Meta; on: string[]; onToggle: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const count = on.length;
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="overlay-menu"
        onClick={() => setOpen((o) => !o)}
        className={`map-float !rounded-full flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
          count > 0 ? '!border-ds-accent-border text-ds-accent-text' : 'text-ds-text hover:!border-ds-border-strong'
        }`}
      >
        <Icon name="layers" size={16} />
        {S.map.overlays}
        {count > 0 && <span className="tabular-nums">({count})</span>}
        <Icon name={open ? 'chevronDown' : 'chevronUp'} size={14} className="text-ds-muted" />
      </button>
      {open && (
        <div id="overlay-menu" className="map-float absolute bottom-full right-0 z-40 mb-2 w-[280px] p-3 animate-fade-in">
          <p className="mb-2 text-[12px] text-ds-muted">{t('Drawn on top of the map colours.', 'Affichés par-dessus les couleurs de la carte.')}</p>
          <OverlayChips meta={meta} on={on} onToggle={onToggle} vertical />
        </div>
      )}
    </div>
  );
}
