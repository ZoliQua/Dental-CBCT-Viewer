import { describe, expect, it, vi } from 'vitest';

// The load callback gets only the event of the last frame processed.
let lastEvent: Record<string, unknown> = {};
vi.mock('@cornerstonejs/core', () => ({
  volumeLoader: {
    createAndCacheVolume: async () => ({ imageIds: ['a', 'b', 'c'], load: (cb: (e: unknown) => void) => cb(lastEvent) }),
  },
  setVolumesForViewports: vi.fn(),
  getRenderingEngines: () => [],
  cache: { removeVolumeLoadObject: vi.fn(), setImageSharedCacheKey: vi.fn() },
}));

const { createVolume } = await import('../src/core/volumeBuilder');

describe('createVolume', () => {
  it('resolves when every slice loaded, and protects every slice from eviction', async () => {
    lastEvent = { success: true, framesLoaded: 3, totalNumFrames: 3 };
    const id = await createVolume(['a', 'b', 'c']);
    const { cache } = await import('@cornerstonejs/core');
    expect(vi.mocked(cache.setImageSharedCacheKey).mock.calls).toEqual([['a', id], ['b', id], ['c', id]]);
  });

  it('rejects when the last frame failed', async () => {
    lastEvent = { success: false, imageId: 'c', framesLoaded: 2, totalNumFrames: 3 };
    await expect(createVolume(['a', 'b', 'c'])).rejects.toThrow(/could not be read/);
  });

  it('rejects when a middle slice failed but the last one loaded', async () => {
    lastEvent = { success: true, framesLoaded: 2, totalNumFrames: 3 };
    await expect(createVolume(['a', 'b', 'c'])).rejects.toThrow(/1 of 3 slices/);
  });
});
