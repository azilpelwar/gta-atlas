import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPipelineConfig } from '../../pipeline/config.js';
import { evalSpec, parseSource } from '../../pipeline/sources/parse.js';

const cfg = await loadPipelineConfig(path.resolve('config'));
const source = (id: string) => cfg.sources.find((s) => s.id === id)!;

describe('evalSpec', () => {
  it('reads a column, a sum and a share', () => {
    const row = { a: '10', b: '30', c: '' };
    expect(evalSpec(row, 'a')).toBe(10);
    expect(evalSpec(row, 'a + b')).toBe(40);
    expect(evalSpec(row, 'a / b * 100')).toBe(33.3); // shares are rounded to one decimal
    expect(evalSpec(row, 'c')).toBeNull();
  });
});

describe('StatCan census profile API (statcan_sdmx)', () => {
  it('groups rows by tract, keeps the configured CMAs and stores blanks as suppressed', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atlas-sdmx-'));
    const file = path.join(dir, 'ct.csv');
    const lines = [
      'DATAFLOW,FREQ,TIME_PERIOD,REF_AREA,GENDER,CHARACTERISTIC,STATISTIC,OBS_VALUE,ALT_GEO_CODE',
      'STC_CP:DF_CT,A,2021,X1,1,1,1,4210,5350576.93',
      'STC_CP:DF_CT,A,2021,X1,1,2,1,3900,5350576.93',
      'STC_CP:DF_CT,A,2021,X2,1,1,1,,5320009.01',
      'STC_CP:DF_CT,A,2021,X3,1,1,1,999,4620001.00', // Montréal: outside the configured CMAs
      'STC_CP:DF_CT,A,2021,X4,1,1,1,5,not-a-tract',
    ];
    await writeFile(file, lines.join('\n') + '\n');
    const p = await parseSource({ ...source('statcan_ct'), census_keys: { pop_total: '1' } }, file);
    const pop = p.census.filter((r) => r.key === 'pop_total');
    expect(pop).toContainEqual({ unit: 'ct_area', code: '5350576.93', key: 'pop_total', value: 4210, suppressed: false });
    expect(pop).toContainEqual({ unit: 'ct', code: '5350576.93', key: 'pop_total', value: 4210, suppressed: false });
    expect(pop).toContainEqual({ unit: 'ct_area', code: '5320009.01', key: 'pop_total', value: null, suppressed: true });
    expect(pop.some((r) => r.code.startsWith('462'))).toBe(false);
    expect(p.invalid).toBe(1);
  });

  it('reads ethnic or cultural origins as a share of all residents in private households (D-175)', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atlas-sdmx-'));
    const file = path.join(dir, 'ct.csv');
    const lines = [
      'DATAFLOW,FREQ,TIME_PERIOD,REF_AREA,GENDER,CHARACTERISTIC,STATISTIC,OBS_VALUE,ALT_GEO_CODE',
      'STC_CP:DF_CT,A,2021,X1,1,1684,1,5000,5350528.03',
      'STC_CP:DF_CT,A,2021,X1,1,1693,1,1800,5350528.03',
      'STC_CP:DF_CT,A,2021,X1,1,1717,1,,5350528.03',
    ];
    await writeFile(file, lines.join('\n') + '\n');
    const p = await parseSource(source('statcan_ct'), file);
    const ct = p.census.filter((r) => r.unit === 'ct' && r.code === '5350528.03');
    expect(ct).toContainEqual({ unit: 'ct', code: '5350528.03', key: 'origin_total', value: 5000, suppressed: false });
    expect(ct).toContainEqual({ unit: 'ct', code: '5350528.03', key: 'origin:Indian (India)', value: 1800, suppressed: false });
    expect(ct).toContainEqual({ unit: 'ct', code: '5350528.03', key: 'origin:Punjabi', value: null, suppressed: true });
  });
});

describe('Ethnic or cultural origins in every census source (D-175)', () => {
  // Toronto reads the origin rows of its workbook (`dynamic.origin` in config/toronto-profile.yaml).
  it.each(['mis_census', 'statcan_ct'])('%s maps origins and their total', (id) => {
    const keys = Object.keys(source(id).census_keys ?? {});
    expect(keys).toContain('origin_total');
    expect(keys.filter((k) => k.startsWith('origin:')).length).toBeGreaterThanOrEqual(20);
  });
});

describe('Toronto development applications (P2-5)', () => {
  it('keeps active applications from the last 5 years, projects MTM coordinates, and never reads staff contacts', async () => {
    const p = await parseSource(source('tor_devapps'), path.resolve(source('tor_devapps').fixture!));
    // 35 fixture rows: 4 closed, 3 more submitted in 2015.
    expect(p.pois).toHaveLength(28);
    expect(p.pointSrid).toBe(2019);
    for (const poi of p.pois) {
      expect(poi.type).toBe('dev_app');
      expect(poi.attrs.status).not.toBe('Closed');
      expect(JSON.stringify(poi.attrs)).not.toMatch(/planner@|416-000|Fixture Planner/);
    }
  });

  it('reads a file whose header ends in CRLF and whose rows end in LF (the City datastore dump)', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'atlas-crlf-'));
    const file = path.join(dir, 'da.csv');
    const text = (await readFile(path.resolve(source('tor_devapps').fixture!), 'utf8')).replace(/\r\n/g, '\n');
    const nl = text.indexOf('\n');
    await writeFile(file, `${text.slice(0, nl)}\r\n${text.slice(nl + 1)}`);
    expect((await parseSource(source('tor_devapps'), file)).pois).toHaveLength(28);
  });
});
