/**
 * Nerve / sinus tracings follow the arch curve.
 *
 * A point traced on the panoramic is an (arch position s, height z) on the
 * curved panoramic surface. After the curve changes it must sit at the same
 * (s, z) on the NEW surface — within one voxel (0.25 mm here) — so it stays at
 * the same place on the panoramic image and on the surface in 3D.
 */

import { describe, it, expect } from 'vitest';
import { reanchorAnatomy, anchorOnArch, pointFromAnchor } from '../src/core/anatomyAnchor';
import { archFrameAt, nearestArchFrame } from '../src/core/implantGeometry';
import { generateDefaultArchCurve } from '../src/core/archCurve';
import { viewerReducer, initialState } from '../src/context/ViewerContext';
import { planFromObject, PLAN_VERSION } from '../src/core/planIO';
import type { AnatomyMarker } from '../src/types/dicom';

type P2 = [number, number];
type P3 = [number, number, number];

const VOXEL = 0.25; // mm — a typical dental CBCT voxel
const archA: P2[] = generateDefaultArchCurve([0, 0], [100, 90]);
// A substantially different arch: one control point dragged 8 mm, the whole
// curve widened and shifted (what Auto arch or a redrawn arch can do).
const archB: P2[] = archA.map(([x, y], i) => [x * 1.12 + 3, y * 0.9 - 4 + (i === 3 ? 8 : 0)] as P2);

/** A nerve as the panoramic click handler builds it: archFrameAt(curve, s) at height z. */
function traced(curve: P2[], samples: Array<[number, number]>): AnatomyMarker {
  return {
    id: 'n1', name: 'Nerve 1', visible: true, type: 'nerve', color: '#ff0', radius: 1,
    points: samples.map(([s, z]) => {
      const f = archFrameAt(curve, s)!;
      return [f.point[0], f.point[1], z] as P3;
    }),
  };
}

const clicks: Array<[number, number]> = [[0.12, 18], [0.2, 19.5], [0.3, 20.2], [0.4, 21], [0.62, 20.4], [0.85, 18.7]];

describe('reanchorAnatomy', () => {
  it('puts each point back at the same arch position and height, on the new surface, within a voxel', () => {
    const [moved] = reanchorAnatomy([traced(archA, clicks)], archA, archB);
    moved.points.forEach((p, i) => {
      const [s, z] = clicks[i];
      const expected = archFrameAt(archB, s)!.point;
      expect(Math.hypot(p[0] - expected[0], p[1] - expected[1])).toBeLessThan(VOXEL);
      expect(p[2]).toBe(z);
      // On the new surface: no buccolingual offset from the new curve.
      expect(Math.abs(anchorOnArch(archB, p)!.d)).toBeLessThan(VOXEL);
    });
  });

  it('keeps the tracing at the same place on the panoramic image', () => {
    // The panoramic draws a point at x = s · width; 600 px is a typical width.
    const width = 600;
    const [moved] = reanchorAnatomy([traced(archA, clicks)], archA, archB);
    moved.points.forEach((p, i) => {
      const sNew = nearestArchFrame(archB, [p[0], p[1]])!.s;
      expect(Math.abs(sNew - clicks[i][0]) * width).toBeLessThan(1.5);
    });
  });

  it('comes back to the original points after a round trip A → B → A', () => {
    const original = traced(archA, clicks);
    const [b] = reanchorAnatomy([original], archA, archB);
    const [back] = reanchorAnatomy([b], archB, archA);
    back.points.forEach((p, i) => {
      const o = original.points[i];
      expect(Math.hypot(p[0] - o[0], p[1] - o[1], p[2] - o[2])).toBeLessThan(VOXEL);
    });
  });

  it('keeps the buccolingual offset of a point that was off the surface', () => {
    const f = archFrameAt(archA, 0.5)!;
    const off: P3 = [f.point[0] + f.normal[0] * 3, f.point[1] + f.normal[1] * 3, 22];
    const a = anchorOnArch(archA, off)!;
    expect(a.d).toBeCloseTo(3, 1);
    const p = pointFromAnchor(archB, a)!;
    expect(anchorOnArch(archB, p)!.d).toBeCloseTo(3, 1);
  });

  it('leaves the anatomy untouched (same array) when there is nothing to move', () => {
    const anatomy = [traced(archA, clicks)];
    expect(reanchorAnatomy(anatomy, null, archB)).toBe(anatomy);
    expect(reanchorAnatomy(anatomy, archA, archA)).toBe(anatomy);
    expect(reanchorAnatomy(anatomy, archA, [[0, 0]])).toBe(anatomy);
    const none: AnatomyMarker[] = [];
    expect(reanchorAnatomy(none, archA, archB)).toBe(none);
  });
});

describe('SET_ARCH_CURVE', () => {
  it('by default leaves the tracings where they were drawn in world space', () => {
    const start = { ...initialState, archCurveControlPoints: archA, anatomy: [traced(archA, clicks)] };
    expect(start.display.anatomyFollowsArch).toBe(false);
    const next = viewerReducer(start, { type: 'SET_ARCH_CURVE', payload: archB });
    expect(next.archCurveControlPoints).toBe(archB);
    expect(next.anatomy).toBe(start.anatomy);
  });

  it('with the option on, moves the tracings with the curve in the same update, and leaves implants alone', () => {
    const implant = { id: 'i1', name: 'I1', visible: true, position: [1, 2, 3] as P3, diameter: 4, length: 10, angleBLDeg: 0, angleMDDeg: 0 };
    const start = {
      ...initialState,
      display: { ...initialState.display, anatomyFollowsArch: true },
      archCurveControlPoints: archA, anatomy: [traced(archA, clicks)], implants: [implant],
    };
    const next = viewerReducer(start, { type: 'SET_ARCH_CURVE', payload: archB });
    expect(next.archCurveControlPoints).toBe(archB);
    const p = next.anatomy[0].points[2];
    const expected = archFrameAt(archB, clicks[2][0])!.point;
    expect(Math.hypot(p[0] - expected[0], p[1] - expected[1])).toBeLessThan(VOXEL);
    expect(next.implants).toBe(start.implants);
  });

  it('a plan load keeps the saved anatomy as it is', () => {
    const saved = traced(archB, clicks);
    const start = { ...initialState, archCurveControlPoints: archA };
    const plan = planFromObject({ version: PLAN_VERSION, archCurveControlPoints: archB, anatomy: [saved] })!;
    const next = viewerReducer(start, { type: 'LOAD_PLAN', payload: plan });
    expect(next.anatomy[0].points).toEqual(saved.points);
  });
});
