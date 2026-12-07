/**
 * Generates the fixture extracts in fixtures/ (SPEC.md §16 Environments: "fixtures/ loaded by make seed").
 * The geography is SYNTHETIC: real neighbourhood names on a simplified grid, so tests and local dev run offline,
 * fast and deterministically. Formats match each real source (column names, GeoJSON properties).
 *
 * Run: npx tsx pipeline/dev/make-fixtures.ts   (output is committed; re-running gives identical files)
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeArrayBuffer } from 'geotiff';

const OUT = path.resolve(process.argv[2] ?? 'fixtures');

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261205);
const between = (a: number, b: number) => a + (b - a) * rand();
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const round = (v: number, d = 6) => Number(v.toFixed(d));

type Ring = [number, number][];
const rect = (x0: number, y0: number, x1: number, y1: number): Ring => [
  [round(x0), round(y0)],
  [round(x1), round(y0)],
  [round(x1), round(y1)],
  [round(x0), round(y1)],
  [round(x0), round(y0)],
];
const polygon = (ring: Ring) => ({ type: 'Polygon', coordinates: [ring] });
const fc = (features: unknown[]) => ({ type: 'FeatureCollection', features });
const feature = (properties: Record<string, unknown>, geometry: unknown) => ({ type: 'Feature', properties, geometry });

interface Cell {
  unit: 'tor_nbhd' | 'mis_area';
  city: 'toronto' | 'mississauga';
  code: string;
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  cts: { ctuid: string; x0: number; y0: number; x1: number; y1: number }[];
  profile: 'downtown' | 'urban' | 'suburban' | 'tiny';
}

// Toronto: 4 × 3 grid, lng −79.50…−79.30, lat 43.64…43.76. Codes kept as given (E-05: up to 174).
const torNames: [string, string, Cell['profile']][] = [
  ['088', 'High Park North', 'urban'],
  ['095', 'Annex', 'urban'],
  ['098', 'Rosedale-Moore Park', 'suburban'],
  ['066', 'Danforth', 'urban'],
  ['085', 'South Parkdale', 'urban'],
  ['078', 'Kensington-Chinatown', 'downtown'],
  ['073', 'Moss Park', 'downtown'],
  ['070', 'South Riverdale', 'urban'],
  ['160', 'Mimico-Queensway', 'suburban'],
  ['165', 'Harbourfront-CityPlace', 'downtown'],
  ['168', 'Downtown Yonge East', 'tiny'],
  ['069', 'Blake-Jones', 'urban'],
];
// Mississauga: 5 × 2 grid, lng −79.76…−79.56, lat 43.52…43.64.
const misNames: [string, Cell['profile']][] = [
  ['Meadowvale', 'suburban'],
  ['Churchill Meadows', 'suburban'],
  ['Streetsville', 'suburban'],
  ['City Centre', 'downtown'],
  ['Malton', 'urban'],
  ['Erin Mills', 'suburban'],
  ['Lisgar', 'suburban'],
  ['Cooksville', 'urban'],
  ['Mineola', 'suburban'],
  ['Port Credit', 'urban'],
];

const cells: Cell[] = [];
let ctSeq = 1;
torNames.forEach(([code, name, profile], i) => {
  const col = i % 4;
  const row = Math.floor(i / 4);
  const x0 = -79.5 + col * 0.05;
  const x1 = x0 + 0.05;
  const y1 = 43.76 - row * 0.04;
  const y0 = y1 - 0.04;
  const xm = (x0 + x1) / 2;
  const cts = [
    { ctuid: `53500${String(ctSeq++).padStart(2, '0')}.00`, x0, y0, x1: xm, y1 },
    { ctuid: `53500${String(ctSeq++).padStart(2, '0')}.00`, x0: xm, y0, x1, y1 },
  ];
  cells.push({ unit: 'tor_nbhd', city: 'toronto', code, name, x0, y0, x1, y1, cts, profile });
});
let misSeq = 1;
misNames.forEach(([name, profile], i) => {
  const col = i % 5;
  const row = Math.floor(i / 5);
  const x0 = -79.76 + col * 0.04;
  const x1 = x0 + 0.04;
  const y1 = 43.64 - row * 0.06;
  const y0 = y1 - 0.06;
  const ym = (y0 + y1) / 2;
  const cts = [
    { ctuid: `53508${String(misSeq++).padStart(2, '0')}.01`, x0, y0: ym, x1, y1 },
    { ctuid: `53508${String(misSeq++).padStart(2, '0')}.02`, x0, y0, x1, y1: ym },
  ];
  cells.push({ unit: 'mis_area', city: 'mississauga', code: name, name, x0, y0, x1, y1, cts, profile });
});

function randomPointIn(c: { x0: number; y0: number; x1: number; y1: number }): [number, number] {
  return [round(between(c.x0 + 0.002, c.x1 - 0.002)), round(between(c.y0 + 0.002, c.y1 - 0.002))];
}

function csv(rows: Record<string, unknown>[]): string {
  const cols = Object.keys(rows[0] ?? {});
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

async function out(name: string, content: string | Uint8Array) {
  await writeFile(path.join(OUT, name), content);
}

const PROFILE = {
  downtown: { pop: [9000, 14000], density: [15000, 30000], kids: [8, 15], income: [55000, 80000], value: [700000, 950000], owner: [25, 40], shelter: [35, 50], detached: [0, 3] },
  urban: { pop: [6000, 10000], density: [6000, 12000], kids: [18, 28], income: [70000, 105000], value: [950000, 1400000], owner: [40, 60], shelter: [24, 35], detached: [10, 30] },
  suburban: { pop: [5000, 8500], density: [2500, 5500], kids: [28, 40], income: [85000, 130000], value: [1100000, 1900000], owner: [65, 85], shelter: [18, 28], detached: [40, 70] },
  tiny: { pop: [180, 220], density: [300, 600], kids: [3, 8], income: [45000, 60000], value: [600000, 800000], owner: [20, 30], shelter: [40, 55], detached: [0, 1] },
} as const;

function splitCounts(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => Math.floor((total * w) / sum));
  raw[0]! += total - raw.reduce((a, b) => a + b, 0);
  return raw;
}

async function main() {
  await mkdir(OUT, { recursive: true });

  // ---- Boundaries ---------------------------------------------------------
  await out(
    'tor_nbhd.geojson',
    JSON.stringify(
      fc(
        cells
          .filter((c) => c.unit === 'tor_nbhd')
          .map((c) =>
            feature({ AREA_SHORT_CODE: c.code, AREA_LONG_CODE: c.code, AREA_NAME: c.name }, polygon(rect(c.x0, c.y0, c.x1, c.y1))),
          ),
      ),
    ),
  );
  await out(
    'mis_area.geojson',
    JSON.stringify(
      fc(
        cells
          .filter((c) => c.unit === 'mis_area')
          .map((c) => feature({ CharacterArea: c.name, CityStructure: 'Neighbourhood' }, polygon(rect(c.x0, c.y0, c.x1, c.y1)))),
      ),
    ),
  );
  await out(
    'ct_boundaries.geojson',
    JSON.stringify(
      fc(cells.flatMap((c) => c.cts.map((t) => feature({ CTUID: t.ctuid, CTNAME: t.ctuid.slice(3) }, polygon(rect(t.x0, t.y0, t.x1, t.y1)))))),
    ),
  );
  // Peel divisions: 11 Division (south half) and 12 Division (north half) of fixture Mississauga.
  await out(
    'peel_div.geojson',
    JSON.stringify(
      fc([
        feature({ DIVISION: '11', NAME: '11 Division' }, polygon(rect(-79.76, 43.52, -79.56, 43.58))),
        feature({ DIVISION: '12', NAME: '12 Division' }, polygon(rect(-79.76, 43.58, -79.56, 43.64))),
      ]),
    ),
  );

  // ---- Census (long format: unit, code, key, value) ------------------------
  const censusRows: { unit: string; code: string; key: string; value: string }[] = [];
  const push = (unit: string, code: string, key: string, value: number | string) =>
    censusRows.push({ unit, code, key, value: typeof value === 'number' ? String(round(value, 2)) : value });

  const languages = ['English', 'Mandarin', 'Cantonese', 'Portuguese', 'Tagalog', 'Punjabi', 'Urdu', 'Spanish', 'Arabic', 'Polish'];
  const vismin = ['South Asian', 'Chinese', 'Black', 'Filipino', 'Arab', 'Latin American', 'Southeast Asian', 'West Asian', 'Korean', 'Not a visible minority'];
  const origins = ['English', 'Irish', 'Scottish', 'Chinese', 'Indian', 'Italian', 'Portuguese', 'Filipino', 'Polish', 'Jamaican'];

  function censusFor(unit: string, code: string, profile: Cell['profile'], areaKm2: number, suppress = false) {
    const p = PROFILE[profile];
    const pop = int(p.pop[0], p.pop[1]);
    const hh = Math.round(pop / between(2.0, 2.9));
    const dwellings = hh;
    if (suppress) {
      // Source hid most values for this unit (E-07): written as "x" like StatCan.
      push(unit, code, 'pop_total', pop);
      push(unit, code, 'land_area_km2', areaKm2);
      for (const k of ['income_median_aftertax', 'dwelling_value_median', 'shelter_30_hh', 'rent_median']) push(unit, code, k, 'x');
      push(unit, code, 'shelter_cost_hh', 'x');
      return;
    }
    push(unit, code, 'pop_total', pop);
    push(unit, code, 'pop_2016', Math.round(pop / between(0.96, 1.12)));
    push(unit, code, 'land_area_km2', areaKm2);
    push(unit, code, 'median_age', between(33, 46));
    push(unit, code, 'hh_total', hh);
    push(unit, code, 'hh_with_children', Math.round((hh * between(p.kids[0], p.kids[1])) / 100));
    push(unit, code, 'income_median_aftertax', Math.round(between(p.income[0], p.income[1]) / 100) * 100);
    push(unit, code, 'income_avg', Math.round(between(p.income[0] * 1.2, p.income[1] * 1.4) / 100) * 100);
    push(unit, code, 'low_income_pct', between(6, 22));
    push(unit, code, 'unemployment_rate', between(6, 13));
    push(unit, code, 'dwelling_value_median', Math.round(between(p.value[0], p.value[1]) / 1000) * 1000);
    const owners = Math.round((hh * between(p.owner[0], p.owner[1])) / 100);
    push(unit, code, 'owner_hh', owners);
    push(unit, code, 'renter_hh', hh - owners);
    // Shelter-cost counts as StatCan publishes them (households with income, and those spending 30%+). Median rent
    // is derived from the household count so the random sequence (and every other fixture value) is unchanged.
    push(unit, code, 'shelter_cost_hh', hh);
    push(unit, code, 'shelter_30_hh', Math.round((hh * between(p.shelter[0], p.shelter[1])) / 100));
    push(unit, code, 'rent_median', 1150 + ((hh * 37) % 1100));
    push(unit, code, 'dwellings_total', dwellings);
    const det = between(p.detached[0], p.detached[1]);
    const dw = splitCounts(dwellings, [det, between(2, 10), between(3, 12), between(10, 30), Math.max(1, 100 - det - 30), 1]);
    ['dwelling_detached', 'dwelling_semi', 'dwelling_row', 'dwelling_apt_lt5', 'dwelling_apt_5p', 'dwelling_other'].forEach((k, i) =>
      push(unit, code, k, dw[i]!),
    );
    const ages = splitCounts(pop, Array.from({ length: 18 }, (_, i) => (i < 13 ? between(5, 8) : between(2, 5))));
    ['age_0_4', 'age_5_9', 'age_10_14', 'age_15_19', 'age_20_24', 'age_25_29', 'age_30_34', 'age_35_39', 'age_40_44', 'age_45_49', 'age_50_54', 'age_55_59', 'age_60_64', 'age_65_69', 'age_70_74', 'age_75_79', 'age_80_84', 'age_85p'].forEach((k, i) =>
      push(unit, code, k, ages[i]!),
    );
    const types = splitCounts(hh, [between(15, 35), between(15, 30), between(5, 12), between(20, 40), between(3, 8)]);
    ['hhtype_couple_kids', 'hhtype_couple_nokids', 'hhtype_one_parent', 'hhtype_one_person', 'hhtype_other'].forEach((k, i) => push(unit, code, k, types[i]!));
    const sizes = splitCounts(hh, [between(20, 45), between(25, 35), between(10, 18), between(8, 16), between(3, 9)]);
    ['hhsize_1', 'hhsize_2', 'hhsize_3', 'hhsize_4', 'hhsize_5p'].forEach((k, i) => push(unit, code, k, sizes[i]!));
    const inc = splitCounts(hh, [between(5, 15), between(8, 15), between(10, 15), between(10, 14), between(8, 12), between(12, 20), between(10, 25)]);
    ['inc_lt20', 'inc_20_40', 'inc_40_60', 'inc_60_80', 'inc_80_100', 'inc_100_150', 'inc_150p'].forEach((k, i) => push(unit, code, k, inc[i]!));
    const workers = Math.round(pop * 0.52);
    const occ = splitCounts(workers, Array.from({ length: 9 }, () => between(4, 18)));
    ['occ_management', 'occ_business', 'occ_science', 'occ_health', 'occ_education_law', 'occ_arts', 'occ_sales_service', 'occ_trades', 'occ_other'].forEach((k, i) => push(unit, code, k, occ[i]!));
    const ind = splitCounts(workers, Array.from({ length: 9 }, () => between(4, 18)));
    ['ind_professional', 'ind_health', 'ind_retail', 'ind_finance', 'ind_education', 'ind_manufacturing', 'ind_construction', 'ind_public_admin', 'ind_other'].forEach((k, i) => push(unit, code, k, ind[i]!));
    const adults = Math.round(pop * 0.55);
    const edu = splitCounts(adults, [between(4, 12), between(15, 28), between(18, 30), between(20, 35), between(8, 22)]);
    ['edu_none', 'edu_highschool', 'edu_trades_college', 'edu_bachelor', 'edu_graduate'].forEach((k, i) => push(unit, code, k, edu[i]!));
    const built = splitCounts(dwellings, [between(5, 40), between(10, 30), between(10, 30), between(5, 15), between(5, 25)]);
    ['built_pre1960', 'built_1961_1980', 'built_1981_2000', 'built_2001_2010', 'built_2011_2021'].forEach((k, i) => push(unit, code, k, built[i]!));
    const imm = splitCounts(pop, [between(45, 65), between(30, 50), between(2, 8)]);
    ['non_immigrant', 'immigrant', 'non_permanent_resident'].forEach((k, i) => push(unit, code, k, imm[i]!));
    push(unit, code, 'immigrant_pct', (imm[1]! / pop) * 100);
    splitCounts(pop, languages.map((_, i) => (i === 0 ? between(50, 75) : between(1, 6)))).forEach((n, i) => push(unit, code, `lang_home:${languages[i]}`, n));
    splitCounts(pop, languages.map((_, i) => (i === 0 ? between(40, 60) : between(1, 8)))).forEach((n, i) => push(unit, code, `mother_tongue:${languages[i]}`, n));
    splitCounts(pop, vismin.map((_, i) => (i === 9 ? between(30, 60) : between(1, 10)))).forEach((n, i) => push(unit, code, `vismin:${vismin[i]}`, n));
    splitCounts(pop, origins.map(() => between(2, 12))).forEach((n, i) => push(unit, code, `origin:${origins[i]}`, n));
  }

  const KM2_PER_DEG2 = 111.32 * 80.4; // at ~43.6°N
  for (const c of cells) {
    censusFor(c.unit, c.code, c.profile, round((c.x1 - c.x0) * (c.y1 - c.y0) * KM2_PER_DEG2, 3));
    c.cts.forEach((t, i) =>
      censusFor('ct', t.ctuid, c.profile, round((t.x1 - t.x0) * (t.y1 - t.y0) * KM2_PER_DEG2, 3), c.code === '095' && i === 1),
    );
  }
  await out('census.csv', csv(censusRows));

  // ---- Toronto crime (TPS MCI) and KSI collisions ---------------------------
  const mciCats = ['Assault', 'Break and Enter', 'Auto Theft', 'Robbery', 'Theft Over'];
  const mci: Record<string, unknown>[] = [];
  let ev = 1;
  for (const c of cells.filter((x) => x.city === 'toronto')) {
    const base = c.profile === 'downtown' ? 260 : c.profile === 'urban' ? 120 : c.profile === 'tiny' ? 40 : 60;
    for (const year of [2023, 2024, 2025]) {
      const n = Math.round(base * between(0.85, 1.15));
      for (let i = 0; i < n; i++) {
        const [lng, lat] = randomPointIn(c);
        mci.push({ EVENT_UNIQUE_ID: `GO-${year}${String(ev++).padStart(6, '0')}`, OCC_YEAR: year, MCI_CATEGORY: mciCats[int(0, 4)], HOOD_158: c.code, NEIGHBOURHOOD_158: c.name, LAT_WGS84: lat, LONG_WGS84: lng });
      }
    }
  }
  await out('tps_mci.csv', csv(mci));

  const ksi: Record<string, unknown>[] = [];
  for (const c of cells.filter((x) => x.city === 'toronto')) {
    const base = c.profile === 'downtown' ? 9 : c.profile === 'urban' ? 5 : 2;
    for (const year of [2021, 2022, 2023, 2024, 2025]) {
      const n = Math.round(base * between(0.6, 1.4));
      for (let i = 0; i < n; i++) {
        const [lng, lat] = randomPointIn(c);
        const acc = `${year}${String(ev++).padStart(6, '0')}`;
        ksi.push({ collision_id: acc, accdate: `${year}-0${int(1, 9)}-1${int(0, 9)}T12:00:00`, road_user: rand() < 0.65 ? 'pedestrian' : 'cyclist', injury: rand() < 0.15 ? 'Fatal' : 'Major', latitude: lat, longitude: lng });
        // Driver rows of the same collision are filtered out by the source config.
        ksi.push({ collision_id: acc, accdate: `${year}-01-01T12:00:00`, road_user: 'driver', injury: 'None', latitude: lat, longitude: lng });
      }
    }
  }
  await out('tps_ksi.csv', csv(ksi));

  await out('peel_crime.csv', csv([
    { division: '11', major_crimes: 2840, year: 2024, population: 0 },
    { division: '12', major_crimes: 2120, year: 2024, population: 0 },
  ]));

  // ---- Schools -------------------------------------------------------------
  const boards = [
    ['Toronto DSB', 'Public', 'toronto'],
    ['Toronto CDSB', 'Catholic', 'toronto'],
    ['Peel DSB', 'Public', 'mississauga'],
    ['Dufferin-Peel CDSB', 'Catholic', 'mississauga'],
  ] as const;
  const schools: Record<string, unknown>[] = [];
  let sNo = 100001;
  for (const c of cells) {
    const n = c.profile === 'tiny' ? 1 : 3;
    for (let i = 0; i < n; i++) {
      const [lng, lat] = randomPointIn(c);
      const b = boards.filter((x) => x[2] === c.city)[i % 2]!;
      const secondary = i === 2;
      const suppressed = sNo % 11 === 0; // small schools: results hidden (E-07, AC-06)
      const pct = () => (suppressed ? 'N/D' : `${int(45, 92)}%`);
      schools.push({
        'Board Name': b[0], 'Board Type': `${b[1]} Board`, 'School Number': String(sNo++),
        'School Name': `${c.name} ${secondary ? 'Secondary School' : i === 1 ? 'Junior Public School' : 'Public School'}`,
        'School Level': secondary ? 'Secondary' : 'Elementary', City: c.city === 'toronto' ? 'Toronto' : 'Mississauga',
        Latitude: lat, Longitude: lng,
        'Percentage of Grade 3 Students Achieving the Provincial Standard in Reading': secondary ? 'NA' : pct(),
        'Percentage of Grade 3 Students Achieving the Provincial Standard in Writing': secondary ? 'NA' : pct(),
        'Percentage of Grade 3 Students Achieving the Provincial Standard in Mathematics': secondary ? 'NA' : pct(),
        'Percentage of Grade 6 Students Achieving the Provincial Standard in Reading': secondary ? 'NA' : pct(),
        'Percentage of Grade 6 Students Achieving the Provincial Standard in Writing': secondary ? 'NA' : pct(),
        'Percentage of Grade 6 Students Achieving the Provincial Standard in Mathematics': secondary ? 'NA' : pct(),
        'Percentage of Grade 9 Students Achieving the Provincial Standard in Mathematics': secondary ? pct() : 'NA',
        'Percentage of Students That Passed the Grade 10 OSSLT on Their First Attempt': secondary ? pct() : 'NA',
      });
    }
  }
  // A school just outside the two cities (Brampton-like point) for E-02.
  schools.push({ 'Board Name': 'Peel DSB', 'Board Type': 'Public Board', 'School Number': '199999', 'School Name': 'Northern Fixture Public School', 'School Level': 'Elementary', City: 'Brampton', Latitude: 43.70, Longitude: -79.70, 'Percentage of Grade 3 Students Achieving the Provincial Standard in Reading': '70%', 'Percentage of Grade 3 Students Achieving the Provincial Standard in Writing': '70%', 'Percentage of Grade 3 Students Achieving the Provincial Standard in Mathematics': '60%', 'Percentage of Grade 6 Students Achieving the Provincial Standard in Reading': '75%', 'Percentage of Grade 6 Students Achieving the Provincial Standard in Writing': '72%', 'Percentage of Grade 6 Students Achieving the Provincial Standard in Mathematics': '50%', 'Percentage of Grade 9 Students Achieving the Provincial Standard in Mathematics': 'NA', 'Percentage of Students That Passed the Grade 10 OSSLT on Their First Attempt': 'NA' });
  await out('ont_schools.csv', csv(schools));

  // ---- Points of interest --------------------------------------------------
  const pick = (city: Cell['city'] | null, n: number) => {
    const pool = cells.filter((c) => !city || c.city === city);
    return Array.from({ length: n }, (_, i) => pool[(i * 7 + 3) % pool.length]!);
  };
  await out('ont_hospitals.csv', csv([
    ...pick('toronto', 3).map((c, i) => { const [lng, lat] = randomPointIn(c); return { id: `hosp_t${i + 1}`, name: `${c.name} General Hospital`, lat, lng, type: 'hospital' }; }),
    ...pick('mississauga', 2).map((c, i) => { const [lng, lat] = randomPointIn(c); return { id: `hosp_m${i + 1}`, name: `${c.name} Hospital`, lat, lng, type: 'hospital' }; }),
  ]));
  // Toronto centres come from the City's file (with spaces); Mississauga's from Ontario's geocoded file (D-159).
  const childcare = cells.flatMap((c, ci) =>
    Array.from({ length: c.profile === 'tiny' ? 0 : int(1, 4) }, (_, i) => { const [lng, lat] = randomPointIn(c); return { city: c.city, id: `cc_${ci}_${i}`, name: `${c.name} Child Care Centre ${i + 1}`, lat, lng, total_spaces: int(25, 120) }; }));
  await out('ont_childcare.csv', csv(childcare.filter((r) => r.city === 'toronto').map(({ id, name, lat, lng, total_spaces }) => ({ id, name, lat, lng, total_spaces }))));
  await out('on_childcare.csv', csv(childcare.filter((r) => r.city !== 'toronto').map(({ id, name, lat, lng }, i) => ({
    id: `on_${id}`, name, address: `${100 + i} Fixture St`, city: 'Mississauga', postal_code: 'L5B 1A1', program: 'Child Care Centre', precision: 'address', lat, lng,
  }))));
  await out('gtfs_stations.csv', csv([
    ...pick('toronto', 7).map((c, i) => { const [lng, lat] = randomPointIn(c); return { stop_id: `ttc_${i}`, stop_name: `${c.name} Station`, stop_lat: lat, stop_lon: lng, mode: i < 5 ? 'subway' : 'lrt', frequent: 1 }; }),
    ...pick('mississauga', 4).map((c, i) => { const [lng, lat] = randomPointIn(c); return { stop_id: `go_${i}`, stop_name: `${c.name} GO`, stop_lat: lat, stop_lon: lng, mode: i < 2 ? 'go' : 'transitway', frequent: 1 }; }),
    ...cells.flatMap((c, ci) => Array.from({ length: 3 }, (_, i) => { const [lng, lat] = randomPointIn(c); return { stop_id: `bus_${ci}_${i}`, stop_name: `${c.name} bus stop ${i + 1}`, stop_lat: lat, stop_lon: lng, mode: 'bus', frequent: i < 2 ? 1 : 0 }; })),
  ]));
  // L24 regression (D-174): beside South Parkdale's centre, an old large permit (2015, outside the 5-year period)
  // and an in-period small one. The panel's nearby list must show the small one and never the old one.
  const permitRegression = () => {
    const c = cells.find((x) => x.city === 'toronto' && x.name === 'South Parkdale')!;
    const lng = round((c.x0 + c.x1) / 2, 6);
    const lat = round((c.y0 + c.y1) / 2, 6);
    return [
      { PERMIT_NUM: 'TOLD1', ADDRESS: '1 Old Tower Rd', STREET_NAME: c.name, DWELLING_UNITS_CREATED: 900, ISSUED_DATE: '2015-06-15', lat, lng: round(lng + 0.001, 6) },
      { PERMIT_NUM: 'TNEW1', ADDRESS: '2 Small Infill Rd', STREET_NAME: c.name, DWELLING_UNITS_CREATED: 2, ISSUED_DATE: '2025-06-15', lat: round(lat + 0.001, 6), lng },
    ];
  };
  await out('tor_permits.csv', csv(cells.filter((c) => c.city === 'toronto').flatMap((c, ci) =>
    Array.from({ length: int(1, 4) }, (_, i) => { const [lng, lat] = randomPointIn(c); return { PERMIT_NUM: `T${ci}${i}`, ADDRESS: `${int(1, 999)} ${c.name.split(/[- ]/)[0]} St`, STREET_NAME: c.name, DWELLING_UNITS_CREATED: c.profile === 'downtown' ? int(80, 400) : int(1, 30), ISSUED_DATE: `${int(2021, 2025)}-06-15`, lat, lng }; })).concat(permitRegression())));
  await out('mis_permits.csv', csv(cells.filter((c) => c.city === 'mississauga').flatMap((c, ci) =>
    Array.from({ length: int(1, 3) }, (_, i) => { const [lng, lat] = randomPointIn(c); return { BP_NO: `M${ci}${i}`, ADDRESS: `${int(1, 999)} ${c.name.split(' ')[0]} Rd`, RES_UNITS: c.profile === 'downtown' ? int(100, 500) : int(1, 20), ISSUE_DATE: `${int(2021, 2025)}-03-01`, LATITUDE: lat, LONGITUDE: lng }; }))));
  await out('ised_broadband.csv', csv(cells.flatMap((c, ci) =>
    Array.from({ length: 2 }, (_, i) => { const [lng, lat] = randomPointIn(c); return { id: `bb_${ci}_${i}`, technology: i === 0 ? 'Fibre' : 'Cable', lat, lng, max_down_mbps: i === 0 ? 1000 : 500, meets_50_10: 1, year: 2025 }; }))));
  await out('tree_canopy.csv', csv(cells.map((c) => ({ area_id: c.unit === 'tor_nbhd' ? `tor_nbhd_${c.code}` : `mis_area_${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}`, canopy_pct: round(c.profile === 'suburban' ? between(25, 40) : c.profile === 'downtown' ? between(5, 14) : between(14, 28), 1), year: 2023 }))));

  // OpenStreetMap: Overpass JSON (nodes with tags; ways as geometry for highways and rail). A few detail tags for the
  // place card (D-183); constant, so the random sequence (and every other fixture) is unchanged.
  const MARKET_TAGS = { 'addr:housenumber': '100', 'addr:street': 'Fixture Street', opening_hours: 'Mo-Su 08:00-22:00', wheelchair: 'yes' };
  const LIBRARY_TAGS = { website: 'https://library.example.ca/', operator: 'Public Library (fixture)', opening_hours: 'Mo-Fr 09:00-20:30; Sa 09:00-17:00' };
  const osm: Record<string, unknown>[] = [];
  let oid = 1;
  const node = (lng: number, lat: number, tags: Record<string, string>) => osm.push({ type: 'node', id: oid++, lat, lon: lng, tags });
  for (const c of cells) {
    const k = c.profile === 'tiny' ? 1 : c.profile === 'downtown' ? 6 : 3;
    for (let i = 0; i < k; i++) node(...randomPointIn(c), { shop: i % 2 ? 'supermarket' : 'grocery', name: `${c.name} Market ${i + 1}`, ...(i === 0 ? MARKET_TAGS : {}) });
    for (let i = 0; i < k; i++) node(...randomPointIn(c), { amenity: 'pharmacy', name: `${c.name} Pharmacy ${i + 1}` });
    for (let i = 0; i < k + 1; i++) node(...randomPointIn(c), { amenity: i % 2 ? 'cafe' : 'restaurant', name: `${c.name} Café ${i + 1}` });
    if (c.profile !== 'tiny') node(...randomPointIn(c), { amenity: 'clinic', name: `${c.name} Walk-in Clinic` });
  }
  pick(null, 8).forEach((c) => node(...randomPointIn(c), { amenity: 'library', name: `${c.name} Library`, ...LIBRARY_TAGS }));
  pick(null, 6).forEach((c) => node(...randomPointIn(c), { leisure: 'sports_centre', name: `${c.name} Community Centre`, 'community_centre': 'yes' }));
  // Highways (402-series / QEW / Gardiner / DVP stand-ins) and on-ramps.
  const way = (coords: [number, number][], tags: Record<string, string>) => osm.push({ type: 'way', id: oid++, tags, geometry: coords.map(([lon, lat]) => ({ lat, lon })) });
  way([[-79.76, 43.60], [-79.56, 43.60], [-79.30, 43.645]], { highway: 'motorway', ref: '401', name: 'Highway 401 (fixture)' });
  way([[-79.76, 43.535], [-79.56, 43.57], [-79.30, 43.641]], { highway: 'motorway', ref: 'QEW', name: 'Queen Elizabeth Way (fixture)' });
  way([[-79.355, 43.64], [-79.355, 43.76]], { highway: 'motorway', ref: 'DVP', name: 'Don Valley Parkway (fixture)' });
  way([[-79.76, 43.585], [-79.56, 43.59], [-79.30, 43.70]], { railway: 'rail', name: 'Rail corridor (fixture)' });
  for (const [lng, lat] of [[-79.70, 43.60], [-79.62, 43.60], [-79.45, 43.616], [-79.36, 43.643], [-79.68, 43.548], [-79.355, 43.70], [-79.355, 43.74]] as [number, number][])
    node(lng, lat, { highway: 'motorway_junction', name: 'Interchange (fixture)' });
  await out('osm.json', JSON.stringify({ version: 0.6, generator: 'GTA Atlas fixtures', osm3s: { copyright: 'Fixture data shaped like OpenStreetMap Overpass output.' }, elements: osm }));

  // ---- Parks (polygons) ----------------------------------------------------
  await out('tor_parks.geojson', JSON.stringify(fc(cells.filter((c) => c.city === 'toronto' && c.profile !== 'tiny').map((c, i) => {
    const [lng, lat] = randomPointIn({ x0: c.x0 + 0.01, y0: c.y0 + 0.01, x1: c.x1 - 0.01, y1: c.y1 - 0.01 });
    const s = c.profile === 'suburban' ? 0.008 : c.profile === 'urban' ? 0.005 : 0.0025;
    return feature({ _id: i + 1, AREA_NAME: `${c.name} Park` }, polygon(rect(lng - s, lat - s / 1.4, lng + s, lat + s / 1.4)));
  }))));
  await out('mis_parks.geojson', JSON.stringify(fc(cells.filter((c) => c.city === 'mississauga').map((c, i) => {
    const [lng, lat] = randomPointIn({ x0: c.x0 + 0.01, y0: c.y0 + 0.01, x1: c.x1 - 0.01, y1: c.y1 - 0.01 });
    const s = c.profile === 'suburban' ? 0.007 : 0.004;
    return feature({ OBJECTID: i + 1, PARK_DESC: `${c.name} Park` }, polygon(rect(lng - s, lat - s / 1.4, lng + s, lat + s / 1.4)));
  }))));

  // ---- Overlays ------------------------------------------------------------
  await out('metrolinx_future.geojson', JSON.stringify(fc([
    feature({ id: 'ontario_line', name: 'Ontario Line (under construction)', status: 'construction' }, { type: 'LineString', coordinates: [[-79.33, 43.65], [-79.39, 43.65], [-79.42, 43.645]] }),
    feature({ id: 'hurontario_lrt', name: 'Hazel McCallion Line (under construction)', status: 'construction' }, { type: 'LineString', coordinates: [[-79.585, 43.525], [-79.64, 43.59], [-79.665, 43.635]] }),
  ])));
  // Pearson NEF 25+ (synthetic, around Malton) and Billy Bishop (downtown waterfront).
  await out('pearson_nef.geojson', JSON.stringify(fc([feature({ id: 'pearson_nef25', name: 'Pearson airport noise zone (NEF 25+)' }, polygon(rect(-79.605, 43.585, -79.56, 43.64)))])));
  await out('billy_bishop_nef.geojson', JSON.stringify(fc([feature({ id: 'ytz_nef25', name: 'Billy Bishop airport noise zone (NEF 25+)' }, polygon(rect(-79.41, 43.64, -79.39, 43.652)))])));
  // Flood plain: a river valley strip through east Toronto and east Mississauga (TRCA area).
  await out('trca_flood.geojson', JSON.stringify(fc([
    feature({ id: 'don_valley', name: 'Don River regulatory flood plain' }, polygon(rect(-79.362, 43.64, -79.352, 43.76))),
    feature({ id: 'etobicoke_creek', name: 'Etobicoke Creek regulatory flood plain' }, polygon(rect(-79.575, 43.52, -79.568, 43.64))),
  ])));
  // Coverage: TRCA covers Toronto and east Mississauga; west Mississauga (CVC) has no flood file loaded.
  await out('flood_coverage.geojson', JSON.stringify(fc([
    feature({ id: 'trca', name: 'TRCA flood mapping', authority: 'TRCA', available: 1 }, polygon(rect(-79.6, 43.5, -79.1, 43.9))),
    feature({ id: 'cvc', name: 'Credit Valley Conservation', authority: 'CVC', available: 0 }, polygon(rect(-79.8, 43.5, -79.6, 43.9))),
  ])));
  await out('cmhc_rents.geojson', JSON.stringify(fc([
    feature({ zone_id: 'T1', zone_name: 'Toronto Central', rent_avg: 2150, rent_bachelor: 1550, rent_1br: 1900, rent_2br: 2550, rent_3br: 3100, year: 2025 }, polygon(rect(-79.45, 43.64, -79.30, 43.72))),
    feature({ zone_id: 'T2', zone_name: 'Toronto West', rent_avg: 1890, rent_bachelor: 1400, rent_1br: 1700, rent_2br: 2200, rent_3br: 2700, year: 2025 }, polygon(rect(-79.50, 43.64, -79.45, 43.76))),
    feature({ zone_id: 'T3', zone_name: 'Toronto North', rent_avg: 1980, rent_bachelor: 1450, rent_1br: 1780, rent_2br: 2300, rent_3br: 2850, year: 2025 }, polygon(rect(-79.45, 43.72, -79.30, 43.76))),
    feature({ zone_id: 'M1', zone_name: 'Mississauga South', rent_avg: 1820, rent_bachelor: 1350, rent_1br: 1650, rent_2br: 2050, rent_3br: 2400, year: 2025 }, polygon(rect(-79.76, 43.52, -79.56, 43.58))),
    feature({ zone_id: 'M2', zone_name: 'Mississauga North', rent_avg: 1760, rent_bachelor: 1300, rent_1br: 1600, rent_2br: 1980, rent_3br: 2300, year: 2025 }, polygon(rect(-79.76, 43.58, -79.56, 43.64))),
  ])));

  // ---- Heat: surface temperature raster (°C), 0.002° cells over both cities --------
  const x0 = -79.77, y1 = 43.77, step = 0.002;
  const width = Math.round((-79.29 - x0) / step);
  const height = Math.round((y1 - 43.51) / step);
  const values = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const lng = x0 + (c + 0.5) * step;
      const lat = y1 - (r + 0.5) * step;
      const downtown = Math.exp(-(((lng + 79.39) / 0.05) ** 2 + ((lat - 43.65) / 0.03) ** 2));
      const cityCentre = Math.exp(-(((lng + 79.64) / 0.03) ** 2 + ((lat - 43.59) / 0.03) ** 2));
      const valley = Math.abs(lng + 79.357) < 0.006 ? -3 : 0;
      values[r * width + c] = 30 + 6 * downtown + 4 * cityCentre + valley + Math.sin(lng * 400) * 0.6 + Math.cos(lat * 300) * 0.6;
    }
  }
  const tif = await writeArrayBuffer(values, {
    width,
    height,
    ModelPixelScale: [step, step, 0],
    ModelTiepoint: [0, 0, 0, x0, y1, 0],
    GeographicTypeGeoKey: 4326,
    GTModelTypeGeoKey: 2,
    SampleFormat: [3],
    BitsPerSample: [32],
  });
  await out('landsat_lst.tif', new Uint8Array(tif));

  // Toronto former municipalities (D-158): Mimico-Queensway (the grid's only real Etobicoke neighbourhood) is
  // Etobicoke; every other fixture neighbourhood lies in the old City of Toronto.
  const tor = cells.filter((c) => c.city === 'toronto');
  const box = (c: Cell) => [rect(c.x0, c.y0, c.x1, c.y1)];
  await out('tor_districts.geojson', JSON.stringify({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { AREA_SHORT_CODE: '19', AREA_NAME: 'ETOBICOKE' }, geometry: { type: 'MultiPolygon', coordinates: tor.filter((c) => c.name === 'Mimico-Queensway').map(box) } },
      { type: 'Feature', properties: { AREA_SHORT_CODE: '04', AREA_NAME: 'TORONTO' }, geometry: { type: 'MultiPolygon', coordinates: tor.filter((c) => c.name !== 'Mimico-Queensway').map(box) } },
    ],
  }));

  // Ontario private schools (D-180), already joined and normalised as the live fetcher writes them. Own random
  // stream, so the fixtures above stay byte-identical. Every 4th school has no usable website.
  const pr = rng(20261206);
  const levels = ['elementary', 'secondary', 'elementary and secondary'];
  await out('on_private_schools.csv', csv(cells.filter((c) => c.profile !== 'tiny').flatMap((c, ci) =>
    Array.from({ length: 1 + (ci % 2) }, (_, i) => {
      const lng = round(c.x0 + 0.002 + (c.x1 - c.x0 - 0.004) * pr());
      const lat = round(c.y0 + 0.002 + (c.y1 - c.y0 - 0.004) * pr());
      const n = ci * 2 + i;
      const level = levels[n % 3]!;
      return {
        id: `88${String(n).padStart(4, '0')}-L5B1A1-${100 + n}`, name: `${c.name} ${['Montessori', 'Academy', 'Private School'][n % 3]}`, level,
        program: 'Site based only', ossd: level === 'elementary' ? 'no' : 'yes', address: `${100 + n} Fixture Ave`,
        city: c.city === 'toronto' ? 'Toronto' : 'Mississauga', postal_code: 'L5B 1A1',
        website: n % 4 === 3 ? '' : `https://private-school-${n}.example.ca/`, lat, lng,
      };
    }))));

  await out('README.md', `# Fixtures\n\nSynthetic extracts shaped like each real source (column names, GeoJSON properties), generated by\n\`pipeline/dev/make-fixtures.ts\`. The geography is a simplified grid with real neighbourhood names: it is test data,\nnot real values. Re-running the generator gives identical files.\n`);
  console.log(`fixtures written to ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
