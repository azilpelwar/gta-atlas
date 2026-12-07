import { Fragment, useState, type ReactNode } from 'react';
import type { AreaRecord } from '@/api/types';
import { fmtDistance, fmtNumber } from '@/lib/format';
import { fmt } from '@/lib/strings';
import { t } from '@/lib/i18n';
import { LEVEL_LABEL, safeUrl } from './NearbyBlock';

/** Rows shown before "Show all": keeps the open section short (D-177 progressive disclosure). */
export const FIRST_ROWS = 5;

const H4 = 'text-[12px] font-medium uppercase tracking-wider text-ds-muted';

/** The map's symbol for a school: a filled dot (publicly funded) or a hollow ring (private), as on the Schools layer. */
function SchoolMark({ kind }: { kind: 'public' | 'private' }) {
  return (
    <span
      aria-hidden="true"
      data-kind={kind}
      className={`mt-[5px] inline-block h-2.5 w-2.5 shrink-0 rounded-full ${kind === 'private' ? 'border-2 border-ds-text bg-ds-card' : 'border border-ds-card bg-ds-text'}`}
    />
  );
}

/** Parts joined with " · ", leaving out empty ones (a school with no board or level shows no stray dot). */
function joinParts(parts: ReactNode[]): ReactNode {
  return parts.filter((x) => x !== null && x !== undefined && x !== '').map((x, i) => <Fragment key={i}>{i > 0 && ' · '}{x}</Fragment>);
}

function ShowAll({ shown, total, onClick, label }: { shown: boolean; total: number; onClick: () => void; label: string }) {
  if (total <= FIRST_ROWS) return null;
  return (
    <button type="button" aria-expanded={shown} onClick={onClick} className="mt-1 text-[13px] font-medium text-ds-accent-text hover:underline">
      {shown ? t('Show fewer', 'Afficher moins') : fmt(t('Show all {n} {what}', 'Afficher les {n} {what}'), { n: total, what: label })}
    </button>
  );
}

/** Named schools inside the area or within 1 km of its centre (GET /areas/:id nearby_schools, D-182). */
export function AreaSchoolList({ schools }: { schools: AreaRecord['nearby_schools'] }) {
  const [all, setAll] = useState(false);
  const rows = all ? schools : schools.slice(0, FIRST_ROWS);
  return (
    <div>
      <h4 className={H4}>{t('Schools in and near this area', 'Écoles dans ce secteur et à proximité')}</h4>
      {schools.length === 0 ? (
        <p className="py-2 text-[14px] text-ds-muted">{t('No schools within 1 km of the centre.', 'Aucune école à moins de 1 km du centre.')}</p>
      ) : (
        <ul className="divide-y divide-ds-border">
          {rows.map((s, i) => {
            const url = s.kind === 'private' ? safeUrl(s.website) : null;
            return (
              <li key={`${s.name}-${i}`} className="flex gap-2.5 py-2">
                <SchoolMark kind={s.kind} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-3">
                    <span title={s.name} className="min-w-0 truncate text-[14px] text-ds-text">{s.name}</span>
                    <span className="shrink-0 text-[13px] tabular-nums text-ds-muted">{fmtDistance(s.distance_m)}</span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-ds-muted">
                    {joinParts([
                      s.level ? (LEVEL_LABEL[s.level] ?? s.level) : null,
                      s.kind === 'public' ? s.board : t('Private', 'Privée'),
                      s.kind === 'public' ? (
                        <>EQAO {s.eqao !== null ? <span className="tabular-nums text-ds-text">{fmtNumber(s.eqao, 0)}%</span> : t('not available', 'non disponible')}</>
                      ) : url ? (
                        <a href={url} target="_blank" rel="noreferrer noopener" className="text-ds-accent-text underline underline-offset-2">{t('Website for fees', 'Site web pour les frais')}</a>
                      ) : (
                        t('No website listed', 'Aucun site web indiqué')
                      ),
                    ])}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <ShowAll shown={all} total={schools.length} onClick={() => setAll((v) => !v)} label={t('schools', 'écoles')} />
      <p className="mt-1 text-[12px] text-ds-muted">
        {t('Filled dot: publicly funded school. Ring: private school. Distances are from the area centre.',
          'Point plein : école financée par les fonds publics. Anneau : école privée. Distances depuis le centre du secteur.')}
      </p>
    </div>
  );
}

/** Named licensed child care centres within 1 km of the centre: the ones the count above includes (D-182). */
export function AreaChildCareList({ centres, total }: { centres: AreaRecord['nearby_child_care']; total: number | null }) {
  const [all, setAll] = useState(false);
  const rows = all ? centres : centres.slice(0, FIRST_ROWS);
  return (
    <div>
      <h4 className={H4}>{t('Child care centres within 1 km', 'Services de garde à moins de 1 km')}</h4>
      {centres.length === 0 ? (
        <p className="py-2 text-[14px] text-ds-muted">{t('No licensed centres within 1 km of the centre.', 'Aucun service de garde agréé à moins de 1 km du centre.')}</p>
      ) : (
        <ul className="divide-y divide-ds-border">
          {rows.map((c, i) => (
            <li key={`${c.name}-${i}`} className="py-2">
              <div className="flex items-baseline justify-between gap-3">
                <span title={c.name} className="min-w-0 truncate text-[14px] text-ds-text">{c.name}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-ds-muted">{fmtDistance(c.distance_m)}</span>
              </div>
              {(c.spaces !== null || c.address) && (
                <p className="mt-0.5 text-[12px] text-ds-muted">
                  {c.spaces !== null && <span className="tabular-nums">{fmt(t('{n} licensed spaces', '{n} places agréées'), { n: fmtNumber(c.spaces) })}</span>}
                  {c.spaces !== null && c.address && ' · '}
                  {c.address}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <ShowAll shown={all} total={centres.length} onClick={() => setAll((v) => !v)} label={t('centres', 'services')} />
      {total !== null && total > centres.length && (
        <p className="mt-1 text-[12px] text-ds-muted">{fmt(t('The {shown} closest of {total}.', 'Les {shown} plus proches sur {total}.'), { shown: centres.length, total: fmtNumber(total) })}</p>
      )}
    </div>
  );
}
