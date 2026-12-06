/**
 * City of Toronto Neighbourhood Profiles (2021, 158 model): one row per census characteristic, one column per
 * neighbourhood. Row labels are mapped to census keys by config/toronto-profile.yaml.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { parse } from 'yaml';
import type { CensusRow } from './parse.js';
import { parseSourceNumber } from '../util.js';

interface ProfileMap {
  code_row_label: string;
  rows: Record<string, string | string[]>;
  dynamic: Record<string, { section_start: string; section_end: string; prefix: string }>;
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'result' in (v as object)) return String((v as { result: unknown }).result ?? '');
  if (typeof v === 'object' && 'richText' in (v as object)) return (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
  return String(v);
}

export async function parseProfileXlsx(file: string, unit: string, mapFile = path.resolve('config/toronto-profile.yaml')): Promise<CensusRow[]> {
  const map = parse(await readFile(mapFile, 'utf8')) as ProfileMap;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('workbook has no sheets');

  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = row.values as ExcelJS.CellValue[];
    grid.push(vals.slice(1).map(cellText));
  });
  const labelOf = (r: string[]) => (r[0] ?? '').trim();
  const codeRow = grid.find((r) => labelOf(r).toLowerCase() === map.code_row_label.toLowerCase());
  if (!codeRow) throw new Error(`row "${map.code_row_label}" not found`);
  const codes = codeRow.slice(1).map((c) => c.trim().padStart(3, '0'));

  const out: CensusRow[] = [];
  const emit = (key: string, row: string[]) => {
    codes.forEach((code, i) => {
      if (!/^\d{3}$/.test(code)) return;
      const n = parseSourceNumber(row[i + 1]);
      out.push({ unit, code, key, value: n.value, suppressed: n.suppressed });
    });
  };
  // Labels repeat in the profile (e.g. "English" under several sections), so the first match after any
  // section anchor wins: rows map to "Anchor > Label" when written with " > ".
  const findRow = (spec: string): string[] | undefined => {
    const parts = spec.split(' > ').map((s) => s.trim().toLowerCase());
    let start = 0;
    for (let p = 0; p < parts.length - 1; p++) {
      const idx = grid.findIndex((r, i) => i >= start && labelOf(r).toLowerCase() === parts[p]);
      if (idx < 0) return undefined;
      start = idx + 1;
    }
    return grid.find((r, i) => i >= start && labelOf(r).toLowerCase() === parts.at(-1));
  };
  for (const [key, spec] of Object.entries(map.rows)) {
    const specs = Array.isArray(spec) ? spec : [spec];
    const rows = specs.map(findRow).filter((r): r is string[] => !!r);
    if (rows.length === 0) continue;
    if (rows.length === 1) emit(key, rows[0]!);
    else {
      // Several rows summed into one key (e.g. age bands).
      const summed = [rows[0]![0] ?? '', ...codes.map((_, i) => String(rows.reduce((s, r) => s + (parseSourceNumber(r[i + 1]).value ?? 0), 0)))];
      emit(key, summed);
    }
  }
  for (const [prefix, d] of Object.entries(map.dynamic ?? {})) {
    const s = grid.findIndex((r) => labelOf(r).toLowerCase() === d.section_start.toLowerCase());
    const e = grid.findIndex((r, i) => i > s && labelOf(r).toLowerCase() === d.section_end.toLowerCase());
    if (s < 0 || e < 0) continue;
    for (const r of grid.slice(s + 1, e)) {
      const label = labelOf(r);
      if (!label || /^total|n\.i\.e|multiple responses|single responses|languages$|^not a visible minority/i.test(label)) continue;
      emit(`${prefix}:${label}`, r);
    }
  }
  return out;
}
