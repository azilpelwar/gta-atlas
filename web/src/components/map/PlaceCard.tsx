import { useEffect, type ReactNode } from 'react';
import type { Meta, PlaceDetail } from '@/api/types';
import { Icon, Skeleton } from '@/components/ui';
import { usePlace } from '@/hooks/api';
import { fmtNumber } from '@/lib/format';
import { t } from '@/lib/i18n';
import { pointKind } from '@/lib/point-labels';

/** Labels for the facts GET /places/:id returns (keys per type in docs/API.md). */
const FACT_LABEL: Record<string, [string, string]> = {
  level: ['Level', 'Niveau'],
  board: ['School board', 'Conseil scolaire'],
  board_type: ['Board type', 'Type de conseil'],
  eqao: ['EQAO average', 'Moyenne OQRE'],
  g3_reading: ['Grade 3 reading', 'Lecture, 3e année'],
  g3_writing: ['Grade 3 writing', 'Écriture, 3e année'],
  g3_math: ['Grade 3 math', 'Mathématiques, 3e année'],
  g6_reading: ['Grade 6 reading', 'Lecture, 6e année'],
  g6_writing: ['Grade 6 writing', 'Écriture, 6e année'],
  g6_math: ['Grade 6 math', 'Mathématiques, 6e année'],
  g9_math: ['Grade 9 math', 'Mathématiques, 9e année'],
  osslt: ['Grade 10 literacy test (OSSLT)', 'Test de compétences linguistiques (TPCL)'],
  program: ['Program', 'Programme'],
  offers_ossd: ['Offers OSSD credits', 'Offre des crédits du DESO'],
  spaces: ['Licensed spaces', 'Places agréées'],
  kind: ['Type', 'Type'],
  mode: ['Mode', 'Mode'],
  frequent: ['Frequent service', 'Service fréquent'],
  units: ['New homes', 'Logements neufs'],
  year: ['Issued', 'Délivré'],
  application_type: ['Application', 'Demande'],
  status: ['Status', 'Statut'],
  submitted: ['Submitted', 'Déposée'],
  description: ['Description', 'Description'],
  area_ha: ['Size', 'Superficie'],
  category: ['Type', 'Type'],
  cuisine: ['Cuisine', 'Cuisine'],
  operator: ['Operated by', 'Exploité par'],
  wheelchair: ['Wheelchair access', 'Accès en fauteuil roulant'],
};
const FACT_ORDER = Object.keys(FACT_LABEL);
const PERCENT = new Set(['eqao', 'g3_reading', 'g3_writing', 'g3_math', 'g6_reading', 'g6_writing', 'g6_math', 'g9_math', 'osslt']);
const VALUE_LABEL: Record<string, [string, string]> = {
  elementary: ['Elementary', 'Élémentaire'],
  secondary: ['Secondary', 'Secondaire'],
  'elementary and secondary': ['Elementary and secondary', 'Élémentaire et secondaire'],
  public: ['Public', 'Public'],
  catholic: ['Catholic', 'Catholique'],
  subway: ['Subway', 'Métro'],
  lrt: ['LRT', 'TLR'],
  go: ['GO Transit', 'GO Transit'],
  transitway: ['Transitway', 'Transitway'],
  bus: ['Bus', 'Autobus'],
  rezoning: ['Rezoning or official plan', 'Rezonage ou plan officiel'],
  site_plan: ['Site plan', "Plan d'implantation"],
  condominium: ['Condominium', 'Condominium'],
  subdivision: ['Subdivision', 'Lotissement'],
  part_lot: ['Part lot control', 'Contrôle des parties de lot'],
  cafe: ['Café', 'Café'],
  restaurant: ['Restaurant', 'Restaurant'],
  fast_food: ['Fast food', 'Restauration rapide'],
  yes: ['Yes', 'Oui'],
  no: ['No', 'Non'],
  limited: ['Limited', 'Limité'],
};

function factValue(key: string, v: string | number | boolean): string {
  if (typeof v === 'boolean') return v ? t('Yes', 'Oui') : t('No', 'Non');
  if (typeof v === 'number') return PERCENT.has(key) ? `${fmtNumber(v, 0)}%` : key === 'year' ? String(v) : key === 'area_ha' ? `${fmtNumber(v, v >= 10 ? 0 : 1)} ha` : fmtNumber(v);
  const l = VALUE_LABEL[v.toLowerCase()];
  return l ? t(...l) : v;
}

/** Only a plain http(s) URL becomes a link (the API already checks; this guards the browser too). */
const safeUrl = (u: string | null | undefined): string | null => (u && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-[13px]">
      <dt className="shrink-0 text-ds-muted">{label}</dt>
      <dd className="min-w-0 text-right text-ds-text">{children}</dd>
    </div>
  );
}

/** The facts, address, hours and links for one place, in a fixed order. */
export function PlaceBody({ p, sourceName }: { p: PlaceDetail; sourceName: string }) {
  const facts = FACT_ORDER.filter((k) => p.facts[k] !== undefined && p.facts[k] !== null && k !== 'board_lookup_url');
  const web = safeUrl(p.website);
  const lookup = safeUrl(typeof p.facts.board_lookup_url === 'string' ? p.facts.board_lookup_url : null);
  return (
    <>
      <dl className="mt-2 divide-y divide-ds-border">
        {p.address && <Row label={t('Address', 'Adresse')}>{p.address}</Row>}
        {p.opening_hours && <Row label={t('Hours', 'Heures')}><span className="break-words">{p.opening_hours}</span></Row>}
        {facts.map((k) => (
          <Row key={k} label={t(...FACT_LABEL[k]!)}>
            <span className={typeof p.facts[k] === 'number' ? 'tabular-nums' : undefined}>{factValue(k, p.facts[k] as string | number | boolean)}</span>
            {k === 'eqao' && typeof p.facts.eqao_year === 'string' && <span className="text-ds-muted"> ({p.facts.eqao_year})</span>}
          </Row>
        ))}
      </dl>
      {(web || lookup) && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {web && (
            <a href={web} target="_blank" rel="noreferrer noopener" className="font-medium text-ds-accent-text underline underline-offset-2">
              {p.type === 'private_school' ? t('Website for fees', 'Site web pour les frais') : p.type === 'dev_app' ? t('Application details', 'Détails de la demande') : t('Website', 'Site web')}
            </a>
          )}
          {lookup && (
            <a href={lookup} target="_blank" rel="noreferrer noopener" className="font-medium text-ds-accent-text underline underline-offset-2">{t('Check the school for an address', "Vérifier l'école d'une adresse")}</a>
          )}
        </p>
      )}
      <p className="mt-2 text-[12px] text-ds-muted">
        {t('Source', 'Source')}: <a href={`/sources#${p.source}`} className="underline underline-offset-2 hover:text-ds-text">{sourceName}</a>
      </p>
    </>
  );
}

export interface PlaceSelection {
  id: string;
  type: string;
  name: string;
  sub?: unknown;
}

/** Card for a clicked map point (D-183): what the tooltip says, then everything the source publishes about it. */
export function PlaceCard({ sel, meta, onClose }: { sel: PlaceSelection; meta: Meta; onClose: () => void }) {
  const q = usePlace(sel.id);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const name = q.data?.name || (sel.type === 'permit' ? '' : sel.name);
  const kind = pointKind(q.data?.type ?? sel.type, q.data?.facts.mode ?? q.data?.facts.category ?? q.data?.facts.kind ?? sel.sub);
  const source = q.data?.source ?? '';
  const sourceName = meta.sources.find((s) => s.id === source)?.name ?? source;
  return (
    <section
      aria-labelledby="place-title"
      className="map-float pointer-events-auto absolute inset-x-3 bottom-24 z-30 max-h-[60vh] overflow-y-auto px-4 py-3 sm:inset-x-auto sm:left-4 sm:top-24 sm:bottom-auto sm:w-[340px]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-ds-muted">{kind}</p>
          <h2 id="place-title" className="mt-0.5 text-[16px] font-medium leading-snug tracking-tight text-ds-text">{name || kind}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label={t('Close place details', 'Fermer les détails du lieu')} className="-mr-1 rounded-ds p-1.5 text-ds-muted transition-colors hover:bg-ds-canvas hover:text-ds-text">
          <Icon name="close" size={18} />
        </button>
      </div>
      {q.isPending && (
        <div role="status" aria-label={t('Loading details', 'Chargement des détails')} className="mt-3 space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {q.isError && <p role="alert" className="mt-2 text-[13px] text-ds-muted">{t("Couldn't load more details for this place.", "Impossible de charger plus de détails sur ce lieu.")}</p>}
      {q.data && <PlaceBody p={q.data} sourceName={sourceName} />}
    </section>
  );
}
