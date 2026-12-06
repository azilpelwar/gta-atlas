import strings from '@/strings.en.json';

export const S = strings;

/** Fill {placeholders} in a copy string. */
export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
