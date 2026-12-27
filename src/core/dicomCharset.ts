/**
 * Tolerate non-standard SpecificCharacterSet (0008,0005) values.
 *
 * DICOM defines terms such as "ISO_IR 192" (UTF-8) or "ISO_IR 100" (Latin-1).
 * Some scanner software writes the encoding label instead: a Dentium CBCT
 * export, for one, writes "utf-8". Cornerstone 2 ignored the value;
 * Cornerstone 5 reads metadata with @dcmjs-org, which throws on an unknown
 * term, so the whole series fails to load.
 *
 * We register the common labels as aliases of the matching standard term.
 * The registry is module state of @dcmjs-org/core, so this must be the same
 * copy that @cornerstonejs/metadata uses (the npm library build keeps it
 * external for that reason).
 */

import { registerCharacterSet } from '@dcmjs-org/core';
import { CHARSET_ALIASES } from './dicomText';

let registered = false;

export function registerCharsetAliases(): void {
  if (registered) return;
  for (const [term, label] of Object.entries(CHARSET_ALIASES)) {
    registerCharacterSet(term, { label });
  }
  registered = true;
}
