/**
 * JPEG-LS and JPEG 2000 encoders for the synthetic phantom (Node only).
 *
 * Uses the full WASM builds of the codecs that @cornerstonejs/dicom-image-loader
 * decodes with (the app ships only their decode builds), so a fixture is
 * written by the same library that reads it, lossless.
 */

import { createRequire } from 'node:module';
import type { PhantomEncoding } from './syntheticDicom';

const require = createRequire(import.meta.url);

interface FrameInfo { width: number; height: number; bitsPerSample: number; componentCount: number; isSigned: boolean; isUsingColorTransform?: boolean }
interface Encoder {
  getDecodedBuffer(info: FrameInfo): Uint8Array;
  encode(): void;
  getEncodedBuffer(): Uint8Array;
  delete(): void;
}

function encodeWith(enc: Encoder, px: Int16Array, size: number): Uint8Array {
  enc.getDecodedBuffer({ width: size, height: size, bitsPerSample: 16, componentCount: 1, isSigned: true, isUsingColorTransform: false })
    .set(new Uint8Array(px.buffer, px.byteOffset, px.byteLength));
  enc.encode();
  const out = enc.getEncodedBuffer().slice(); // copy out of WASM memory
  enc.delete();
  return out;
}

export async function codecEncodings(): Promise<{ jpegLs: PhantomEncoding; jpeg2000: PhantomEncoding }> {
  const charls = await require('@cornerstonejs/codec-charls/wasmjs')();
  const openjpeg = await require('@cornerstonejs/codec-openjpeg/wasmjs')();
  return {
    jpegLs: {
      transferSyntax: '1.2.840.10008.1.2.4.80',
      encode: (px, size) => {
        const e = new charls.JpegLSEncoder();
        e.setNearLossless(0);
        return encodeWith(e, px, size);
      },
    },
    jpeg2000: {
      transferSyntax: '1.2.840.10008.1.2.4.90',
      encode: (px, size) => {
        const e = new openjpeg.J2KEncoder();
        e.setQuality(true, 0);
        return encodeWith(e, px, size);
      },
    },
  };
}
