import { volumeLoader, setVolumesForViewports, getRenderingEngines, cache, type Types } from '@cornerstonejs/core';
import { VOLUME_ID_PREFIX } from './constants';

let volumeCounter = 0;

/**
 * Creates a streaming image volume from a list of image IDs.
 * Resolves when all frames have been loaded; rejects when any frame
 * permanently fails.
 *
 * Cornerstone calls the load callback once, with the event of the LAST frame
 * processed, so `success === false` alone misses a failure in the middle of
 * the series. Such a slice would read as 0 HU in the panoramic, the
 * cross-section and the bone-quality readout, a false soft-tissue band, so
 * the frame count is checked too.
 */
export async function createVolume(imageIds: string[]): Promise<string> {
  const volumeId = `${VOLUME_ID_PREFIX}${volumeCounter++}`;

  const volume = await volumeLoader.createAndCacheVolume(volumeId, { imageIds });

  return new Promise<string>((resolve, reject) => {
    // The callback fires once when all frames have been processed
    volume.load((...args: unknown[]) => {
      const evt = args[0] as {
        success?: boolean; imageId?: string; framesLoaded?: number; totalNumFrames?: number;
      } | undefined;
      const missing = evt && typeof evt.framesLoaded === 'number' && typeof evt.totalNumFrames === 'number'
        ? evt.totalNumFrames - evt.framesLoaded : 0;
      if (evt && evt.success === false) {
        reject(new Error(`Failed to load volume frame ${evt.imageId ?? ''} — image data could not be read`));
      } else if (missing > 0) {
        reject(new Error(`${missing} of ${evt!.totalNumFrames} slices could not be read — the volume is incomplete`));
      } else {
        // Cornerstone ties to the volume only the slices that were cached
        // when the volume was; slices loaded later stay evictable. With
        // several large studies open the cache (3 GB) could then drop slices
        // of an open volume, which then read as 0 HU. Tie them all.
        for (const id of volume.imageIds ?? []) cache.setImageSharedCacheKey(id, volumeId);
        resolve(volumeId);
      }
    });
  });
}

/**
 * Sets a volume on multiple viewports at once.
 */
export async function setVolumeOnViewports(
  renderingEngine: Types.IRenderingEngine,
  volumeId: string,
  viewportIds: string[],
): Promise<void> {
  await setVolumesForViewports(renderingEngine, [{ volumeId }], viewportIds);
}

/**
 * Drops a volume from the Cornerstone cache. Any viewport still showing it
 * loses its actor first: Cornerstone 5 expects the actors to go before the
 * cached volume they read from.
 */
export function releaseVolume(volumeId: string): void {
  for (const engine of getRenderingEngines() ?? []) {
    for (const vp of engine.getViewports()) {
      const uids = (vp.getActors() ?? [])
        .filter((a) => a.referencedId === volumeId)
        .map((a) => a.uid);
      if (!uids.length) continue;
      try {
        if ('removeVolumeActors' in vp) (vp as Types.IVolumeViewport).removeVolumeActors(uids);
        else vp.removeActors(uids);
      } catch { /* viewport already torn down */ }
    }
  }
  try { cache.removeVolumeLoadObject(volumeId); } catch { /* not cached */ }
}
