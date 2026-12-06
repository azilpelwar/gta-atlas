import type { NearbyResponse, Place, School } from '@/api/types';
import { Alert, Icon, SkeletonRows, Button } from '@/components/ui';
import { useNearby } from '@/hooks/api';
import { fmtDistance, fmtNumber } from '@/lib/format';
import { S } from '@/lib/strings';

function SchoolRow({ s }: { s: School }) {
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[14px] text-ds-text">{s.name}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-ds-muted">{fmtDistance(s.distance_m)}</span>
      </div>
      <p className="mt-0.5 text-[12px] text-ds-muted">
        {s.board}
        {' · EQAO '}
        {s.eqao.status === 'ok' && s.eqao.value !== null ? <span className="tabular-nums text-ds-text">{fmtNumber(s.eqao.value, 0)}%</span> : S.nearby.eqaoHidden}
        {s.eqao.year && <span className="tabular-nums"> ({s.eqao.year})</span>}
        {s.board_lookup_url && (
          <>
            {' · '}
            <a href={s.board_lookup_url} target="_blank" rel="noreferrer" className="text-ds-accent-text hover:underline">{S.nearby.boardNote}</a>
          </>
        )}
      </p>
    </li>
  );
}

const PLACES: [keyof NearbyResponse, string][] = [
  ['rapid_transit', 'Rapid transit'],
  ['grocery', 'Grocery'],
  ['park', 'Park'],
  ['library', 'Library'],
  ['community_centre', 'Community centre'],
  ['child_care', 'Child care'],
  ['hospital', 'Hospital'],
  ['highway_onramp', 'Highway on-ramp'],
];

/** FR-11: shown when the panel opens from a search pin. */
export function NearbyBlock({ pin }: { pin: { lat: number; lng: number } }) {
  const q = useNearby(pin);
  if (q.isPending) return <SkeletonRows rows={5} label="Loading nearby places" />;
  if (q.isError) return <Alert tone="error">Couldn't load nearby places. <Button variant="secondary" size="sm" onClick={() => q.refetch()}>{S.panel.retry}</Button></Alert>;
  const d = q.data;
  return (
    <div className="space-y-4">
      {!d.covered && <Alert tone="info">{S.nearby.outside}</Alert>}
      {d.near_border && <p className="text-[13px] text-ds-muted">Close to the border with {d.near_border.name} ({fmtDistance(d.near_border.distance_m)}).</p>}
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{S.nearby.elementary}</h4>
        <ul className="divide-y divide-ds-border">{d.schools.elementary.map((s) => <SchoolRow key={s.id} s={s} />)}</ul>
      </div>
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{S.nearby.secondary}</h4>
        <ul className="divide-y divide-ds-border">{d.schools.secondary.map((s) => <SchoolRow key={s.id} s={s} />)}</ul>
      </div>
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">Closest places</h4>
        <ul className="divide-y divide-ds-border">
          {PLACES.map(([k, label]) => {
            const p = d[k] as Place | null;
            return (
              <li key={k} className="flex items-baseline justify-between gap-3 py-2 text-[14px]">
                <span className="text-ds-muted">{label}</span>
                <span className="min-w-0 truncate text-right text-ds-text">
                  {p ? <>{p.name} <span className="tabular-nums text-ds-muted">· {fmtDistance(p.distance_m)}</span></> : <span className="text-ds-muted">None nearby</span>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="space-y-1.5 text-[13px]">
        <p className="flex items-start gap-2"><Icon name="water" size={16} className="mt-0.5 text-ds-muted" /> <span className="text-ds-text">{d.flood.label}</span></p>
        <p className="flex items-start gap-2">
          <Icon name="volume" size={16} className="mt-0.5 text-ds-muted" />
          <span className="text-ds-text">
            {d.noise.label ?? 'Not in an airport noise zone.'}
            {d.noise.highway_m !== null && ` Highway ${fmtDistance(d.noise.highway_m)}.`}
            {d.noise.rail_m !== null && ` Rail line ${fmtDistance(d.noise.rail_m)}.`}
          </span>
        </p>
        {d.internet && (
          <p className="flex items-start gap-2">
            <Icon name="wifi" size={16} className="mt-0.5 text-ds-muted" />
            <span className="text-ds-text">{d.internet.technology}{d.internet.max_down_mbps ? `, up to ${fmtNumber(d.internet.max_down_mbps)} Mbps` : ''}{d.internet.meets_50_10 ? ' (meets 50/10)' : ''}</span>
          </p>
        )}
      </div>
      <p className="text-[12px] text-ds-muted">{S.nearby.straightLine}</p>
    </div>
  );
}
