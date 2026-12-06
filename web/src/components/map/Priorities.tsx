import type { ChipMeta, Meta } from '@/api/types';
import { Button, Icon } from '@/components/ui';
import { layerIcon } from '@/lib/layer-icons';
import { S } from '@/lib/strings';
import { CITY_LABEL } from '@/lib/format';
import { t } from '@/lib/i18n';

/** Chips that cannot be scored in a city (fewer than 10 units there), with the reason (SPEC.md §6 Too few units). */
export function notScoredNotes(meta: Meta, chip: ChipMeta): string[] {
  const layers = new Map(meta.layers.map((l) => [l.id, l]));
  const notes: string[] = [];
  for (const city of meta.cities?.map((c) => c.id) ?? (['toronto', 'mississauga'] as const)) {
    const usable = chip.inputs.some((i) => layers.get(i.layer)?.scored[city]);
    if (!usable) {
      const units = chip.inputs.flatMap((i) => layers.get(i.layer)?.units[city] ?? []);
      const reason = units.includes('peel_div') ? 'data only by police division' : units.length === 0 ? 'no data for this city' : 'too few areas to rank';
      notes.push(`${chip.name} not scored in ${CITY_LABEL[city]}: ${reason}`);
    }
  }
  return notes;
}

/** FR-03: shown on first visit; never blocks the map; Esc / Skip / map tap close it. */
export function WelcomeCard({ meta, picked, onToggle, onShow, onSkip }: { meta: Meta; picked: Set<string>; onToggle: (id: string) => void; onShow: () => void; onSkip: () => void }) {
  return (
    <section aria-labelledby="welcome-title" className="map-float w-[380px] max-w-[calc(100vw-24px)] p-5 animate-fade-in">
      <p className="text-[11px] font-medium uppercase tracking-wider text-ds-muted">{S.app.cities}</p>
      <h2 id="welcome-title" className="mt-1 text-xl font-medium tracking-tight text-ds-text">{S.welcome.title}</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ds-muted">{S.welcome.body}</p>
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Priorities">
        {meta.chips.map((c) => {
          const on = picked.has(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(c.id)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors duration-200 ${
                on ? 'border-ds-accent-border bg-ds-accent-soft text-ds-accent-text' : 'border-ds-border bg-ds-card text-ds-text hover:border-ds-border-strong'
              }`}
            >
              <Icon name={on ? 'check' : layerIcon(c.icon)} size={16} />
              {c.name}
            </button>
          );
        })}
      </div>
      <div className="mt-5 flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={onSkip}>{S.welcome.skip}</Button>
        <Button onClick={onShow} disabled={picked.size === 0}>{S.welcome.show}</Button>
      </div>
      <p className="mt-3 text-[12px] leading-snug text-ds-muted">{S.welcome.note}</p>
    </section>
  );
}

/** FR-04: chosen chips with a 0–3 weight slider each; Clear returns to the default layer. */
export function PrioritiesPanel({ meta, priorities, onWeight, onAdd, onClear, onClose }: {
  meta: Meta;
  priorities: Record<string, number>;
  onWeight: (id: string, w: number) => void;
  onAdd: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const chosen = meta.chips.filter((c) => c.id in priorities);
  const others = meta.chips.filter((c) => !(c.id in priorities));
  return (
    <section aria-labelledby="prio-title" className="map-float w-[320px] max-w-[calc(100vw-24px)] p-4 animate-fade-in">
      <div className="flex items-center justify-between">
        <h2 id="prio-title" className="text-[15px] font-medium tracking-tight text-ds-text">{S.priorities.title}</h2>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onClear}>{S.priorities.clear}</Button>
          <button type="button" onClick={onClose} aria-label="Close priorities" className="rounded-ds p-1.5 text-ds-muted hover:bg-ds-canvas hover:text-ds-text">
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      <ul className="mt-3 space-y-3">
        {chosen.map((c) => {
          const w = priorities[c.id] ?? 1;
          const notes = notScoredNotes(meta, c);
          return (
            <li key={c.id}>
              <div className="flex items-center justify-between text-[13px]">
                <label htmlFor={`w-${c.id}`} className="flex items-center gap-1.5 font-medium text-ds-text">
                  <Icon name={layerIcon(c.icon)} size={16} className="text-ds-muted" />
                  {c.name}
                </label>
                <span className="tabular-nums text-ds-muted">{w === 0 ? S.priorities.off : `${w}×`}</span>
              </div>
              <input
                id={`w-${c.id}`}
                type="range"
                min={0}
                max={3}
                step={1}
                value={w}
                aria-valuetext={w === 0 ? 'Off' : `Weight ${w}`}
                onChange={(e) => onWeight(c.id, Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--ds-accent)]"
              />
              {notes.map((n) => (
                <p key={n} className="mt-1 text-[12px] text-ds-muted">{n}</p>
              ))}
            </li>
          );
        })}
      </ul>
      {others.length > 0 && (
        <div className="mt-4 border-t border-ds-border pt-3">
          <p className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{t('Add', 'Ajouter')}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {others.map((c) => (
              <button key={c.id} type="button" onClick={() => onAdd(c.id)} className="flex items-center gap-1 rounded-full border border-ds-border px-2.5 py-1 text-[12px] font-medium text-ds-muted hover:border-ds-border-strong hover:text-ds-text">
                <Icon name="add" size={14} /> {c.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
