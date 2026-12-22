/**
 * Panoramic generation: generic getAtIJK vs direct per-slice voxel access.
 *
 *   npx vitest bench --run tests/cprVoxelAccess.bench.ts
 *
 * Defaults to a 600 × 600 × 450 volume (a typical 0.2–0.25 mm dental CBCT;
 * ~320 MB of Int16 in memory). Override with BENCH_DIMS=cols,rows,slices,
 * e.g. BENCH_DIMS=300,300,225 for a quick run. Not part of `npm test`.
 */

import { bench, describe, afterAll } from 'vitest';
import type { Point2 } from '../src/core/cprMath';
import { generatePanoramic } from '../src/core/cprEngine';
import { makeSyntheticVolume } from './syntheticVolume';

const dims = (process.env.BENCH_DIMS ?? '600,600,450').split(',').map(Number) as [number, number, number];
const vol = makeSyntheticVolume(dims, [0.25, 0.25, 0.25], [0, 0, 0]);
afterAll(() => vol.dispose());

// A horseshoe arch spanning most of the field of view, right → left.
const [w, h] = dims;
const cx = (w * 0.25) / 2;
const cy = (h * 0.25) / 2;
const controlPoints: Point2[] = Array.from({ length: 9 }, (_, n) => {
  const a = Math.PI * (n / 8);
  return [cx - cx * 0.6 * Math.cos(a), cy - cy * 0.6 * Math.sin(a)];
});

// The app's defaults: 0.2 mm along the curve, 10 mm slab, MIP.
const params = { controlPoints, slabWidth: 10, projection: 'MIP' as const, resolution: 0.2 };
const opts = { iterations: 3, warmupIterations: 1, time: 0, warmupTime: 0 };

// Keep the per-call console.time / console.log of generatePanoramic out of the report.
const quiet = <T>(fn: () => T) => () => {
  const { time, timeEnd, log } = console;
  console.time = console.timeEnd = console.log = () => {};
  try { return fn(); } finally { Object.assign(console, { time, timeEnd, log }); }
};

describe(`panoramic, ${dims.join(' × ')} volume, slab 10 mm MIP`, () => {
  bench('getAtIJK (before)', quiet(() => generatePanoramic({ volumeId: vol.genericVolumeId, ...params })), opts);
  bench('direct slice access (after)', quiet(() => generatePanoramic({ volumeId: vol.volumeId, ...params })), opts);
});
