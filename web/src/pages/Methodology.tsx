import type { Meta } from '@/api/types';
import { Card, PageShell } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { S } from '@/lib/strings';

export function Methodology({ meta }: { meta: Meta | undefined }) {
  const c = S.pages.methodology;
  return (
    <SiteShell>
      <PageShell title={c.title} description={c.description}>
        <div className="grid gap-6 md:grid-cols-2">
          {c.sections.map((s) => (
            <Card key={s.title}>
              <h2 className="text-lg font-medium tracking-tight text-ds-text">{s.title}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ds-muted">{s.body}</p>
            </Card>
          ))}
        </div>
        {meta && (
          <Card>
            <h2 className="text-lg font-medium tracking-tight text-ds-text">Census years in use</h2>
            <p className="mt-1 text-sm text-ds-muted">Each census topic shows the year it comes from. Data version {meta.version}, built {meta.built_at.slice(0, 10)}.</p>
            <dl className="mt-4 grid grid-cols-2 gap-x-6 divide-y divide-ds-border sm:grid-cols-3">
              {Object.entries(meta.census_years).map(([k, y]) => (
                <div key={k} className="flex justify-between py-2 text-[14px]">
                  <dt className="capitalize text-ds-muted">{k}</dt>
                  <dd className="font-medium tabular-nums text-ds-text">{y}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
      </PageShell>
    </SiteShell>
  );
}
