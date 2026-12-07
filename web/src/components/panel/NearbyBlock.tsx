import type { NearbyResponse, Place, PrivateSchool, School } from '@/api/types';
import { Alert, Icon, SkeletonRows, Button } from '@/components/ui';
import { useNearby } from '@/hooks/api';
import { fmtDistance, fmtNumber } from '@/lib/format';
import { S } from '@/lib/strings';
import { t } from '@/lib/i18n';
import { useAtlasOptional } from '@/state/atlas';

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

export const LEVEL_LABEL: Record<string, string> = {
  elementary: t('Elementary', 'Élémentaire'),
  secondary: t('Secondary', 'Secondaire'),
  'elementary and secondary': t('Elementary and secondary', 'Élémentaire et secondaire'),
};

/** Only a plain http(s) URL becomes a link (the API already normalises it; this guards the browser too). */
export const safeUrl = (u: string | null): string | null => (u && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);

function PrivateSchoolRow({ s }: { s: PrivateSchool }) {
  const url = safeUrl(s.website);
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[14px] text-ds-text">{s.name}</span>
        <span className="shrink-0 text-[13px] tabular-nums text-ds-muted">{fmtDistance(s.distance_m)}</span>
      </div>
      <p className="mt-0.5 text-[12px] text-ds-muted">
        {LEVEL_LABEL[s.level] ?? s.level}
        {' · '}
        {url ? (
          <a href={url} target="_blank" rel="noreferrer noopener" className="text-ds-accent-text hover:underline">{t('Website for fees', 'Site web pour les frais')}</a>
        ) : (
          t('No website listed', 'Aucun site web indiqué')
        )}
      </p>
    </li>
  );
}

const PLACES: [keyof NearbyResponse, string][] = [
  ['rapid_transit', t('Rapid transit', 'Transport rapide')],
  ['grocery', t('Grocery', 'Épicerie')],
  ['park', t('Park', 'Parc')],
  ['library', t('Library', 'Bibliothèque')],
  ['community_centre', t('Community centre', 'Centre communautaire')],
  ['child_care', t('Child care', 'Service de garde')],
  ['hospital', t('Hospital', 'Hôpital')],
  ['highway_onramp', t('Highway on-ramp', 'Bretelle d\'autoroute')],
];

/** FR-11: shown when the panel opens from a search pin. */
export function NearbyBlock({ pin }: { pin: { lat: number; lng: number } }) {
  const q = useNearby(pin);
  const atlas = useAtlasOptional();
  if (q.isPending) return <SkeletonRows rows={5} label={t('Loading nearby places', 'Chargement des lieux à proximité')} />;
  if (q.isError) return <Alert tone="error">{t("Couldn't load nearby places.", 'Impossible de charger les lieux à proximité.')} <Button variant="secondary" size="sm" onClick={() => q.refetch()}>{S.panel.retry}</Button></Alert>;
  const d = q.data;
  return (
    <div className="space-y-4">
      {!d.covered && <Alert tone="info">{S.nearby.outside}</Alert>}
      {d.near_border && (
        // E-01: an address on a boundary line belongs to one area; name the other one and link to it.
        <p className="text-[13px] text-ds-muted">
          {t('Near the border with', 'Près de la limite avec')}{' '}
          {atlas ? (
            <button type="button" className="text-ds-accent-text hover:underline" onClick={() => atlas.update({ area: d.near_border!.id })}>{d.near_border.name}</button>
          ) : (
            d.near_border.name
          )}{' '}
          ({fmtDistance(d.near_border.distance_m)}).
        </p>
      )}
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{S.nearby.elementary}</h4>
        <ul className="divide-y divide-ds-border">{d.schools.elementary.map((s) => <SchoolRow key={s.id} s={s} />)}</ul>
      </div>
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{S.nearby.secondary}</h4>
        <ul className="divide-y divide-ds-border">{d.schools.secondary.map((s) => <SchoolRow key={s.id} s={s} />)}</ul>
      </div>
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{t('Private schools within 3 km', 'Écoles privées à moins de 3 km')}</h4>
        {d.private_schools?.length ? (
          <ul className="divide-y divide-ds-border">{d.private_schools.map((s) => <PrivateSchoolRow key={s.id} s={s} />)}</ul>
        ) : (
          <p className="py-2 text-[14px] text-ds-muted">{t('None nearby', 'Aucune à proximité')}</p>
        )}
        <p className="mt-1 text-[12px] text-ds-muted">
          {t('Private schools charge tuition and have no EQAO results. Ontario does not publish fees: check each school\'s website.',
            'Les écoles privées demandent des frais de scolarité et n\'ont pas de résultats OQRE. L\'Ontario ne publie pas les frais : consultez le site de chaque école.')}
        </p>
      </div>
      <div>
        <h4 className="text-[12px] font-medium uppercase tracking-wider text-ds-muted">{t('Closest places', 'Lieux les plus proches')}</h4>
        <ul className="divide-y divide-ds-border">
          {PLACES.map(([k, label]) => {
            const p = d[k] as Place | null;
            return (
              <li key={k} className="flex items-baseline justify-between gap-3 py-2 text-[14px]">
                <span className="text-ds-muted">{label}</span>
                <span className="min-w-0 truncate text-right text-ds-text">
                  {p ? <>{p.name} <span className="tabular-nums text-ds-muted">· {fmtDistance(p.distance_m)}</span></> : <span className="text-ds-muted">{t('None nearby', 'Aucun à proximité')}</span>}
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
            {d.noise.label ?? t('Not in an airport noise zone.', 'Hors des zones de bruit aéroportuaire.')}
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
        {d.dev_apps_1km != null && (
          <p className="flex items-start gap-2">
            <Icon name="crane" size={16} className="mt-0.5 text-ds-muted" />
            <span className="text-ds-text">
              {t('Active development applications within 1 km:', 'Demandes d\'aménagement actives à moins de 1 km :')} <span className="tabular-nums">{fmtNumber(d.dev_apps_1km)}</span>.{' '}
              <a href="https://www.toronto.ca/city-government/planning-development/application-information-centre/" target="_blank" rel="noreferrer" className="text-ds-accent-text hover:underline">{t('City of Toronto applications', 'Demandes de la Ville de Toronto')}</a>
            </span>
          </p>
        )}
      </div>
      <p className="text-[12px] text-ds-muted">{S.nearby.straightLine}</p>
    </div>
  );
}
