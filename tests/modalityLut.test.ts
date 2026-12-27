import { describe, it, expect } from 'vitest';
import { withModalityLut } from '../src/core/cprEngine';

const read = (_i: number, _j: number, k: number) => 100 + k; // stored value

describe('withModalityLut', () => {
  it('returns the reader unchanged when every slice is already HU', () => {
    const r = withModalityLut(read, 3, () => ({ slope: 1, intercept: -1000, preScale: { enabled: true, scaled: true } }));
    expect(r).toBe(read);
  });

  it('returns the reader unchanged for an identity rescale', () => {
    const r = withModalityLut(read, 3, () => ({ slope: 1, intercept: 0, preScale: { enabled: true, scaled: false } }));
    expect(r).toBe(read);
  });

  it('rescales only the slices that hold stored values', () => {
    // Cornerstone prefetches slice 1 in HU, the others arrive unscaled.
    const imgs = [
      { slope: 0.5, intercept: -1024, preScale: { enabled: false, scaled: false } },
      { slope: 0.5, intercept: -1024, preScale: { enabled: true, scaled: true } },
      { slope: 0.5, intercept: -1024 },
    ];
    const r = withModalityLut(read, 3, (k) => imgs[k]);
    expect(r(0, 0, 0)).toBe(100 * 0.5 - 1024);
    expect(r(0, 0, 1)).toBe(101);
    expect(r(0, 0, 2)).toBe(102 * 0.5 - 1024);
    expect(r(0, 0, 7)).toBe(107); // outside the volume: left alone
  });
});
