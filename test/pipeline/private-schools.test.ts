import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeWebsite, privateSchoolRows, privateSchoolsCsv } from '../../pipeline/sources/private-schools.js';
import { readCsv, readTable } from '../../pipeline/sources/parse.js';
import { discoverCkan } from '../../pipeline/fetch.js';
import { silentLogger } from '../../pipeline/util.js';

const BOX = { min_lat: 43.3, max_lat: 44.6, min_lng: -80.3, max_lng: -78.4 };
// Shaped like Ontario's Private School Location List (header quirks included: trailing space, mixed case cities).
const loc = (o: Record<string, string>) => ({
  'NOI Year': '2025-2026', 'School Main Location Flag': 'T', 'School Number': '880655', 'School Name': 'A R S Armenian Private School',
  'School Level Code': '3', 'School Level': 'Elem/Sec', 'School Special Condition Type Code': '0', 'School Special Condition Type ': 'Not applicable',
  Latitude: '43.771569999999997', Longitude: '-79.332679999999996', 'Address Type': 'PHYSICAL LOCATION', Suite: '', 'PO Box': '',
  'Street Number': '211', 'Street Number Suffix': '', 'Street Name': 'Consumers Road', 'Street Type': '', 'Rural Route Number': '',
  City: 'North York', 'Postal Code': 'M2J4G8', Province: 'ON', 'Program Type': 'Site based only', ...o,
});
const contact = (o: Record<string, string>) => ({
  'School Name': 'A R S Armenian Private School', 'School Number': '880655',
  'OSSD Credits Offered': 'Offers credits toward the Ontario Secondary School Diploma (OSSD)', 'School Website': 'www.arsarmenianschool.ca', ...o,
});

describe('Ontario private schools (D-180)', () => {
  it('joins the site list to the contact list by School Number and normalises fields', () => {
    const rows = privateSchoolRows([loc({})], [contact({})], BOX);
    expect(rows).toEqual([{
      id: '880655-M2J4G8-211', name: 'A R S Armenian Private School', level: 'elementary and secondary', program: 'Site based only', ossd: 'yes',
      address: '211 Consumers Road', city: 'North York', postal_code: 'M2J 4G8', website: 'https://www.arsarmenianschool.ca/', lat: 43.77157, lng: -79.33268,
    }]);
  });

  it('drops online-only and summer-only schools, and sites outside the GTA box', () => {
    const rows = privateSchoolRows([
      loc({ 'School Number': '1', 'Program Type': 'Online Only' }),
      loc({ 'School Number': '2', 'School Special Condition Type ': 'Summer' }),
      loc({ 'School Number': '3', Latitude: '45.42', Longitude: '-75.69' }),
      loc({ 'School Number': '4', 'Program Type': 'Online/Site Based', 'School Special Condition Type ': 'All Year Round' }),
    ], [], BOX);
    expect(rows.map((r) => r.id)).toEqual(['4-M2J4G8-211']);
  });

  it('keeps each site of a school with several locations, once', () => {
    const rows = privateSchoolRows([
      loc({}),
      loc({ 'School Main Location Flag': 'F', 'Street Number': '5', 'Street Name': 'Second', 'Street Type': 'St', Suite: '2', 'Postal Code': 'M1L 0H2' }),
      loc({}),
    ], [contact({})], BOX);
    expect(rows.map((r) => [r.id, r.address])).toEqual([['880655-M1L0H2-5', '2-5 Second St'], ['880655-M2J4G8-211', '211 Consumers Road']]);
    expect(rows.every((r) => r.website === 'https://www.arsarmenianschool.ca/')).toBe(true);
  });

  it('leaves website and OSSD empty when the school has no contact row', () => {
    const [r] = privateSchoolRows([loc({ 'School Level': 'Elementary' })], [], BOX);
    expect(r).toMatchObject({ level: 'elementary', website: '', ossd: '' });
  });

  it('accepts only plain web addresses as websites', () => {
    expect(normalizeWebsite('http://school.ca/about')).toBe('http://school.ca/about');
    expect(normalizeWebsite(' https://School.ca ')).toBe('https://school.ca/');
    for (const bad of ['', 'N/A', 'info@school.ca', 'javascript:alert(1)', 'https://user:pw@school.ca', 'https://school.ca:8443', 'school', 'ftp://school.ca', 'https://1.2.3.4']) {
      expect(normalizeWebsite(bad), bad).toBe('');
    }
  });

  it('writes a CSV that reads back with the same values', () => {
    const rows = privateSchoolRows([loc({ 'School Name': 'St. "Quoted", School' })], [contact({})], BOX);
    const back = readCsv(privateSchoolsCsv(rows));
    expect(back[0]).toMatchObject({ name: 'St. "Quoted", School', website: 'https://www.arsarmenianschool.ca/', lat: '43.77157' });
  });

  it('reads a Windows-1252 contact CSV without mangling accents', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'psch-'));
    const file = path.join(dir, 'contacts.csv');
    await writeFile(file, Buffer.from('School Name,School Number\r\nÉcole Montréal,1\r\n', 'latin1'));
    expect(await readTable(file)).toEqual([{ 'School Name': 'École Montréal', 'School Number': '1' }]);
    expect((await readFile(file))[0]).toBe(0x53);
  });

  it('picks the English contact CSV, not the French one named …_fr84.csv or the international list', async () => {
    const base = 'https://data.ontario.ca/dataset/x/resource';
    const resources = [
      { name: 'Private school contact information', format: 'CSV', url: `${base}/1/download/private_school_contact_information_fr84.csv`, last_modified: '2026-12-01T10:00:00' },
      { name: 'Private school contact information', format: 'CSV', url: `${base}/2/download/private_school_contact_information_eng97.csv`, last_modified: '2026-12-01T09:00:00' },
      { name: 'International Private Schools', format: 'CSV', url: `${base}/3/download/international_private_schools_eng.csv`, last_modified: '2026-12-02T09:00:00' },
    ];
    const fetchImpl = (async () => new Response(JSON.stringify({ result: { resources } }), { status: 200 })) as unknown as typeof fetch;
    const ctx = { mode: 'live' as const, rawDir: '.', repoDir: '.', contactEmail: '', timeoutMs: 1000, stamp: '20261206', log: silentLogger, fetchImpl };
    expect(await discoverCkan('discover:ckan:https://data.ontario.ca/api/3/action/package_show?id=p', ctx, 'p', /^private school contact information$/i))
      .toBe(`${base}/2/download/private_school_contact_information_eng97.csv`);
  });
});
