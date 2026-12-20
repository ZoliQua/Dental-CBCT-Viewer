/**
 * ZIP archives of DICOM slices (e.g. a zipped study, or Vatech's DCM_FILE.CT):
 * stored and deflated entries come out byte for byte, noise is skipped, the
 * formats we do not handle are refused with a clear error rather than
 * guessed at, the budgets hold against a zip bomb, and a zipped series parses
 * into the same study as the loose files.
 */

import { describe, it, expect } from 'vitest';
import {
  isZipSignature, isZipFile, extractZip, expandZipArchives, readZipDirectory, ZIP_LIMITS,
} from '../src/core/import/zipArchive';
import { parseDicomFiles } from '../src/core/dicomLoader';
import { makeZip, phantomSlices } from './syntheticDicom';

const bytes = (s: string) => new TextEncoder().encode(s);
const blob = (u: Uint8Array) => new Blob([u as BlobPart]);
const read = async (f: Blob) => new Uint8Array(await f.arrayBuffer());

describe('ZIP detection', () => {
  it('goes by the signature, not the extension', async () => {
    const zip = makeZip([{ name: 'a.dcm', data: bytes('x') }]);
    expect(isZipSignature(zip)).toBe(true);
    expect(await isZipFile(new File([zip as BlobPart], 'DCM_FILE.CT'))).toBe(true);
    expect(await isZipFile(new File([bytes('DICM and more bytes than 22 of them')], 'x.zip'))).toBe(false);
    expect(await isZipFile(new File([], 'empty.zip'))).toBe(false);
  });
});

describe('extractZip', () => {
  it('returns stored and deflated entries byte for byte, named by their base name', async () => {
    const a = bytes('stored slice'), b = new Uint8Array(5000).map((_, i) => i % 7);
    const zip = makeZip([
      { name: 'CT/CT0001.dcm', data: a, method: 0 },
      { name: 'CT/CT0002.dcm', data: b, method: 8, localExtra: 9 },
    ], { comment: 'exported by a scanner' });
    const files = await extractZip(blob(zip));
    expect(files.map((f) => f.name)).toEqual(['CT0001.dcm', 'CT0002.dcm']);
    expect(await read(files[0])).toEqual(a);
    expect(await read(files[1])).toEqual(b);
  });

  it('skips directories, __MACOSX and hidden files', async () => {
    const zip = makeZip([
      { name: 'CT/', data: new Uint8Array(0) },
      { name: '__MACOSX/CT/._CT0001.dcm', data: bytes('fork') },
      { name: 'CT/.DS_Store', data: bytes('ds') },
      { name: 'CT/CT0001.dcm', data: bytes('slice') },
    ]);
    expect((await extractZip(blob(zip))).map((f) => f.name)).toEqual(['CT0001.dcm']);
  });

  it('reports progress per entry, ending at total', async () => {
    const zip = makeZip([1, 2, 3].map((n) => ({ name: `${n}.dcm`, data: bytes(String(n)) })));
    const seen: string[] = [];
    await extractZip(blob(zip), (d, t) => seen.push(`${d}/${t}`));
    expect(seen).toEqual(['0/3', '1/3', '2/3', '3/3']);
  });

  it('refuses what it does not handle, with a clear message', async () => {
    const one = (over: object) => blob(makeZip([{ name: 'a.dcm', data: bytes('abc'), ...over }]));
    await expect(extractZip(one({ encrypted: true }))).rejects.toThrow(/encrypted/);
    await expect(extractZip(one({ method: 12 }))).rejects.toThrow(/method 12/);
    await expect(extractZip(blob(makeZip([{ name: 'a', data: bytes('a') }], { zip64Locator: true })))).rejects.toThrow(/ZIP64/);
    await expect(extractZip(blob(bytes('PK\x03\x04 but nothing else, long enough to scan')))).rejects.toThrow(/not a ZIP/);
  });

  it('stops a deflated entry that inflates past its declared size (zip bomb)', async () => {
    const big = new Uint8Array(1_000_000); // compresses to ~1 KB
    const zip = makeZip([{ name: 'bomb.dcm', data: big, method: 8, declaredSize: 100 }]);
    await expect(extractZip(blob(zip))).rejects.toThrow(/beyond its declared size/);
  });

  it('enforces the total size and entry count budgets before unpacking anything', async () => {
    const zip = makeZip([1, 2, 3].map((n) => ({ name: `${n}.dcm`, data: new Uint8Array(100) })));
    await expect(extractZip(blob(zip), undefined, { ...ZIP_LIMITS, maxTotalBytes: 250 })).rejects.toThrow(/would unpack/);
    await expect(extractZip(blob(zip), undefined, { ...ZIP_LIMITS, maxEntries: 2 })).rejects.toThrow(/3 entries/);
  });

  it('reads only the directory eagerly (a few small ranges, never the whole archive)', async () => {
    const zip = makeZip([{ name: 'a.dcm', data: new Uint8Array(200_000) }]);
    const ranges: number[] = [];
    await readZipDirectory(zip.length, async (s, e) => { ranges.push(e - s); return zip.slice(s, e); });
    expect(Math.max(...ranges)).toBeLessThan(70_000);
  });
});

describe('expandZipArchives', () => {
  it('replaces archives by their content and leaves other files alone, in order', async () => {
    const loose = new File([bytes('loose')], 'loose.dcm');
    const zip = new File([makeZip([{ name: 'in1.dcm', data: bytes('1') }, { name: 'in2.dcm', data: bytes('2') }]) as BlobPart], 'study.zip');
    const out = await expandZipArchives([loose, zip]);
    expect(out[0]).toBe(loose);
    expect(out.slice(1).map((f) => f.name)).toEqual(['in1.dcm', 'in2.dcm']);
  });
});

describe('a zipped series', () => {
  it('parses into the same study as the loose slices', async () => {
    const slices = phantomSlices({ slices: 5, size: 16 });
    const loose = slices.map((s, k) => new File([s as BlobPart], `IM${k}.dcm`));
    // Shuffled and deflated inside the archive: order must come from the tags.
    const zip = makeZip([3, 0, 4, 1, 2].map((k) => ({ name: `CT/IM${k}.CT`, data: slices[k], method: 8 as const })));
    const fromZip = await expandZipArchives([new File([zip as BlobPart], 'DCM_FILE.CT')]);

    const a = await parseDicomFiles(loose);
    const b = await parseDicomFiles(fromZip);
    expect(b?.studyInstanceUID).toBe(a?.studyInstanceUID);
    expect(b?.series).toHaveLength(1);
    expect(b?.series[0].imageCount).toBe(5);
    expect(b?.series[0].seriesInstanceUID).toBe(a?.series[0].seriesInstanceUID);
  });
});
