/**
 * Direct voxel access (sliceVoxelAccessor / voxelReader) must be a pure
 * speed-up: the same value as Cornerstone's getAtIJK for every voxel, and
 * therefore a bit-identical panoramic and cross-section.
 *
 * Uses the real Cornerstone cache and image-volume voxel manager (no mocks),
 * so the reference is the exact code path a loaded study goes through.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { cache } from '@cornerstonejs/core';
import { sliceVoxelAccessor, type Point2 } from '../src/core/cprMath';
import { voxelReader, getVolumeData, generatePanoramic, generateCrossSection } from '../src/core/cprEngine';
import { makeSyntheticVolume } from './syntheticVolume';

// Odd sizes on purpose: a swapped width/height or an off-by-one row stride
// would read the wrong voxel and show up immediately.
const vol = makeSyntheticVolume([37, 29, 23]);
afterAll(() => vol.dispose());

/** A horseshoe arch inside the volume's XY extent, right → left like the app's. */
function archInside(): Point2[] {
  const [w, h] = vol.dims;
  const [sx, sy] = vol.spacing;
  const [ox, oy] = vol.origin;
  const cx = ox + (w * sx) / 2;
  const cy = oy + (h * sy) / 2;
  const rx = (w * sx) / 3;
  const ry = (h * sy) / 3;
  return Array.from({ length: 9 }, (_, n) => {
    const a = Math.PI * (n / 8);
    return [cx - rx * Math.cos(a), cy - ry * Math.sin(a)] as Point2;
  });
}

describe('sliceVoxelAccessor', () => {
  const dims: [number, number, number] = [3, 2, 2];
  // Slice k, row j, column i → value 100k + 10j + i (signed values included).
  const slices = [
    Int16Array.from([0, 1, 2, 10, 11, 12]),
    Int16Array.from([-100, -99, -98, -90, -89, -88]),
  ];
  const fallbackCalls: number[][] = [];
  const fallback = (i: number, j: number, k: number) => {
    fallbackCalls.push([i, j, k]);
    return 7777;
  };

  it('reads (i, j, k) at sliceAt(k)[i + j * width]', () => {
    const get = sliceVoxelAccessor(dims, (k) => slices[k], fallback);
    expect(get(0, 0, 0)).toBe(0);
    expect(get(2, 1, 0)).toBe(12);
    expect(get(1, 0, 1)).toBe(-99);
    expect(get(2, 1, 1)).toBe(-88);
  });

  it('resolves each slice once', () => {
    let lookups = 0;
    const get = sliceVoxelAccessor(dims, (k) => (lookups++, slices[k]), fallback);
    for (let n = 0; n < 10; n++) get(1, 1, 1);
    expect(lookups).toBe(1);
  });

  it('defers to the fallback for anything it cannot vouch for', () => {
    fallbackCalls.length = 0;
    const get = sliceVoxelAccessor(
      dims,
      (k) => (k === 0 ? undefined : Int16Array.from([1, 2, 3])), // missing / wrong length
      fallback,
    );
    expect(get(0, 0, 0)).toBe(7777); // slice not available
    expect(get(0, 0, 1)).toBe(7777); // wrong length
    const ok = sliceVoxelAccessor(dims, (k) => slices[k], fallback);
    expect(ok(3, 0, 0)).toBe(7777); // i out of range (would read the next row)
    expect(ok(0, 2, 0)).toBe(7777); // j out of range
    expect(ok(0, 0, 2)).toBe(7777); // k out of range
    expect(ok(-1, 0, 0)).toBe(7777);
    expect(ok(0.5, 0, 0)).toBe(7777); // not an integer index
    expect(ok(NaN, 0, 0)).toBe(7777);
    expect(fallbackCalls).toHaveLength(8);
  });

  it('treats a throwing slice lookup as a missing slice', () => {
    const get = sliceVoxelAccessor(dims, () => { throw new Error('evicted'); }, () => 42);
    expect(get(0, 0, 0)).toBe(42);
  });
});

describe('voxelReader on a real Cornerstone image volume', () => {
  it('matches getAtIJK on every voxel', () => {
    const volume = cache.getVolume(vol.volumeId)!;
    const fast = voxelReader(volume);
    const [w, h, d] = vol.dims;
    let mismatches = 0;
    for (let k = 0; k < d; k++)
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++)
          if (fast(i, j, k) !== volume.voxelManager!.getAtIJK(i, j, k)) mismatches++;
    expect(mismatches).toBe(0);
  });

  it('keeps getAtIJK for a volume without per-slice image ids', () => {
    const volume = cache.getVolume(vol.genericVolumeId)!;
    const reader = voxelReader(volume);
    expect(reader(1, 2, 3)).toBe(volume.voxelManager!.getAtIJK(1, 2, 3));
  });

  it('falls back to getAtIJK when a slice is no longer cached', () => {
    const extra = makeSyntheticVolume([5, 4, 3]);
    const volume = cache.getVolume(extra.volumeId)!;
    const reader = voxelReader(volume);
    const before = reader(1, 1, 1);
    cache.removeImageLoadObject(extra.imageIds[2], { force: true });
    // Slice 2 now goes through getAtIJK, which reports a missing image the
    // way it always has; the reader must not invent a value of its own.
    expect(reader(1, 1, 2)).toBe(volume.voxelManager!.getAtIJK(1, 1, 2));
    expect(reader(1, 1, 1)).toBe(before);
    extra.dispose();
  });
});

describe('panoramic and cross-section are unchanged', () => {
  const controlPoints = archInside();

  it('getVolumeData keeps its geometry', () => {
    const a = getVolumeData(vol.volumeId)!;
    const b = getVolumeData(vol.genericVolumeId)!;
    const { getVoxel: _a, ...geomA } = a;
    const { getVoxel: _b, ...geomB } = b;
    expect(geomA).toEqual(geomB);
  });

  for (const projection of ['MIP', 'AVG'] as const) {
    for (const slabWidth of [0, 6]) {
      it(`panoramic is bit-identical (${projection}, slab ${slabWidth} mm)`, () => {
        const params = { controlPoints, slabWidth, projection, resolution: 0.3 };
        const fast = generatePanoramic({ volumeId: vol.volumeId, ...params })!;
        const ref = generatePanoramic({ volumeId: vol.genericVolumeId, ...params })!;
        expect(fast.width).toBe(ref.width);
        expect(fast.height).toBe(ref.height);
        expect(Buffer.from(fast.pixelData.buffer).equals(Buffer.from(ref.pixelData.buffer))).toBe(true);
      });
    }
  }

  it('cross-section is bit-identical', () => {
    for (const tiltDeg of [0, 17]) {
      const params = { controlPoints, position: 0.4, tiltDeg, widthMm: 6, resolution: 0.2 };
      const fast = generateCrossSection({ volumeId: vol.volumeId, ...params })!;
      const ref = generateCrossSection({ volumeId: vol.genericVolumeId, ...params })!;
      expect(Buffer.from(fast.pixelData.buffer).equals(Buffer.from(ref.pixelData.buffer))).toBe(true);
    }
  });
});
