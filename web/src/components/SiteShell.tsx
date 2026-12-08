import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { AppShell, type NavItem } from '@/components/ui';
import { S } from '@/lib/strings';
import { LangSwitch } from '@/components/LangSwitch';
import { AUTHOR_NAME, AUTHOR_URL } from '@/lib/site';

const NAV: NavItem[] = [
  { to: '/', label: S.nav.map, icon: 'map' },
  { to: '/areas', label: S.nav.areas, icon: 'table' },
  { to: '/methodology', label: S.nav.methodology, icon: 'book' },
  { to: '/sources', label: S.nav.sources, icon: 'database' },
];

/** Content pages: the kit's AppShell plus the footer links (FR-21). */
export function SiteShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <AppShell
      appName={S.app.name}
      brandIcon="map"
      nav={NAV}
      activePath={pathname === '/' ? '/__map' : pathname}
      renderLink={(item, className, content) => (
        <NavLink to={item.to} className={className} end>
          {content}
        </NavLink>
      )}
    >
      {children}
      <footer className="border-t border-ds-border bg-ds-card">
        <div className="mx-auto flex max-w-ds flex-wrap items-center justify-between gap-4 px-6 py-6 text-[13px] text-ds-muted">
          <p>
            {S.app.name}: {S.app.tagline}. {S.nav.notAdvice}{' '}
            {S.footer.madeBy}{' '}
            <a href={AUTHOR_URL} target="_blank" rel="noreferrer" className="text-ds-accent-text underline underline-offset-2">{AUTHOR_NAME}</a>.
          </p>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-1">
            {(['about', 'methodology', 'sources', 'privacy', 'disclaimer', 'accessibility'] as const).map((k) => (
              <Link key={k} to={`/${k}`} className="hover:text-ds-text hover:underline">{S.footer[k]}</Link>
            ))}
            <LangSwitch className="-my-2" />
          </nav>
        </div>
      </footer>
    </AppShell>
  );
}
