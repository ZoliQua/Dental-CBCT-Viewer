/**
 * 3D slice-plane actors — where the axial/sagittal/coronal MPR slices sit,
 * drawn as translucent planes inside the Cornerstone VOLUME_3D scene
 * (voxel-viewer style "intersecting planes").
 *
 * IMPORTANT: these are ordinary vtkActor meshes (same pipeline as the implant
 * meshes), NOT vtkImageSlice. An ImageSlice added to the VOLUME_3D
 * volume-rendering viewport stalls the ray-caster and freezes the UI.
 *
 * The planes are plain, without the CT slice as a texture. Up to 1.5 the code
 * built a canvas texture, but vtk.js 32's `setImage()` waits for an <img> to
 * load and never showed a canvas, so the planes were always plain. vtk.js 36
 * shows it (`setCanvas()`), and a texture with per-pixel alpha then blacks out
 * the volume behind the plane. Textured planes need their own rendering work.
 */

import vtkActor from '@kitware/vtk.js/Rendering/Core/Actor';
import vtkMapper from '@kitware/vtk.js/Rendering/Core/Mapper';
import vtkPlaneSource from '@kitware/vtk.js/Filters/Sources/PlaneSource';

export type SliceAxis = 'AXIAL' | 'SAGITTAL' | 'CORONAL';

export const SLICE_AXES: SliceAxis[] = ['AXIAL', 'SAGITTAL', 'CORONAL'];

/** Slice-plane opacity in the 3D scene (semi-transparent so the volume shows through). */
export const SLICE_OPACITY = 0.7;

export interface VolumeInfo {
  dims: [number, number, number];
  spacing: [number, number, number];
  origin: [number, number, number];
}

/** Middle slice index of the volume along an axis. */
export function centerSliceIndex(vi: VolumeInfo, axis: SliceAxis): number {
  const n = axis === 'AXIAL' ? vi.dims[2] : axis === 'SAGITTAL' ? vi.dims[0] : vi.dims[1];
  return Math.floor(n / 2);
}

/** Number of slices along an axis. */
export function sliceCount(vi: VolumeInfo, axis: SliceAxis): number {
  return axis === 'AXIAL' ? vi.dims[2] : axis === 'SAGITTAL' ? vi.dims[0] : vi.dims[1];
}

/** Slice index nearest a world point along an axis (clamped to the volume). */
export function sliceIndexAtWorld(vi: VolumeInfo, axis: SliceAxis, p: [number, number, number]): number {
  const a = axis === 'AXIAL' ? 2 : axis === 'SAGITTAL' ? 0 : 1;
  const n = vi.dims[a];
  const idx = Math.round((p[a] - vi.origin[a]) / (vi.spacing[a] || 1));
  return idx < 0 ? 0 : idx > n - 1 ? n - 1 : idx;
}

/** World corners of the slice plane (origin, point1 = u-axis, point2 = v-axis). */
function planeCorners(vi: VolumeInfo, axis: SliceAxis, index: number) {
  const [ox, oy, oz] = vi.origin;
  const [sx, sy, sz] = vi.spacing;
  const [nx, ny, nz] = vi.dims;
  const xMax = ox + (nx - 1) * sx;
  const yMax = oy + (ny - 1) * sy;
  const zMax = oz + (nz - 1) * sz;
  if (axis === 'AXIAL') {
    const z = oz + index * sz;
    return { origin: [ox, oy, z], point1: [xMax, oy, z], point2: [ox, yMax, z] };
  }
  if (axis === 'SAGITTAL') {
    const x = ox + index * sx;
    return { origin: [x, oy, oz], point1: [x, yMax, oz], point2: [x, oy, zMax] };
  }
  const y = oy + index * sy;
  return { origin: [ox, y, oz], point1: [xMax, y, oz], point2: [ox, y, zMax] };
}

/** Build a translucent plane-mesh actor for one orthogonal slice at `index`. */
export function buildSliceActor(vi: VolumeInfo, axis: SliceAxis, index: number, opacity = SLICE_OPACITY): any {
  const c = planeCorners(vi, axis, index);
  const plane = vtkPlaneSource.newInstance({ xResolution: 1, yResolution: 1 });
  plane.setOrigin(c.origin as any);
  plane.setPoint1(c.point1 as any);
  plane.setPoint2(c.point2 as any);

  const mapper = vtkMapper.newInstance();
  mapper.setInputConnection(plane.getOutputPort());
  mapper.setScalarVisibility(false);

  const actor = vtkActor.newInstance();
  actor.setMapper(mapper);
  const prop = actor.getProperty();
  prop.setAmbient(1);   // flat colour, unaffected by scene lighting
  prop.setDiffuse(0);
  prop.setOpacity(opacity); // semi-transparent so the volume shows through
  return actor;
}
