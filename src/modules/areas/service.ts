import type { Queryable } from '../../db/pool.js';
import { AppError } from '../../lib/errors.js';
import { catalogueOf, getLive } from '../meta/live.js';
import { loadAreaRecords, type AreaRecord } from './record.js';
import { unitOf } from './schema.js';

const COMPARE_LEVEL: Record<string, string> = { tor_nbhd: 'area', mis_area: 'area', ct_area: 'area', ct: 'ct', peel_div: 'peel_div' };

export async function getArea(db: Queryable, id: string): Promise<AreaRecord> {
  const live = await getLive(db);
  const [rec] = await loadAreaRecords(db, live.version, [id], catalogueOf(live));
  if (!rec) throw new AppError('NOT_FOUND', 'Area not found');
  return rec;
}

export async function compareAreas(db: Queryable, ids: string[]): Promise<{ areas: AreaRecord[]; mixed_cities: boolean }> {
  // A Toronto neighbourhood and a Mississauga character area are the same level and may be compared (E-17, D-130);
  // census tracts compare only with census tracts. mixed_cities tells the client to hide percentiles.
  const levels = new Set(ids.map((id) => COMPARE_LEVEL[unitOf(id)] ?? unitOf(id)));
  if (levels.size > 1) {
    throw new AppError('VALIDATION_ERROR', 'Compare areas of the same kind (all neighbourhoods or all census tracts)', [
      { field: 'querystring.ids', message: 'mixed units' },
    ]);
  }
  const live = await getLive(db);
  const recs = await loadAreaRecords(db, live.version, ids, catalogueOf(live));
  const byId = new Map(recs.map((r) => [r.id, r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length > 0) throw new AppError('NOT_FOUND', 'Area not found', missing.map((id) => ({ id })));
  const areas = ids.map((id) => byId.get(id)!);
  return { areas, mixed_cities: new Set(areas.map((a) => a.city)).size > 1 };
}
