import { z } from 'zod';

const num = (name: string, min: number, max: number) =>
  z
    .string()
    .transform((s) => (/^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : Number.NaN))
    .refine(Number.isFinite, `${name} must be a number`)
    .refine((v) => v >= min && v <= max, `${name} is out of range`);

export const nearbyQuery = z.object({
  lat: z.string({ error: 'lat is required' }).min(1, 'lat is required').max(32).pipe(num('lat', -90, 90)),
  lng: z.string({ error: 'lng is required' }).min(1, 'lng is required').max(32).pipe(num('lng', -180, 180)),
});
