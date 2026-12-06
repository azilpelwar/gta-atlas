import type { Meta } from '@/api/types';
import { Button, Icon } from '@/components/ui';
import { fmt, S } from '@/lib/strings';

export function CompareTray({ meta, ids, onRemove, onOpen }: { meta: Meta; ids: string[]; onRemove: (id: string) => void; onOpen: () => void }) {
  if (ids.length === 0) return null;
  const name = (id: string) => meta.areas_index.find((a) => a.id === id)?.name ?? id.replace(/^ct_/, 'Tract ');
  return (
    <div className="map-float flex items-center gap-2 p-2 pl-3 animate-fade-in">
      <Icon name="compare" size={18} className="text-ds-muted" />
      <ul className="flex flex-wrap gap-1.5">
        {ids.map((id) => (
          <li key={id} className="flex items-center gap-1 rounded-full border border-ds-border bg-ds-canvas py-1 pl-2.5 pr-1 text-[13px] text-ds-text">
            {name(id)}
            <button type="button" aria-label={fmt(S.compare.remove, { name: name(id) })} onClick={() => onRemove(id)} className="rounded-full p-0.5 text-ds-muted hover:text-ds-text">
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <Button size="sm" onClick={onOpen}>{fmt(S.compare.open, { n: ids.length })}</Button>
    </div>
  );
}
