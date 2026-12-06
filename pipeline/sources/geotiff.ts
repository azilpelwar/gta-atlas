/** Surface temperature raster (°C, EPSG:4326) → grid cells. Cells with no data are dropped. */
import { readFile } from 'node:fs/promises';
import { fromArrayBuffer } from 'geotiff';
import type { GridRow } from './parse.js';

export async function parseGeotiffGrid(file: string, maxCells = 400_000): Promise<GridRow[]> {
  const buf = await readFile(file);
  const tiff = await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const image = await tiff.getImage();
  const [x0, , , y1] = image.getBoundingBox();
  const [sx, sy] = image.getResolution();
  const width = image.getWidth();
  const height = image.getHeight();
  if (width * height > maxCells) throw new Error(`raster too large (${width}×${height}); resample to ≤ ${maxCells} cells first`);
  const noData = image.getGDALNoData();
  const [band] = (await image.readRasters({ samples: [0] })) as unknown as ArrayLike<number>[];
  if (!band) throw new Error('raster has no band');
  const dx = Math.abs(sx!);
  const dy = Math.abs(sy!);
  const rows: GridRow[] = [];
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const v = band[r * width + c]!;
      if (!Number.isFinite(v) || (noData !== null && v === noData) || v < -50 || v > 80) continue;
      const gx0 = x0! + c * dx;
      const gy1 = y1! - r * dy;
      rows.push({ x0: gx0, y0: gy1 - dy, x1: gx0 + dx, y1: gy1, value: Math.round(v * 100) / 100 });
    }
  }
  return rows;
}
