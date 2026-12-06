/**
 * Minimal PMTiles v3 writer (https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md).
 * Tiles are added as already-gzipped MVT; identical tiles are stored once. Output is deterministic for the same
 * input (no timestamps), which keeps pipeline runs reproducible (AC-20).
 */
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { zxyToTileId } from 'pmtiles';

export { zxyToTileId };

interface Entry {
  tileId: number;
  offset: number;
  length: number;
  runLength: number;
}

function writeVarint(buf: number[], value: number): void {
  let v = value;
  while (v >= 0x80) {
    buf.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  buf.push(v);
}

function serializeDirectory(entries: Entry[]): Buffer {
  const out: number[] = [];
  writeVarint(out, entries.length);
  let last = 0;
  for (const e of entries) {
    writeVarint(out, e.tileId - last);
    last = e.tileId;
  }
  for (const e of entries) writeVarint(out, e.runLength);
  for (const e of entries) writeVarint(out, e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    if (i > 0 && prev && e.offset === prev.offset + prev.length) writeVarint(out, 0);
    else writeVarint(out, e.offset + 1);
  });
  return gzipSync(Buffer.from(out), { level: 9 });
}

export interface PmtilesMeta {
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  center: [number, number, number];
  metadata: Record<string, unknown>;
}

export class PmtilesWriter {
  private tiles = new Map<number, Buffer>(); // tileId -> gzipped tile

  addTile(z: number, x: number, y: number, gzippedMvt: Buffer): void {
    this.tiles.set(zxyToTileId(z, x, y), gzippedMvt);
  }

  get size(): number {
    return this.tiles.size;
  }

  finish(meta: PmtilesMeta): Buffer {
    const ids = [...this.tiles.keys()].sort((a, b) => a - b);
    const data: Buffer[] = [];
    const byHash = new Map<string, { offset: number; length: number }>();
    const entries: Entry[] = [];
    let offset = 0;
    for (const id of ids) {
      const tile = this.tiles.get(id)!;
      const h = createHash('sha256').update(tile).digest('hex');
      let loc = byHash.get(h);
      if (!loc) {
        loc = { offset, length: tile.length };
        byHash.set(h, loc);
        data.push(tile);
        offset += tile.length;
      }
      const last = entries.at(-1);
      if (last && last.tileId + last.runLength === id && last.offset === loc.offset && last.length === loc.length) last.runLength++;
      else entries.push({ tileId: id, offset: loc.offset, length: loc.length, runLength: 1 });
    }

    // Root directory must fit in the first 16 KiB with the header; otherwise split into leaf directories.
    let root = serializeDirectory(entries);
    let leaves = Buffer.alloc(0);
    if (127 + root.length > 16384) {
      for (let leafSize = 4096; ; leafSize *= 2) {
        const rootEntries: Entry[] = [];
        const leafBufs: Buffer[] = [];
        let leafOffset = 0;
        for (let i = 0; i < entries.length; i += leafSize) {
          const chunk = entries.slice(i, i + leafSize);
          const buf = serializeDirectory(chunk);
          rootEntries.push({ tileId: chunk[0]!.tileId, offset: leafOffset, length: buf.length, runLength: 0 });
          leafBufs.push(buf);
          leafOffset += buf.length;
        }
        root = serializeDirectory(rootEntries);
        leaves = Buffer.concat(leafBufs);
        if (127 + root.length <= 16384) break;
      }
    }
    const metadata = gzipSync(Buffer.from(JSON.stringify(meta.metadata)), { level: 9 });
    const tileData = Buffer.concat(data);

    const header = Buffer.alloc(127);
    header.write('PMTiles', 0, 'ascii');
    header.writeUInt8(3, 7);
    const rootOffset = 127;
    const metaOffset = rootOffset + root.length;
    const leafOffset = metaOffset + metadata.length;
    const dataOffset = leafOffset + leaves.length;
    const u64 = (pos: number, v: number) => header.writeBigUInt64LE(BigInt(v), pos);
    u64(8, rootOffset);
    u64(16, root.length);
    u64(24, metaOffset);
    u64(32, metadata.length);
    u64(40, leafOffset);
    u64(48, leaves.length);
    u64(56, dataOffset);
    u64(64, tileData.length);
    u64(72, ids.length);
    u64(80, entries.length);
    u64(88, data.length);
    header.writeUInt8(1, 96); // clustered
    header.writeUInt8(2, 97); // internal compression: gzip
    header.writeUInt8(2, 98); // tile compression: gzip
    header.writeUInt8(1, 99); // tile type: MVT
    header.writeUInt8(meta.minZoom, 100);
    header.writeUInt8(meta.maxZoom, 101);
    const e7 = (v: number) => Math.round(v * 1e7);
    header.writeInt32LE(e7(meta.bounds[0]), 102);
    header.writeInt32LE(e7(meta.bounds[1]), 106);
    header.writeInt32LE(e7(meta.bounds[2]), 110);
    header.writeInt32LE(e7(meta.bounds[3]), 114);
    header.writeUInt8(meta.center[2], 118);
    header.writeInt32LE(e7(meta.center[0]), 119);
    header.writeInt32LE(e7(meta.center[1]), 123);
    return Buffer.concat([header, root, metadata, leaves, tileData]);
  }
}
