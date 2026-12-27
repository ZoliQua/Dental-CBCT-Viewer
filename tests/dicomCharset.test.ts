import { describe, expect, it } from 'vitest';
// @ts-expect-error — @dcmjs-org/core has no types for this export
import { resolveCharsetDecoder } from '@dcmjs-org/core';
import { registerCharsetAliases } from '@/core/dicomCharset';
import { CHARSET_ALIASES } from '@/core/dicomText';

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

describe('textDecoderFor', () => {
  const enc = (s: string, bytes: number[]) => ({ s, bytes: new Uint8Array(bytes) });

  it('decodes the standard terms', async () => {
    const { textDecoderFor } = await import('../src/core/dicomText');
    const utf8 = new TextEncoder().encode('Árvíztűrő');
    expect(textDecoderFor('ISO_IR 192')!.decode(utf8)).toBe('Árvíztűrő');
    // "ő" and "ű" exist only in Latin-2: 0xF5, 0xFB.
    const l2 = enc('őű', [0xf5, 0xfb]);
    expect(textDecoderFor('ISO_IR 101')!.decode(l2.bytes)).toBe(l2.s);
    expect(textDecoderFor('ISO_IR 100')!.decode(new Uint8Array([0xe9]))).toBe('é');
  });

  it('accepts the non-standard labels and ignores case and padding', async () => {
    const { textDecoderFor } = await import('../src/core/dicomText');
    expect(textDecoderFor('utf-8')!.decode(new TextEncoder().encode('ű'))).toBe('ű');
    expect(textDecoderFor(' UTF8 ')).not.toBeNull();
    expect(textDecoderFor('Latin2')!.decode(new Uint8Array([0xf5]))).toBe('ő');
  });

  it('keeps the default for empty, unknown and ISO 2022 values', async () => {
    const { textDecoderFor } = await import('../src/core/dicomText');
    expect(textDecoderFor(undefined)).toBeNull();
    expect(textDecoderFor('')).toBeNull();
    expect(textDecoderFor('klingon')).toBeNull();
    expect(textDecoderFor('\\ISO 2022 IR 87')).toBeNull();
  });
});
