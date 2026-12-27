/**
 * Links window/level (contrast) across all views. The panoramic and
 * cross-section already read state.windowLevel; this keeps the three Cornerstone
 * MPR viewports in sync with it both ways. Loop-safe: an `applying` flag blocks
 * the echo from our own updates, listeners attach once per volume/layout (not on
 * every W/L change), and a threshold ignores sub-2 HU jitter.
 *
 * While a volume is being set, Cornerstone (5.x) applies the file's own
 * window (e.g. 1000/3999) and announces it with VOI_MODIFIED, both during
 * setVolumes and again later once the default VOI is computed. Those are not
 * the user's doing, so they must not overwrite state.windowLevel (the app's
 * dental default, or a W/L restored with a saved plan). Each MPR viewport is
 * therefore "adopted" only when its volume has arrived: it then receives the
 * state W/L (a setVOI also cancels Cornerstone's pending late default), and
 * from then on its VOI changes count as the user's.
 */

import { useEffect, useRef } from 'react';
import { getRenderingEngine, Enums } from '@cornerstonejs/core';
import { useViewer } from '@/context/ViewerContext';
import { RENDERING_ENGINE_ID, VP_AXIAL, VP_SAGITTAL, VP_CORONAL } from '@/core/constants';

const MPR_IDS = [VP_AXIAL, VP_SAGITTAL, VP_CORONAL];

export function WindowLevelSync() {
  const { state, dispatch } = useViewer();
  const wlRef = useRef(state.windowLevel);
  wlRef.current = state.windowLevel;
  const applyingRef = useRef(false);

  // state.windowLevel → MPR viewports
  useEffect(() => {
    const engine = getRenderingEngine(RENDERING_ENGINE_ID);
    if (!engine) return;
    const { wc, ww } = state.windowLevel;
    applyingRef.current = true;
    const range = { lower: wc - ww / 2, upper: wc + ww / 2 };
    for (const id of MPR_IDS) {
      const vp = engine.getViewport(id) as any;
      try { vp?.setProperties?.({ voiRange: range }); vp?.render?.(); } catch { /* not ready */ }
    }
    const t = window.setTimeout(() => { applyingRef.current = false; }, 60);
    return () => window.clearTimeout(t);
  }, [state.windowLevel.wc, state.windowLevel.ww]);

  // MPR viewport W/L drag → state.windowLevel (listeners attach once per volume)
  useEffect(() => {
    const engine = getRenderingEngine(RENDERING_ENGINE_ID);
    if (!engine) return;
    const volumeId = state.volumeId;
    const cleanups: Array<() => void> = [];
    for (const id of MPR_IDS) {
      const vp = engine.getViewport(id) as any;
      const el = vp?.element as HTMLElement | undefined;
      if (!el) continue;

      const applyState = () => {
        const { wc, ww } = wlRef.current;
        applyingRef.current = true;
        try { vp.setProperties?.({ voiRange: { lower: wc - ww / 2, upper: wc + ww / 2 } }); vp.render?.(); } catch { /* not ready */ }
        window.setTimeout(() => { applyingRef.current = false; }, 60);
      };

      // Already showing this volume (e.g. the listeners re-attach after a
      // layout change) → adopted now; otherwise when the volume arrives.
      // The actor is the test: setVolumes registers the volume id before it
      // awaits the actor, so hasVolumeId() is already true mid-load.
      let adopted = !!volumeId
        && !!vp.getActors?.()?.some((a: { referencedId?: string }) => a.referencedId === volumeId);
      const onNewVolume = () => {
        adopted = true;
        applyState();
      };

      const onVoi = () => {
        if (!adopted || applyingRef.current) return;
        // getProperties() can return undefined while the actor is still being
        // created (VOI_MODIFIED fires mid-setup) → guard the whole chain.
        const voi = vp.getProperties?.()?.voiRange;
        if (!voi) return;
        const nWw = voi.upper - voi.lower;
        const nWc = (voi.upper + voi.lower) / 2;
        const cur = wlRef.current;
        if (Math.abs(nWw - cur.ww) > 2 || Math.abs(nWc - cur.wc) > 2) {
          applyingRef.current = true; // block the echo from the resulting apply
          dispatch({ type: 'SET_WINDOW_LEVEL', payload: { wc: nWc, ww: nWw } });
          window.setTimeout(() => { applyingRef.current = false; }, 60);
        }
      };
      el.addEventListener(Enums.Events.VOLUME_VIEWPORT_NEW_VOLUME, onNewVolume);
      el.addEventListener(Enums.Events.VOI_MODIFIED, onVoi);
      cleanups.push(() => {
        el.removeEventListener(Enums.Events.VOLUME_VIEWPORT_NEW_VOLUME, onNewVolume);
        el.removeEventListener(Enums.Events.VOI_MODIFIED, onVoi);
      });
    }
    return () => cleanups.forEach((f) => f());
  }, [dispatch, state.volumeId, state.layoutMode]);

  return null;
}
