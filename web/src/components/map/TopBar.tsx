import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { SearchResult } from '@/api/types';
import { BrandMark, Button, Icon, ThemeToggle } from '@/components/ui';
import { S } from '@/lib/strings';
import { SearchBox } from './SearchBox';
import { LangSwitch } from '@/components/LangSwitch';
import { AUTHOR_NAME, AUTHOR_URL } from '@/lib/site';

export const SITE_LINKS = [
  { to: '/areas', label: S.footer.areas },
  { to: '/methodology', label: S.footer.methodology },
  { to: '/sources', label: S.footer.sources },
  { to: '/about', label: S.footer.about },
  { to: '/privacy', label: S.footer.privacy },
  { to: '/disclaimer', label: S.footer.disclaimer },
  { to: '/accessibility', label: S.footer.accessibility },
];

function Menu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={S.nav.menu} aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-10 w-10 items-center justify-center rounded-ds text-ds-muted transition-colors hover:bg-ds-canvas hover:text-ds-text">
        <Icon name="menu" size={20} />
      </button>
      {open && (
        <nav aria-label="Site" className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-ds-md border border-ds-border bg-ds-card py-1 animate-fade-in">
          {SITE_LINKS.map((l) => (
            <Link key={l.to} to={l.to} className="block px-4 py-2.5 text-sm text-ds-text hover:bg-ds-canvas" onClick={() => setOpen(false)}>
              {l.label}
            </Link>
          ))}
          <div className="border-t border-ds-border px-2 py-1 md:hidden"><LangSwitch /></div>
          <p className="border-t border-ds-border px-4 py-2.5 text-[13px] text-ds-muted">
            {S.footer.madeBy}{' '}
            <a href={AUTHOR_URL} target="_blank" rel="noreferrer" className="text-ds-accent-text underline underline-offset-2">{AUTHOR_NAME}</a>
          </p>
        </nav>
      )}
    </div>
  );
}

/** Desktop: logo, search (centre, 480 px), Set priorities, Share, language, theme toggle. Mobile: search, the two actions as icons, menu. */
export function TopBar({ onPick, onPriorities, onShare, prioritiesOpen }: { onPick: (r: SearchResult) => void; onPriorities: () => void; onShare: () => void; prioritiesOpen: boolean }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-40 p-3">
      <div className="map-float pointer-events-auto mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-3 md:px-4">
        <Link to="/" className="flex shrink-0 items-center gap-2.5" aria-label={S.nav.home}>
          <BrandMark icon="map" size={34} />
          <span className="hidden text-[19px] font-medium tracking-tight text-ds-text lg:inline">{S.app.name}</span>
        </Link>
        <SearchBox onPick={onPick} className="mx-auto w-full max-w-[480px]" />
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Below md the two actions keep their icons and lose their labels, so the menu button stays on screen. */}
          <Button variant={prioritiesOpen ? 'secondary' : 'ghost'} size="sm" onClick={onPriorities} aria-pressed={prioritiesOpen} aria-label={S.priorities.set} className="!px-2.5 md:!px-3">
            <Icon name="sliders" size={16} /> <span className="hidden md:inline">{S.priorities.set}</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={onShare} aria-label={S.share.label} className="!px-2.5 md:!px-3">
            <Icon name="share" size={16} /> <span className="hidden md:inline">{S.share.label}</span>
          </Button>
          <div className="hidden items-center gap-1.5 md:flex">
            <LangSwitch />
            <ThemeToggle />
          </div>
          <Menu />
        </div>
      </div>
    </header>
  );
}
