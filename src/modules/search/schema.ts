import { z } from 'zod';
import type { City } from '../../lib/cities.js';

export const searchQuery = z.object({
  q: z
    .string({ error: 'q is required' })
    .transform((s) => s.replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(3, 'q must be at least 3 characters').max(200, 'q must be at most 200 characters'))
    // Postgres text cannot hold NUL; reject it here so it is a 400, not a database error.
    .refine((s) => !s.includes('\u0000'), 'q must not contain NUL characters'),
});

export interface SearchResult {
  type: 'area' | 'address' | 'postal_code';
  label: string;
  sublabel: string;
  area_id: string | null;
  city: City;
  lat: number;
  lng: number;
  approximate: boolean;
}

export interface SearchResponse {
  results: SearchResult[];
  geocoder: 'ok' | 'unavailable' | 'skipped';
  notice?: string;
}
