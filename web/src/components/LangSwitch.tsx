import { LANG, switchLang } from '@/lib/i18n';
import { S } from '@/lib/strings';

/** EN / FR switch (P2-6). Reloads the page in the other language with the same URL state. */
export function LangSwitch({ className = '' }: { className?: string }) {
  const to = LANG === 'fr' ? 'en' : 'fr';
  const short = to === 'fr' ? 'FR' : 'EN';
  return (
    <button
      type="button"
      lang={to === 'fr' ? 'fr-CA' : 'en-CA'}
      // The accessible name starts with the visible text (WCAG 2.5.3, axe label-content-name-mismatch).
      aria-label={`${short}: ${S.lang.switchLabel}`}
      onClick={() => switchLang(to)}
      className={`inline-flex h-9 items-center rounded-ds px-2.5 text-[13px] font-medium text-ds-muted transition-colors hover:bg-ds-canvas hover:text-ds-text ${className}`}
    >
      {short}
    </button>
  );
}
