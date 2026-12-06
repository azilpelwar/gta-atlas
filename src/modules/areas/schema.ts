import { z } from 'zod';

/** Area id pattern (docs/DECISIONS.md D-106). */
export const AREA_ID_RE = /^(tor_nbhd_\d{3}|mis_area_[a-z0-9-]{1,60}|ct_area_\d{7}\.\d{2}|ct_\d{7}\.\d{2}|peel_div_\d{2})$/;

export const areaId = z.string().max(80).regex(AREA_ID_RE, 'Not a valid area id');

export const areaParams = z.object({ id: areaId });

export const compareQuery = z.object({
  ids: z
    .string({ error: 'ids is required' })
    .max(300)
    .transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean))
    .pipe(
      z
        .array(areaId)
        .min(1, 'ids needs at least one id')
        .max(3, 'Compare at most 3 areas')
        .refine((a) => new Set(a).size === a.length, 'ids must not repeat'),
    ),
});

export function unitOf(id: string): string {
  return id.startsWith('tor_nbhd_') ? 'tor_nbhd' : id.startsWith('mis_area_') ? 'mis_area' : id.startsWith('ct_area_') ? 'ct_area' : id.startsWith('ct_') ? 'ct' : 'peel_div';
}
