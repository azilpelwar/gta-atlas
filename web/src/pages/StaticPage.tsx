import type { Meta } from '@/api/types';
import { Card, PageShell, Skeleton } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { LOCALE } from '@/lib/i18n';
import { AUTHOR_NAME, AUTHOR_URL } from '@/lib/site';
import { S, fmt } from '@/lib/strings';

type Key = 'about' | 'privacy' | 'disclaimer' | 'accessibility';

function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return <>{parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" className="text-ds-accent-text hover:underline">{p}</a> : p))}</>;
}

/** The live data version's build date in the page language, in Toronto time ("December 7, 2026" / "7 décembre 2026"). */
export function dataDate(builtAt: string): string | null {
  const d = new Date(builtAt);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeZone: 'America/Toronto' }).format(d);
}

/** About only: "Data updated <date>" from the live version, and the author credit (CR: public launch). */
function AboutFooter({ meta, loading }: { meta: Meta | undefined; loading: boolean }) {
  const a = S.pages.about;
  const date = meta ? dataDate(meta.built_at) : null;
  return (
    <div className="space-y-2 border-t border-ds-border pt-4 text-sm text-ds-muted">
      {date ? <p>{fmt(a.dataUpdated, { date })}</p> : loading ? <Skeleton className="h-4 w-48" /> : null}
      <p>
        {a.madeBy}{' '}
        <a href={AUTHOR_URL} target="_blank" rel="noreferrer" className="text-ds-accent-text underline underline-offset-2">{AUTHOR_NAME}</a>
      </p>
    </div>
  );
}

export function StaticPage({ page, meta, metaLoading = false }: { page: Key; meta?: Meta | undefined; metaLoading?: boolean }) {
  const c = S.pages[page];
  return (
    <SiteShell>
      <PageShell title={c.title} description={c.description}>
        <Card>
          <div className="max-w-2xl space-y-4 text-[15px] leading-relaxed text-ds-text">
            {c.body.map((p) => <p key={p}><Linkify text={p} /></p>)}
            {page === 'about' && <AboutFooter meta={meta} loading={metaLoading} />}
          </div>
        </Card>
      </PageShell>
    </SiteShell>
  );
}
