import { useEffect, useState } from 'react';
import { getAppliedTheme, type ThemeName } from '@/design/tokens';

/** The applied theme; follows the kit's ThemeToggle (themechange event) and the OS setting. */
export function useTheme(): ThemeName {
  const [theme, setTheme] = useState<ThemeName>(() => getAppliedTheme());
  useEffect(() => {
    const on = () => setTheme(getAppliedTheme());
    window.addEventListener('themechange', on);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', on);
    const obs = new MutationObserver(on);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      window.removeEventListener('themechange', on);
      mq?.removeEventListener?.('change', on);
      obs.disconnect();
    };
  }, []);
  return theme;
}

export function useReducedMotion(): boolean {
  const [r, setR] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const on = () => setR(mq.matches);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);
  return r;
}
