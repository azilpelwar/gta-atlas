import { Card, PageShell } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { S } from '@/lib/strings';

type Key = 'about' | 'privacy' | 'disclaimer' | 'accessibility';

function Linkify({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return <>{parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" className="text-ds-accent-text hover:underline">{p}</a> : p))}</>;
}

export function StaticPage({ page }: { page: Key }) {
  const c = S.pages[page];
  return (
    <SiteShell>
      <PageShell title={c.title} description={c.description}>
        <Card>
          <div className="max-w-2xl space-y-4 text-[15px] leading-relaxed text-ds-text">
            {c.body.map((p) => <p key={p}><Linkify text={p} /></p>)}
          </div>
        </Card>
      </PageShell>
    </SiteShell>
  );
}
