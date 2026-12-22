/**
 * Keep nerve / sinus tracings on the panoramic surface when the arch changes.
 *
 * A tracing is clicked on the panoramic, i.e. on the curved surface swept by
 * the arch curve: each click is an arch position `s` (0–1 along the curve)
 * and a height `z`, stored as the world point `archFrameAt(curve, s)` at that
 * height. The points are kept in world XYZ — the right form for the 3D tube
 * and the clearance checks — so when the curve is edited (a control point
 * dragged, Auto arch, a whole new arch) they used to stay where the *old*
 * surface was: off the new panoramic surface in 3D, and, projected back onto
 * the new panoramic by nearest arch point, shifted along the arch.
 *
 * `reanchorAnatomy` moves every point to the same place on the new surface:
 * same arch position `s`, same height `z`, and the same buccolingual offset
 * `d` from the curve (0 for points clicked on the panoramic; kept for any
 * point that was off the surface, e.g. from an older plan). It runs in the
 * SET_ARCH_CURVE reducer, only when `display.anatomyFollowsArch` is on (off by
 * default: the tracings then stay world-fixed, where the canal is), so the
 * tracing and the curve change in one state update and the panoramic is
 * recomputed once.
 *
 * Precision: `s` is resolved on the same 500-sample dense curve that
 * `archFrameAt` / `nearestArchFrame` use. A point clicked on the panoramic
 * sits exactly on a sample, so it lands exactly on the matching sample of
 * the new curve; an off-surface point is placed within half a sample (about
 * 0.1 mm on a 100 mm arch) of its position along the arch.
 */

import { archFrameAt, nearestArchFrame } from './implantGeometry';
import type { Point2 } from './cprMath';
import type { AnatomyMarker } from '@/types/dicom';

type Point3 = [number, number, number];

/** A world point expressed relative to an arch curve. */
export interface ArchAnchor {
  /** Normalized arch position, 0–1. */
  s: number;
  /** Signed distance along the curve normal, mm (0 = on the panoramic surface). */
  d: number;
  /** Height, mm (world Z, unchanged by arch edits). */
  z: number;
}

/** Anchor of a world point on an arch curve; null if the curve is degenerate. */
export function anchorOnArch(curve: Point2[], p: Point3): ArchAnchor | null {
  const f = nearestArchFrame(curve, [p[0], p[1]]);
  if (!f) return null;
  const d = (p[0] - f.point[0]) * f.normal[0] + (p[1] - f.point[1]) * f.normal[1];
  return { s: f.s, d, z: p[2] };
}

/** World point of an anchor on an arch curve; null if the curve is degenerate. */
export function pointFromAnchor(curve: Point2[], a: ArchAnchor): Point3 | null {
  const f = archFrameAt(curve, a.s);
  if (!f) return null;
  return [f.point[0] + f.normal[0] * a.d, f.point[1] + f.normal[1] * a.d, a.z];
}

/**
 * Move anatomy tracings from the panoramic surface of `from` to the same place
 * on the panoramic surface of `to`. Returns the input array itself when there
 * is nothing to move (no previous curve, degenerate curves, same curve, no
 * anatomy), so the state keeps its identity.
 *
 * @example
 * // In the reducer:
 * case 'SET_ARCH_CURVE':
 *   return { ...state, archCurveControlPoints: action.payload,
 *            anatomy: reanchorAnatomy(state.anatomy, state.archCurveControlPoints, action.payload) };
 */
export function reanchorAnatomy(
  anatomy: AnatomyMarker[],
  from: Point2[] | null,
  to: Point2[] | null,
): AnatomyMarker[] {
  if (!anatomy.length || !from || !to || from === to || from.length < 2 || to.length < 2) return anatomy;
  return anatomy.map((m) => ({
    ...m,
    points: m.points.map((p) => {
      const a = anchorOnArch(from, p);
      return (a && pointFromAnchor(to, a)) ?? p;
    }),
  }));
}
