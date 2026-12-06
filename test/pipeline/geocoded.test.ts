/** Ontario child care file → geocoded points (D-159): active sites in the chosen municipalities, cached lookups. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { geocodeRows, geocodedCsv, readChildcareXlsx, type AddressRow } from '../../pipeline/sources/geocoded.js';

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'geocoded-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const HEADER = ['Report Snapshot Date', 'Licensee Name', 'Program Type Desc', 'Region Display Name', 'CMSM DSSAB Name', 'Child Care Site Name', 'Licence Number', 'Program Option', 'Original Issue Date', 'Licence Status', 'Closure or Termination Date', 'Language of Service Desc', 'Street Number', 'Street Name', 'Street Type', 'City', 'Province', 'Postal Code'];
const site = (name: string, licence: string, status: string, num: string, street: string, type: string, city: string, postal: string) =>
  ['2026-10-31', 'Licensee', 'Child Care Centre', 'Central', 'Peel', name, licence, '', '2020-01-01', status, '', 'English', num, street, type, city, 'ON', postal];

describe('readChildcareXlsx', () => {
  it('keeps active sites in the listed municipalities and builds the street address', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Data');
    ws.addRow(['Licensed child care facilities']);
    ws.addRow(HEADER);
    ws.addRow(site('Sunny Days', 'L1', 'Active', '100', 'City Centre', 'Dr', 'Mississauga', 'L5B1M2'));
    ws.addRow(site('Closed Kids', 'L2', 'Revoked', '5', 'Main', 'St', 'Mississauga', 'L5B 1M2'));
    ws.addRow(site('Far Away', 'L3', 'Active', '5', 'Wade', 'Ave', 'Brantford', 'N3T 1W8'));
    ws.addRow(site('Bram Kids', 'L4', 'Active', '2', 'Queen', 'St', 'BRAMPTON', 'L6V 1A1'));
    const file = path.join(dir, 'cc.xlsx');
    await wb.xlsx.writeFile(file);
    const rows = await readChildcareXlsx(file, ['Mississauga', 'Brampton']);
    expect(rows).toEqual([
      { id: 'L1', name: 'Sunny Days', street: '100 City Centre Dr', city: 'Mississauga', postal: 'L5B 1M2', program: 'Child Care Centre' },
      { id: 'L4', name: 'Bram Kids', street: '2 Queen St', city: 'BRAMPTON', postal: 'L6V 1A1', program: 'Child Care Centre' },
    ]);
  });
});

describe('geocodeRows', () => {
  const opts = { url: 'http://geo.test/api', delayMs: 0, box: { min_lat: 43, max_lat: 45, min_lng: -81, max_lng: -78 } };
  const rows: AddressRow[] = [
    { id: 'L1', name: 'A', street: '100 City Centre Dr', city: 'Mississauga', postal: 'L5B 1M2', program: '' },
    { id: 'L2', name: 'B', street: '1 Nowhere Rd', city: 'Brampton', postal: 'L6V 1A1', program: '' },
    { id: 'L3', name: 'C', street: '9 Lost Ln', city: 'Brampton', postal: 'X0X 0X0', program: '' },
  ];
  it('uses the street address, falls back to the postal code, and caches every answer', async () => {
    const asked: string[] = [];
    const lookup = async (q: string) => {
      asked.push(q);
      if (q.startsWith('100 City Centre')) return { lat: 43.593, lng: -79.642 };
      if (q.startsWith('L6V 1A1')) return { lat: 43.686, lng: -79.76 };
      return null;
    };
    const cache = path.join(dir, 'cache.json');
    const out = await geocodeRows(rows, cache, opts, lookup);
    expect(out.map((r) => [r.id, r.precision, r.lat])).toEqual([['L1', 'address', 43.593], ['L2', 'postal_code', 43.686], ['L3', 'none', null]]);
    expect(asked).toHaveLength(5);
    // A second run asks nothing: hits and misses are both cached.
    const again: string[] = [];
    await geocodeRows(rows, cache, opts, async (q) => (again.push(q), null));
    expect(again).toEqual([]);
    expect(Object.keys(JSON.parse(await readFile(cache, 'utf8')))).toHaveLength(5);
    expect(geocodedCsv(out).split('\n')[0]).toBe('id,name,address,city,postal_code,program,precision,lat,lng');
  });
});
