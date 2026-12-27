import { Enums } from '@cornerstonejs/core';

/**
 * Viewport properties for a plain linear window. Cornerstone 5 honours a
 * file's VOI LUT Function (e.g. SIGMOID) or VOI LUT Sequence on volume
 * views; our own canvases (panoramic, cross-section) window linearly, so the
 * MPRs are told to as well — the same W/L numbers then look the same in
 * every view.
 */
export function linearWindow(wc: number, ww: number) {
  return {
    voiRange: { lower: wc - ww / 2, upper: wc + ww / 2 },
    VOILUTFunction: Enums.VOILUTFunctionType.LINEAR,
    useVOILUTSequence: false,
  };
}
