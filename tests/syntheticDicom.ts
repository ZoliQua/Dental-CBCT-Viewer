/**
 * Synthetic test data for the ZIP import: minimal CT DICOM slices and a tiny
 * ZIP writer. Shared by zipArchive.test.ts and the e2e smoke test.
 *
 * The slices are a geometric phantom (no patient data), 16-bit signed:
 * uncompressed by default, or RLE / JPEG-LS / JPEG 2000 — enough for
 * dicom-parser and Cornerstone to build a real volume. The ZIP writer can produce stored and
 * deflated entries, and the malformed variants the reader must refuse.
 */

import { deflateRawSync } from 'node:zlib';

// CRC-32 by hand (zlib.crc32 needs Node ≥ 20.15; the project supports 20.19).
// The reader does not check it, but a well-formed archive carries it.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();
const LONG_VR = new Set(['OB', 'OW', 'OF', 'SQ', 'UT', 'UN']);

function element(group: number, elem: number, vr: string, value: string | number | Uint8Array): Uint8Array {
  let v: Uint8Array;
  if (value instanceof Uint8Array) v = value;
  else if (vr === 'US') v = new Uint8Array(new Uint16Array([value as number]).buffer);
  else if (vr === 'UL') v = new Uint8Array(new Uint32Array([value as number]).buffer);
  else v = enc.encode(String(value));
  if (v.length % 2) {
    const padded = new Uint8Array(v.length + 1);
    padded.set(v);
    padded[v.length] = vr === 'UI' || vr === 'OB' || vr === 'OW' ? 0 : 0x20;
    v = padded;
  }
  const long = LONG_VR.has(vr);
  const h = new DataView(new ArrayBuffer(long ? 12 : 8));
  h.setUint16(0, group, true);
  h.setUint16(2, elem, true);
  h.setUint8(4, vr.charCodeAt(0));
  h.setUint8(5, vr.charCodeAt(1));
  if (long) h.setUint32(8, v.length, true);
  else h.setUint16(6, v.length, true);
  return concat([new Uint8Array(h.buffer), v]);
}

export function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export interface PhantomOptions {
  slices: number;
  size: number;
  spacing?: number;
  /** Pixel data as stored. Default: uncompressed (Explicit VR Little Endian). */
  encoding?: PhantomEncoding;
  /** (0008,0005), e.g. 'ISO_IR 192' or a non-standard label such as 'utf-8'. */
  charset?: string;
  /** Raw bytes of (0008,103E), already in the `charset` encoding. */
  seriesDescription?: Uint8Array;
}

/**
 * A compressed transfer syntax: its UID and an encoder of one 16-bit signed
 * frame. `rleEncoding` is built in; JPEG-LS and JPEG 2000 come from
 * `codecEncodings()` (Node only, Cornerstone's own WASM codecs).
 */
export interface PhantomEncoding {
  transferSyntax: string;
  encode(px: Int16Array, size: number): Uint8Array;
}

/**
 * The phantom's pixel values: a 1500 HU disc in -1000 HU air, plus a small
 * slice-dependent texture so that a codec that drops or shifts bits shows.
 */
export function phantomPixels(size: number, k: number): Int16Array {
  const px = new Int16Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++)
      px[i + j * size] = (Math.hypot(i - size / 2, j - size / 2) < size / 4 ? 1500 : -1000) + ((i * 7 + j * 3 + k * 11) % 37);
  return px;
}

/** (7FE0,0010) as encapsulated pixel data: empty offset table, one fragment. */
function encapsulated(frame: Uint8Array): Uint8Array {
  const even = frame.length % 2 ? concat([frame, new Uint8Array(1)]) : frame;
  const tag = (g: number, e: number, len: number) => {
    const h = new DataView(new ArrayBuffer(8));
    h.setUint16(0, g, true); h.setUint16(2, e, true); h.setUint32(4, len, true);
    return new Uint8Array(h.buffer);
  };
  const head = new DataView(new ArrayBuffer(12));
  head.setUint16(0, 0x7fe0, true); head.setUint16(2, 0x10, true);
  head.setUint8(4, 0x4f); head.setUint8(5, 0x42); // OB
  head.setUint32(8, 0xffffffff, true);
  return concat([
    new Uint8Array(head.buffer),
    tag(0xfffe, 0xe000, 0),
    tag(0xfffe, 0xe000, even.length), even,
    tag(0xfffe, 0xe0dd, 0),
  ]);
}

/** PackBits, as DICOM RLE uses it (PS3.5 G.3.1), padded to an even length. */
function packBits(src: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < src.length) {
    let run = 1;
    while (i + run < src.length && run < 128 && src[i + run] === src[i]) run++;
    if (run > 1) { out.push(257 - run, src[i]); i += run; continue; }
    let lit = 1;
    while (i + lit < src.length && lit < 128 && !(i + lit + 1 < src.length && src[i + lit] === src[i + lit + 1])) lit++;
    out.push(lit - 1);
    for (let n = 0; n < lit; n++) out.push(src[i + n]);
    i += lit;
  }
  if (out.length % 2) out.push(0x80); // no-op byte
  return new Uint8Array(out);
}

/** RLE Lossless: one segment of high bytes, one of low bytes. */
export const rleEncoding: PhantomEncoding = {
  transferSyntax: '1.2.840.10008.1.2.5',
  encode(px) {
    const bytes = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
    const hi = new Uint8Array(px.length), lo = new Uint8Array(px.length);
    for (let n = 0; n < px.length; n++) { lo[n] = bytes[2 * n]; hi[n] = bytes[2 * n + 1]; }
    const s1 = packBits(hi), s2 = packBits(lo);
    const header = new DataView(new ArrayBuffer(64));
    header.setUint32(0, 2, true);
    header.setUint32(4, 64, true);
    header.setUint32(8, 64 + s1.length, true);
    return concat([new Uint8Array(header.buffer), s1, s2]);
  },
};

/** One CT slice per index, same study / series, positions 1 slice apart. */
export function phantomSlices({ slices, size, spacing = 0.5, encoding, charset, seriesDescription }: PhantomOptions): Uint8Array[] {
  const study = '2.25.1001', series = '2.25.1002', frame = '2.25.1003';
  const ct = '1.2.840.10008.5.1.4.1.1.2';
  const out: Uint8Array[] = [];
  for (let k = 0; k < slices; k++) {
    const sop = `2.25.2${String(k).padStart(4, '0')}`;
    const meta = concat([
      element(2, 1, 'OB', new Uint8Array([0, 1])),
      element(2, 2, 'UI', ct),
      element(2, 3, 'UI', sop),
      element(2, 0x10, 'UI', encoding?.transferSyntax ?? '1.2.840.10008.1.2.1'),
    ]);
    const px = encoding ? phantomPixels(size, k) : plainDisc(size);
    out.push(concat([
      new Uint8Array(128), enc.encode('DICM'),
      element(2, 0, 'UL', meta.length), meta,
      ...(charset ? [element(8, 5, 'CS', charset)] : []),
      element(8, 0x16, 'UI', ct), element(8, 0x18, 'UI', sop),
      element(8, 0x60, 'CS', 'CT'),
      ...(seriesDescription ? [element(8, 0x103e, 'LO', seriesDescription)] : []),
      element(0x10, 0x10, 'PN', 'PHANTOM^SYNTHETIC'),
      element(0x18, 0x50, 'DS', String(spacing)),
      element(0x20, 0x0d, 'UI', study), element(0x20, 0x0e, 'UI', series),
      element(0x20, 0x13, 'IS', String(k + 1)),
      element(0x20, 0x32, 'DS', `0\\0\\${(k * spacing).toFixed(2)}`),
      element(0x20, 0x37, 'DS', '1\\0\\0\\0\\1\\0'),
      element(0x20, 0x52, 'UI', frame),
      element(0x28, 2, 'US', 1), element(0x28, 4, 'CS', 'MONOCHROME2'),
      element(0x28, 0x10, 'US', size), element(0x28, 0x11, 'US', size),
      element(0x28, 0x30, 'DS', `${spacing}\\${spacing}`),
      element(0x28, 0x100, 'US', 16), element(0x28, 0x101, 'US', 16),
      element(0x28, 0x102, 'US', 15), element(0x28, 0x103, 'US', 1),
      element(0x28, 0x1052, 'DS', '0'), element(0x28, 0x1053, 'DS', '1'),
      encoding ? encapsulated(encoding.encode(px, size)) : element(0x7fe0, 0x10, 'OW', new Uint8Array(px.buffer)),
    ]));
  }
  return out;
}

function plainDisc(size: number): Int16Array {
  const px = new Int16Array(size * size);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++)
      px[i + j * size] = Math.hypot(i - size / 2, j - size / 2) < size / 4 ? 1500 : -1000;
  return px;
}

export interface ZipItem {
  name: string;
  data: Uint8Array;
  method?: 0 | 8 | 12;
  /** Lie about the uncompressed size (a "zip bomb" declares less than it inflates to). */
  declaredSize?: number;
  encrypted?: boolean;
  /** Bytes of extra field in the local header only (exercises offset handling). */
  localExtra?: number;
}

/** A classic (non-ZIP64) archive. `comment` and `zip64Locator` for edge cases. */
export function makeZip(items: ZipItem[], opts: { comment?: string; zip64Locator?: boolean } = {}): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const it of items) {
    const method = it.method ?? 0;
    const body = method === 8 ? new Uint8Array(deflateRawSync(it.data)) : it.data;
    const name = enc.encode(it.name);
    const extra = new Uint8Array(it.localExtra ?? 0);
    const crc = crc32(it.data);
    const flags = (it.encrypted ? 1 : 0) | 0x800;
    const size = it.declaredSize ?? it.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, flags, true);
    lh.setUint16(8, method, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, extra.length, true);
    const local = concat([new Uint8Array(lh.buffer), name, extra, body]);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint16(8, flags, true); ch.setUint16(10, method, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    centrals.push(concat([new Uint8Array(ch.buffer), name]));
    locals.push(local);
    offset += local.length;
  }
  const dir = concat(centrals);
  const comment = enc.encode(opts.comment ?? '');
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, items.length, true); eocd.setUint16(10, items.length, true);
  eocd.setUint32(12, dir.length, true); eocd.setUint32(16, offset, true);
  eocd.setUint16(20, comment.length, true);
  const locator = new Uint8Array(20);
  if (opts.zip64Locator) new DataView(locator.buffer).setUint32(0, 0x07064b50, true);
  return concat([...locals, dir, ...(opts.zip64Locator ? [locator] : []), new Uint8Array(eocd.buffer), comment]);
}
