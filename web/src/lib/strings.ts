import en from '@/strings.en.json';
import fr from '@/strings.fr.json';
import { LANG } from '@/lib/i18n';

/** UI copy in the page language (src/strings.<lang>.json; both files have the same keys, checked by a test). */
export const S: typeof en = LANG === 'fr' ? (fr as typeof en) : en;

/** Fill {placeholders} in a copy string. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
