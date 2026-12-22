/**
 * Synthetic CBCT-like image volumes, put into the real Cornerstone cache.
 *
 * Shared by cprVoxelAccess.test.ts and cprVoxelAccess.bench.ts. The volume is
 * built the way Cornerstone builds one from DICOM image ids: one cached image
 * per slice (Int16, signed, air at -1024 HU) and an image-volume voxel
 * manager on top (`createImageVolumeVoxelManager`), so `getAtIJK` goes
 * through exactly the code path a loaded study uses. No patient data: the
 * content is a deterministic phantom (a bony horseshoe plus noise).
 */

import { cache, utilities, type Types } from '@cornerstonejs/core';

export interface SyntheticVolume {
  volumeId: string;
  /** Same volume, but without `imageIds`: forces the generic getAtIJK path. */
  genericVolumeId: string;
  dims: [number, number, number];
  spacing: [number, number, number];
  origin: [number, number, number];
  imageIds: string[];
  dispose: () => void;
}

let counter = 0;

/** Deterministic PRNG (mulberry32), so failures are reproducible. */
function prng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSyntheticVolume(
  dims: [number, number, number],
  spacing: [number, number, number] = [0.25, 0.25, 0.25],
  origin: [number, number, number] = [-60, -40, 10],
): SyntheticVolume {
  const n = counter++;
  const [w, h, d] = dims;
  const rand = prng(1234 + n);
  const imageIds: string[] = [];
  const { VoxelManager } = utilities;

  for (let k = 0; k < d; k++) {
    const imageId = `synthetic${n}:${k}`;
    const pixels = new Int16Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        // Horseshoe "arch" of bone in the middle third of the slices: the
        // panoramic has real structure to sample, not just noise.
        const x = (i / w) * 2 - 1;
        const y = (j / h) * 2 - 1;
        const r = Math.hypot(x, y + 0.3);
        const onArch = Math.abs(r - 0.6) < 0.08 && y < 0.4 && k > d / 3 && k < (2 * d) / 3;
        const base = onArch ? 1500 : -1024;
        pixels[i + j * w] = base + Math.round((rand() - 0.5) * 200);
      }
    }
    const voxelManager = VoxelManager.createImageVoxelManager({ width: w, height: h, scalarData: pixels });
    cache.putImageSync(imageId, {
      imageId,
      voxelManager,
      sizeInBytes: pixels.byteLength,
      getPixelData: () => pixels,
    } as unknown as Types.IImage);
    imageIds.push(imageId);
  }

  const voxelManager = VoxelManager.createImageVolumeVoxelManager({ dimensions: dims, imageIds });
  const volume = {
    dimensions: dims,
    spacing,
    origin,
    direction: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    voxelManager,
    sizeInBytes: 0,
    removeFromCache: () => {},
  };
  const volumeId = `synthetic-volume-${n}`;
  const genericVolumeId = `synthetic-volume-generic-${n}`;
  cache.putVolumeSync(volumeId, { ...volume, volumeId, imageIds } as unknown as Types.IImageVolume);
  cache.putVolumeSync(genericVolumeId, { ...volume, volumeId: genericVolumeId } as unknown as Types.IImageVolume);

  return {
    volumeId,
    genericVolumeId,
    dims,
    spacing,
    origin,
    imageIds,
    dispose: () => {
      for (const id of [volumeId, genericVolumeId]) if (cache.getVolume(id)) cache.removeVolumeLoadObject(id);
      for (const id of imageIds) if (cache.getImage(id)) cache.removeImageLoadObject(id, { force: true });
    },
  };
}
