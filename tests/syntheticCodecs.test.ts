/**
 * The compressed phantom fixtures (used by the e2e test) decode, with
 * Cornerstone's own decoders, to exactly the pixels they were made from.
 */
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { phantomPixels, rleEncoding } from './syntheticDicom';
import { codecEncodings } from './codecEncodings';

const require = createRequire(import.meta.url);
const SIZE = 48;

function asInt16(bytes: Uint8Array): Int16Array {
  return new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

describe('synthetic compressed phantom', () => {
  it('RLE round-trips through the loader\'s RLE decoder', async () => {
    // The same file the app's decode worker imports.
    const { default: decodeRLE } = await import('../node_modules/@cornerstonejs/dicom-image-loader/dist/esm/shared/decoders/decodeRLE.js');
    for (const k of [0, 5]) {
      const px = phantomPixels(SIZE, k);
      const frame = { rows: SIZE, columns: SIZE, samplesPerPixel: 1, bitsAllocated: 16, pixelRepresentation: 1 } as Record<string, unknown>;
      await decodeRLE(frame, rleEncoding.encode(px, SIZE));
      expect(Array.from(frame.pixelData as Int16Array)).toEqual(Array.from(px));
    }
  });

  it('JPEG-LS and JPEG 2000 round-trip losslessly', async () => {
    const { jpegLs, jpeg2000 } = await codecEncodings();
    const charls = await require('@cornerstonejs/codec-charls/wasmjs')();
    const openjpeg = await require('@cornerstonejs/codec-openjpeg/wasmjs')();
    const px = phantomPixels(SIZE, 3);
    for (const [enc, Decoder] of [[jpegLs, charls.JpegLSDecoder], [jpeg2000, openjpeg.J2KDecoder]] as const) {
      const d = new Decoder();
      const coded = enc.encode(px, SIZE);
      d.getEncodedBuffer(coded.length).set(coded);
      d.decode();
      expect(Array.from(asInt16(d.getDecodedBuffer()))).toEqual(Array.from(px));
      d.delete();
    }
  });
});
