/**
 * DICOM text decoding by SpecificCharacterSet (0008,0005).
 *
 * Kept free of imports: the file list and the landing page read patient and
 * series text with it, before any Cornerstone code is loaded.
 */

/** Non-standard value as written in (0008,0005) → WHATWG encoding label. */
export const CHARSET_ALIASES: Readonly<Record<string, string>> = {
  'utf-8': 'utf-8',
  utf8: 'utf-8',
  'iso-8859-1': 'latin1',
  latin1: 'latin1',
  'iso-8859-2': 'iso-8859-2',
  latin2: 'iso-8859-2',
  'windows-1250': 'windows-1250',
  'windows-1252': 'windows-1252',
};

/** Standard single-byte (and GB) terms → WHATWG encoding label. */
const STANDARD_TERMS: Readonly<Record<string, string>> = {
  'ISO_IR 192': 'utf-8',
  'ISO_IR 100': 'latin1',
  'ISO_IR 101': 'iso-8859-2',
  'ISO_IR 109': 'iso-8859-3',
  'ISO_IR 110': 'iso-8859-4',
  'ISO_IR 144': 'iso-8859-5',
  'ISO_IR 127': 'iso-8859-6',
  'ISO_IR 126': 'iso-8859-7',
  'ISO_IR 138': 'iso-8859-8',
  'ISO_IR 148': 'iso-8859-9',
  'ISO_IR 203': 'iso-8859-15',
  'ISO_IR 166': 'windows-874',
  GB18030: 'gb18030',
  GBK: 'gbk',
};

const decoders = new Map<string, TextDecoder>();

/**
 * Text decoder for a (0008,0005) value, or null to keep the parser's default
 * (one byte per character, i.e. ASCII / Latin-1).
 *
 * Only the first value is used. A value that switches character sets with
 * ISO 2022 escapes ("\ISO 2022 IR 87", Japanese, Korean) gets null: decoding
 * those needs the escape handling @dcmjs-org does for the image metadata, and
 * the names shown in the list and the report stay as before.
 *
 * @example
 * textDecoderFor('ISO_IR 101')?.decode(bytes) // Polish, Czech, Hungarian
 */
export function textDecoderFor(specificCharacterSet: string | undefined): TextDecoder | null {
  const first = (specificCharacterSet ?? '').split('\\')[0].trim();
  if (!first) return null;
  const label = STANDARD_TERMS[first.toUpperCase()] ?? CHARSET_ALIASES[first.toLowerCase()];
  if (!label) return null;
  let d = decoders.get(label);
  if (!d) {
    try { d = new TextDecoder(label); } catch { return null; }
    decoders.set(label, d);
  }
  return d;
}
