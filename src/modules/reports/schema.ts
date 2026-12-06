import { z } from 'zod';
import { areaId } from '../areas/schema.js';

export const reportBody = z.object({
  area_id: areaId,
  metric: z.string().regex(/^[a-z0-9_]{1,64}$/, 'metric must be 1–64 characters of a-z, 0-9 or _').optional(),
  comment: z
    .string({ error: 'comment is required' })
    .transform((s) => s.trim())
    .pipe(z.string().min(1, 'comment is required').max(1000, 'comment must be at most 1,000 characters'))
    .refine((s) => !s.includes('\u0000'), 'comment must not contain NUL characters'),
  email: z
    .string()
    .trim()
    .max(254)
    .transform((s) => (s === '' ? undefined : s))
    .pipe(z.email('email is not valid').optional())
    .optional(),
  // Honeypot (E-23): real people never see or fill it.
  website: z.string().max(500).optional(),
});

export type ReportBody = z.infer<typeof reportBody>;
