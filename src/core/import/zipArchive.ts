/**
 * ZIP archives of DICOM slices.
 *
 * Some scanners export a CBCT as a single ZIP of per-slice DICOM files rather
 * than a folder — Vatech's `DCM_FILE.CT`, for instance, is a plain ZIP of
 * several hundred CT Image Storage slices (JPEG Lossless, 16-bit signed).
 * Users also zip a study folder to move it around. This module unpacks such
 * archives into ordinary `File`s, so they go through the exact same DICOM
 * pipeline as a folder of `.dcm` files.
 *
 * Why a small reader of our own instead of a ZIP library: it needs no new
 * dependency, it never holds the whole archive in memory, and it does not
 * block the UI thread.
 *  - The archive is detected by its signature, not its extension (`.zip`,
 *    `.CT`, anything).
 *  - Only the central directory (at the end of the file) is read eagerly.
 *  - A stored entry (method 0, what Vatech writes) becomes a `Blob.slice` of
 *    the archive: no copy at all.
 *  - A deflated entry (method 8) is inflated with the browser's own
 *    `DecompressionStream('deflate-raw')` (as `gzip.ts` already does), off the
 *    main thread, against a byte budget.
 *
 * Out of scope (reported, never guessed at): ZIP64, encryption, and
 * compression methods other than stored / deflate.
 */

/** Hard caps, like the plan / mesh import caps: a hostile or corrupt archive must not exhaust memory. */
export const ZIP_LIMITS = {
  /** Sum of the uncompressed sizes of the entries we extract. */
  maxTotalBytes: 2 * 1024 ** 3,
  /** Entries in the central directory. A CBCT has a few hundred to a few thousand slices. */
  maxEntries: 20_000,
};

const SIG_LOCAL = 0x04034b50; // "PK\x03\x04"
const SIG_CENTRAL = 0x02014b50; // "PK\x01\x02"
const SIG_EOCD = 0x06054b50; // "PK\x05\x06"
const SIG_EOCD64_LOCATOR = 0x07064b50;
const EOCD_MIN = 22;
const MAX_COMMENT = 0xffff;

export interface ZipEntry {
  /** Full path inside the archive ("CT/CT0001.dcm"). */
  name: string;
  /** 0 = stored, 8 = deflate. */
  method: number;
  /** General-purpose flags (bit 0 = encrypted, bit 11 = UTF-8 name). */
  flags: number;
  compressedSize: number;
  size: number;
  /** Offset of the entry's local header in the archive. */
  localHeaderOffset: number;
}

const u16 = (v: DataView, o: number) => v.getUint16(o, true);
const u32 = (v: DataView, o: number) => v.getUint32(o, true);

/** True when the bytes start with a ZIP local file header ("PK\x03\x04"). */
export function isZipSignature(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

/** True when the file is a ZIP archive, whatever its extension. Reads 4 bytes. */
export async function isZipFile(file: Blob): Promise<boolean> {
  if (file.size < EOCD_MIN) return false;
  return isZipSignature(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
}

/**
 * Parse the central directory. `tail` is the end of the archive (it must
 * contain the End Of Central Directory record) and `readAt` fetches any other
 * range — so the caller decides how much of a large archive is in memory.
 */
export async function readZipDirectory(
  size: number,
  readAt: (start: number, end: number) => Promise<Uint8Array>,
  limits = ZIP_LIMITS,
): Promise<ZipEntry[]> {
  // The EOCD record is the last thing in the file, followed only by an
  // optional comment (≤ 64 KiB): scan backwards for its signature.
  const tailStart = Math.max(0, size - (EOCD_MIN + MAX_COMMENT));
  const tail = await readAt(tailStart, size);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - EOCD_MIN; i >= 0; i--) {
    if (u32(tv, i) === SIG_EOCD) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a ZIP archive (no end of central directory)');
  if (eocd >= 20 && u32(tv, eocd - 20) === SIG_EOCD64_LOCATOR) {
    throw new Error('ZIP64 archives are not supported yet');
  }

  const count = u16(tv, eocd + 10);
  const dirSize = u32(tv, eocd + 12);
  const dirOffset = u32(tv, eocd + 16);
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported yet');
  }
  if (count > limits.maxEntries) throw new Error(`ZIP archive has ${count} entries (limit ${limits.maxEntries})`);
  if (dirOffset + dirSize > size) throw new Error('corrupt ZIP archive (central directory out of bounds)');

  const dir = await readAt(dirOffset, dirOffset + dirSize);
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const utf8 = new TextDecoder('utf-8');
  // Names without the UTF-8 flag are CP437 in theory; Latin-1 decodes the
  // ASCII names scanners write identically, and never throws.
  const latin1 = new TextDecoder('latin1');
  const entries: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.length || u32(dv, p) !== SIG_CENTRAL) throw new Error('corrupt ZIP archive (bad central directory entry)');
    const flags = u16(dv, p + 8);
    const method = u16(dv, p + 10);
    const compressedSize = u32(dv, p + 20);
    const sizeU = u32(dv, p + 24);
    const nameLen = u16(dv, p + 28);
    const extraLen = u16(dv, p + 30);
    const commentLen = u16(dv, p + 32);
    const localHeaderOffset = u32(dv, p + 42);
    if (compressedSize === 0xffffffff || sizeU === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new Error('ZIP64 archives are not supported yet');
    }
    const nameBytes = dir.subarray(p + 46, p + 46 + nameLen);
    const name = (flags & 0x800 ? utf8 : latin1).decode(nameBytes);
    entries.push({ name, method, flags, compressedSize, size: sizeU, localHeaderOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Directories, macOS resource forks and hidden files are never slices. */
function isNoise(name: string): boolean {
  if (name.endsWith('/')) return true;
  const parts = name.split('/');
  return parts.some((s) => s === '__MACOSX') || parts[parts.length - 1].startsWith('.');
}

/** Inflate a raw-deflate blob, refusing to produce more than `maxBytes`. */
async function inflateRaw(blob: Blob, maxBytes: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('deflated ZIP entry but no DecompressionStream');
  const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error('ZIP entry inflates beyond its declared size');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

/**
 * Unpack the files of a ZIP archive as `File`s, named after the entry's base
 * name (the loaders only look at the name's extension; DICOM ordering comes
 * from the tags, not the names). Skips directories, `__MACOSX/` and hidden
 * files; refuses encrypted entries and unknown methods with an error.
 *
 * @example
 * const slices = await extractZip(archiveFile, (done, total) => setBar(done / total));
 */
export async function extractZip(
  archive: Blob,
  onProgress?: (done: number, total: number) => void,
  limits = ZIP_LIMITS,
): Promise<File[]> {
  const readAt = async (start: number, end: number) => new Uint8Array(await archive.slice(start, end).arrayBuffer());
  const entries = (await readZipDirectory(archive.size, readAt, limits)).filter((e) => !isNoise(e.name));

  let total = 0;
  for (const e of entries) total += e.size;
  if (total > limits.maxTotalBytes) {
    throw new Error(`ZIP archive would unpack to ${total} bytes (limit ${limits.maxTotalBytes})`);
  }

  const files: File[] = [];
  for (let n = 0; n < entries.length; n++) {
    const e = entries[n];
    onProgress?.(n, entries.length);
    if (e.flags & 0x1) throw new Error(`encrypted ZIP entries are not supported (${e.name})`);
    // The local header repeats the name and has its own extra field, whose
    // length may differ from the central directory's: read it to find the data.
    const lh = await readAt(e.localHeaderOffset, e.localHeaderOffset + 30);
    const lv = new DataView(lh.buffer, lh.byteOffset, lh.byteLength);
    if (lh.length < 30 || u32(lv, 0) !== SIG_LOCAL) throw new Error(`corrupt ZIP archive (bad local header for ${e.name})`);
    const dataStart = e.localHeaderOffset + 30 + u16(lv, 26) + u16(lv, 28);
    const raw = archive.slice(dataStart, dataStart + e.compressedSize);
    if (raw.size !== e.compressedSize) throw new Error(`corrupt ZIP archive (truncated entry ${e.name})`);
    const baseName = e.name.split('/').pop() || e.name;

    let content: Blob | Uint8Array;
    if (e.method === 0) {
      if (e.compressedSize !== e.size) throw new Error(`corrupt ZIP archive (stored entry ${e.name} changes size)`);
      content = raw; // no copy: a view of the archive
    } else if (e.method === 8) {
      content = await inflateRaw(raw, e.size);
      if (content.byteLength !== e.size) throw new Error(`corrupt ZIP archive (entry ${e.name} has the wrong size)`);
    } else {
      throw new Error(`ZIP compression method ${e.method} is not supported (${e.name})`);
    }
    files.push(new File([content as BlobPart], baseName));
  }
  onProgress?.(entries.length, entries.length);
  return files;
}

/**
 * Replace every ZIP archive in a selection by the files it contains; other
 * files pass through untouched, in order. `onProgress` counts the archives'
 * entries as they are unpacked.
 */
export async function expandZipArchives(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<File[]> {
  const out: File[] = [];
  for (const f of files) {
    if (await isZipFile(f)) out.push(...(await extractZip(f, onProgress)));
    else out.push(f);
  }
  return out;
}
