import { describe, expect, it } from 'vitest';
// @ts-expect-error — @dcmjs-org/core has no types for this export
import { resolveCharsetDecoder } from '@dcmjs-org/core';
import { CHARSET_ALIASES, registerCharsetAliases } from '@/core/dicomCharset';

describe('non-standard SpecificCharacterSet values', () => {
  it('reads files whose (0008,0005) holds an encoding label such as "utf-8"', () => {
    registerCharsetAliases();
    // Dentium CBCT exports write "utf-8" instead of "ISO_IR 192".
    const decoder = resolveCharsetDecoder(['utf-8']);
    const bytes = new TextEncoder().encode('Árvíztűrő tükörfúrógép');
    expect(decoder.decode(bytes)).toBe('Árvíztűrő tükörfúrógép');
  });

  it('registers every alias, and the standard terms still resolve', () => {
    registerCharsetAliases();
    for (const term of Object.keys(CHARSET_ALIASES)) {
      expect(() => resolveCharsetDecoder([term])).not.toThrow();
    }
    expect(resolveCharsetDecoder(['ISO_IR 192']).decode(new Uint8Array([0xc5, 0x91]))).toBe('ő');
    expect(resolveCharsetDecoder(['ISO_IR 100']).decode(new Uint8Array([0xe9]))).toBe('é');
  });

  it('still rejects a value that is neither a DICOM term nor an alias', () => {
    expect(() => resolveCharsetDecoder(['klingon'])).toThrow(/Unsupported character set/);
  });
});
