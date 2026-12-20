import { useCallback, useRef } from 'react';
import { useViewer } from '@/context/ViewerContext';
import { useI18n } from '@/i18n/I18nContext';
import { ensureCornerstone } from '@/core/ensureCornerstone';

export function useDicomLoader() {
  const { state, dispatch } = useViewer();
  const { t } = useI18n();
  // Generation counter: progress/results from a superseded load are ignored
  // (last-started load wins).
  const loadTokenRef = useRef(0);

  const loadFiles = useCallback(
    async (selected: File[]) => {
      const token = ++loadTokenRef.current;
      const stale = () => loadTokenRef.current !== token;
      dispatch({ type: 'SET_LOADING', payload: true });

      try {
        // Cornerstone + the DICOM/native parsers load on demand (see
        // ensureCornerstone) so the landing page stays light.
        await ensureCornerstone();
        const [{ parseDicomFiles }, { importNativeVolume, expandZipArchives }] = await Promise.all([
          import('@/core/dicomLoader'),
          import('@/core/import'),
        ]);
        if (stale()) return;
        // ZIP archives (a zipped study, or an export such as Vatech's
        // DCM_FILE.CT) are unpacked first, so their content takes the same
        // route as a folder: native detection, then DICOM.
        const files = await expandZipArchives(selected, (done, total) => {
          if (!stale()) dispatch({ type: 'SET_LOAD_PROGRESS', payload: { loaded: done, total } });
        });
        if (stale()) return;
        const fromArchive = new Set(files.filter((f) => !selected.includes(f)));
        // Native (non-DICOM) CT exports first — GALILEOS / OneVolume folders.
        const native = await importNativeVolume(files, (pct) => {
          if (!stale()) dispatch({ type: 'SET_LOAD_PROGRESS', payload: { loaded: pct, total: 100 } });
        });
        if (stale()) return;
        if (native) {
          dispatch({ type: 'SET_STUDY', payload: native.study });
          dispatch({ type: 'SET_WINDOW_LEVEL', payload: native.windowLevel });
          dispatch({ type: 'SET_VOLUME_ID', payload: native.volumeId });
          return;
        }

        // Otherwise treat the selection as DICOM (.dcm, .dicom, or no extension).
        // An archive's content is all tried: exporters name slices freely
        // (.IMA, .CT…), and the parser skips whatever is not DICOM.
        const dicomFiles = files.filter((f) => {
          const name = f.name.toLowerCase();
          return fromArchive.has(f) || name.endsWith('.dcm') || name.endsWith('.dicom') || !name.includes('.');
        });
        if (dicomFiles.length === 0) {
          dispatch({ type: 'SET_ERROR', payload: t('error.noDicom') });
          return;
        }

        const study = await parseDicomFiles(dicomFiles, (loaded, total) => {
          if (!stale()) dispatch({ type: 'SET_LOAD_PROGRESS', payload: { loaded, total } });
        });
        if (stale()) return;
        if (study) {
          // Append to the study tree (accumulate multiple loaded CTs); the new
          // load becomes the active study.
          dispatch({ type: 'ADD_STUDIES', payload: [study] });
        } else {
          // Every file failed to parse — say so plainly instead of the generic failure.
          dispatch({
            type: 'SET_ERROR',
            payload: t('error.loadError', {
              msg: `no readable DICOM files (${dicomFiles.length} skipped)`,
            }),
          });
        }
      } catch (err) {
        if (stale()) return;
        dispatch({
          type: 'SET_ERROR',
          payload: t('error.loadError', { msg: err instanceof Error ? err.message : String(err) }),
        });
      }
    },
    [dispatch, t],
  );

  return {
    loadFiles,
    isLoading: state.isLoading,
    loadProgress: state.loadProgress,
    error: state.error,
    study: state.study,
  };
}
