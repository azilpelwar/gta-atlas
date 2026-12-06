import { Link } from 'react-router';
import { EmptyState } from '@/components/ui';
import { SiteShell } from '@/components/SiteShell';
import { S } from '@/lib/strings';

export function NotFound() {
  return (
    <SiteShell>
      <div className="mx-auto max-w-ds px-6 py-16">
        <h1 className="sr-only">{S.pages.notFound.title}</h1>
        <EmptyState
          title={S.pages.notFound.title}
          description={S.pages.notFound.body}
          action={<Link to="/" className="inline-flex items-center rounded-ds bg-ds-accent px-4 py-2.5 text-sm font-medium text-white">{S.pages.notFound.action}</Link>}
        />
      </div>
    </SiteShell>
  );
}
