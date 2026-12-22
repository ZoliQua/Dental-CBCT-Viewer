import { createContext, useCallback, useContext, useEffect, useReducer, useRef, type ReactNode, type Dispatch } from 'react';
import type { DicomStudyInfo, ViewportTool, LayoutMode, ViewMode, ProjectionMode, ImplantData, MeasurementLayer, AnatomyMarker, AnatomyType, ScanMesh, GuideParams, PanelConfig } from '@/types/dicom';
import { GUIDE_DEFAULTS, DEFAULT_PANEL, DEFAULT_IMPLANT_SYSTEM_ID, normalizePanelViews, normalizeOpgOrder, isIoScan } from '@/types/dicom';
import { loadViewPrefs, saveViewPrefs } from '@/core/viewPrefs';
import type { JawSide } from '@/core/jawSplit';
import type { Fiducial } from '@/core/fiducials';
import type { ParsedPlan } from '@/core/planIO';
import type { Volume3DQuality, Volume3DColormap } from '@/core/volume3DPreset';
import { gateAction, holdBack, applyFeatures, isHeldEmpty, withHeld, type HeldPlan } from '@/core/features';
import { reanchorAnatomy } from '@/core/anatomyAnchor';
import { useFeatures } from './FeaturesContext';

export interface ViewerState {
  isInitialized: boolean;
  isLoading: boolean;
  loadProgress: { loaded: number; total: number } | null;
  study: DicomStudyInfo | null;
  /** All loaded studies (the left-panel folder/series tree). `study` is the active one. */
  studies: DicomStudyInfo[];
  /** Per-study saved working set (volume + plan), so switching studies is instant and lossless. */
  studyPlans: Record<string, StudyPlan>;
  activeSeriesUID: string | null;
  activeTool: ViewportTool;
  layoutMode: LayoutMode;
  /** Panel assignment for the configurable 1+3 layout */
  panel: PanelConfig;
  volumeId: string | null;
  viewMode: ViewMode;
  currentSliceIndex: number;
  totalSlices: number;
  error: string | null;
  // Panoramic OPG state
  archCurveControlPoints: [number, number][] | null;
  panoramicSlabWidth: number;
  panoramicProjection: ProjectionMode;
  panoramicResolution: number; // mm per pixel along the curve
  // Cross-section state
  crossSectionPosition: number; // 0-1 normalized position along arch curve
  crossSectionTiltDeg: number;  // degrees, tilt of cross-section plane
  // Implant planning
  implants: ImplantData[];
  activeImplantId: string | null;
  implantPlacementMode: boolean;
  /** Implant whose edit popup is open (null = closed) */
  editingImplantId: string | null;
  // Right-side slide-in panels (one open at a time)
  activePanel: 'layers' | 'settings' | 'help' | 'patients' | 'intro' | null;
  // Left rail panels expanded? (patient, tools, layers, and the study/series
  // tree — each toggles independently; tools+layers share the outer panel
  // column, patient+series share the inner one)
  patientOpen: boolean;
  toolsOpen: boolean;
  layersOpen: boolean;
  seriesOpen: boolean;
  // Shared window/level (applies to panoramic, cross-section and MPR)
  windowLevel: { wc: number; ww: number };
  // Implant safety-margin halo (mm + color) and clearance thresholds (mm)
  safety: { marginMm: number; color: string; nerveMm: number; sinusMm: number; neighborMm: number };
  // Anatomy markers (nerve canal, sinus floor) + tracing mode
  anatomy: AnatomyMarker[];
  anatomyDrawMode: AnatomyType | null;
  activeAnatomyId: string | null;
  // Drill-guide (surgical template) export parameters
  guide: GuideParams;
  // Default implant system for newly placed implants
  defaultSystemId: string;
  // Imported scan meshes (geometry lives in scanMesh registry, not in state)
  scans: ScanMesh[];
  // Active landmark registration session (null = not registering)
  registration: RegistrationSession | null;
  // Editable report header fields (shown in the PDF report)
  report: ReportFields;
  // On-image display + overlay styling preferences
  display: DisplayConfig;
  /**
   * Which jaw the 3D view shows. Lives in shared state rather than in the
   * viewport because landmark picking has to respect the same cut — clicking a
   * jaw that has been clipped away must not return a point on it.
   */
  jawSide: JawSide;
  // Individual measurement layers (Cornerstone annotations + canvas drawings)
  measurements: MeasurementLayer[];
  /** Set when a plan file recorded for a different study was ignored (UI may warn) */
  planMismatch: boolean;
}

/** The per-study working set that is snapshotted/restored when switching studies. */
export type StudyPlan = Pick<
  ViewerState,
  | 'volumeId'
  | 'activeSeriesUID'
  | 'windowLevel'
  | 'implants'
  | 'anatomy'
  | 'measurements'
  | 'archCurveControlPoints'
  | 'scans'
  | 'registration'
  | 'activeImplantId'
  | 'editingImplantId'
  | 'activeAnatomyId'
  | 'anatomyDrawMode'
>;

export interface ReportFields {
  patientName: string;
  patientAge: string;
  patientBirthDate: string;
  quoteNumber: string;
  statusDescription: string;
  /** On-image text overrides (empty = use the DICOM value) */
  clinic: string;
  studyDate: string;
  seriesName: string;
}

/** On-image display + overlay styling preferences (Settings → General). */
export interface DisplayConfig {
  showName: boolean;
  showBirth: boolean;
  showDate: boolean;
  showClinic: boolean;
  /** Orientation label color (Axial/Sagittal/Coronal) */
  labelColor: string;
  /** Orientation label font size, px — separate for the main and the side views */
  labelSizeMain: number;
  labelSizeSide: number;
  labelAlign: 'left' | 'center' | 'right';
  /** On-image series/modality/slice-number toggles */
  showSeries: boolean;
  showModality: boolean;
  showSlice: boolean;
  /** Whether on-image data shows on the main (big) view only, or every view */
  scope: 'main' | 'all';
  /** 3D slice-plane opacity (0.05–1) */
  sliceOpacity: number;
  /** Default 3D volume preset (CT-Bone, …, or the custom "X-Ray") */
  preset3d: string;
  /** 3D render quality (volume-mapper sampling density) */
  quality3d: Volume3DQuality;
  /** 3D colormap (RGB transfer function tint) */
  colormap3d: Volume3DColormap;
  /**
   * When the arch curve changes, move nerve / sinus tracings with the
   * panoramic surface (same arch position and height; see core/anatomyAnchor).
   * Off by default: the tracings then stay where they were drawn in world
   * space, which is where the canal is, and the clearance checks use that.
   */
  anatomyFollowsArch: boolean;
}

export const DISPLAY_DEFAULTS: DisplayConfig = {
  showName: true,
  showBirth: true,
  showDate: true,
  showClinic: true,
  labelColor: '#fbbf24',
  labelSizeMain: 18,
  labelSizeSide: 14,
  labelAlign: 'center',
  showSeries: false,
  showModality: false,
  showSlice: true,
  scope: 'main',
  sliceOpacity: 0.2,
  preset3d: 'X-Ray',
  quality3d: 'medium',
  colormap3d: 'grayscale',
  anatomyFollowsArch: false,
};

/** One landmark pair (scan point + corresponding CBCT point), world mm. */
export interface RegPair {
  scan: [number, number, number] | null;
  cbct: [number, number, number] | null;
}

/** Active 3-point landmark registration session for one scan. */
export interface RegistrationSession {
  scanId: string;
  pairs: RegPair[];
  /** Which slot/side is currently awaiting a click, if any */
  picking: { slot: number; kind: 'scan' | 'cbct' } | null;
  /**
   * Radiopaque marker candidates found in the CT. They are proposals, not
   * answers — a restoration can look just like a bead — so they are drawn for
   * the operator to click, and a CBCT pick near one snaps to its centre.
   */
  fiducials: Fiducial[];
}

export type ViewerAction =
  | { type: 'SET_INITIALIZED' }
  | { type: 'SET_LOADING'; payload: boolean }
  | { type: 'SET_LOAD_PROGRESS'; payload: { loaded: number; total: number } }
  | { type: 'SET_STUDY'; payload: DicomStudyInfo }
  | { type: 'ADD_STUDIES'; payload: DicomStudyInfo[] }
  | { type: 'SET_ACTIVE_STUDY'; payload: string }
  | { type: 'REMOVE_STUDY'; payload: string }
  | { type: 'SET_ACTIVE_SERIES'; payload: string }
  | { type: 'SET_ACTIVE_TOOL'; payload: ViewportTool }
  | { type: 'SET_LAYOUT_MODE'; payload: LayoutMode }
  | { type: 'SET_PANEL'; payload: Partial<PanelConfig> }
  | { type: 'SET_VOLUME_ID'; payload: string }
  | { type: 'SET_VIEW_MODE'; payload: ViewMode }
  | { type: 'SET_SLICE_INFO'; payload: { index: number; total: number } }
  | { type: 'SET_ERROR'; payload: string | null }
  | { type: 'SET_ARCH_CURVE'; payload: [number, number][] }
  | { type: 'SET_PANORAMIC_SLAB'; payload: number }
  | { type: 'SET_PANORAMIC_PROJECTION'; payload: ProjectionMode }
  | { type: 'SET_PANORAMIC_RESOLUTION'; payload: number }
  | { type: 'SET_CROSS_SECTION_POSITION'; payload: number }
  | { type: 'SET_CROSS_SECTION_TILT'; payload: number }
  | { type: 'ADD_IMPLANT'; payload: ImplantData }
  | { type: 'UPDATE_IMPLANT'; payload: ImplantData }
  | { type: 'REMOVE_IMPLANT'; payload: string }
  | { type: 'SET_ACTIVE_IMPLANT'; payload: string | null }
  | { type: 'SET_IMPLANT_PLACEMENT_MODE'; payload: boolean }
  | { type: 'SET_EDITING_IMPLANT'; payload: string | null }
  | { type: 'SET_ACTIVE_PANEL'; payload: 'layers' | 'settings' | 'help' | 'patients' | 'intro' | null }
  | { type: 'TOGGLE_PANEL'; payload: 'layers' | 'settings' | 'help' | 'patients' | 'intro' }
  | { type: 'TOGGLE_PATIENT' }
  | { type: 'TOGGLE_TOOLS' }
  | { type: 'TOGGLE_LAYERS' }
  | { type: 'TOGGLE_SERIES' }
  | { type: 'SET_WINDOW_LEVEL'; payload: { wc: number; ww: number } }
  | { type: 'SET_SAFETY'; payload: Partial<{ marginMm: number; color: string; nerveMm: number; sinusMm: number; neighborMm: number }> }
  | { type: 'SET_GUIDE'; payload: Partial<GuideParams> }
  /** Internal: the implants and guide after an edition switch (see core/features applyFeatures). */
  | { type: 'SET_FEATURE_PLAN'; payload: { implants: ImplantData[]; guide: GuideParams } }
  | { type: 'SET_DEFAULT_SYSTEM'; payload: string }
  | { type: 'SET_REPORT'; payload: Partial<ReportFields> }
  | { type: 'SET_DISPLAY'; payload: Partial<DisplayConfig> }
  | { type: 'SET_JAW_SIDE'; payload: JawSide }
  | { type: 'ADD_ANATOMY'; payload: AnatomyMarker }
  | { type: 'UPDATE_ANATOMY'; payload: AnatomyMarker }
  | { type: 'REMOVE_ANATOMY'; payload: string }
  | { type: 'SET_ANATOMY_DRAW_MODE'; payload: AnatomyType | null }
  | { type: 'SET_ACTIVE_ANATOMY'; payload: string | null }
  | { type: 'ADD_SCAN'; payload: ScanMesh }
  | { type: 'UPDATE_SCAN'; payload: ScanMesh }
  | { type: 'REMOVE_SCAN'; payload: string }
  | { type: 'START_REGISTRATION'; payload: string }
  | { type: 'SET_REG_PICKING'; payload: { slot: number; kind: 'scan' | 'cbct' } | null }
  | { type: 'SET_REG_POINT'; payload: { slot: number; kind: 'scan' | 'cbct'; point: [number, number, number] } }
  | { type: 'SET_REG_FIDUCIALS'; payload: Fiducial[] }
  | { type: 'ADD_REG_PAIR' }
  | { type: 'REMOVE_REG_PAIR'; payload: number }
  | { type: 'END_REGISTRATION' }
  | { type: 'LOAD_PLAN'; payload: ParsedPlan }
  | { type: 'ADD_MEASUREMENT'; payload: MeasurementLayer }
  | { type: 'UPDATE_MEASUREMENT'; payload: MeasurementLayer }
  | { type: 'REMOVE_MEASUREMENT'; payload: string }
  | { type: 'RESET' };

/**
 * Landmark pairs a registration may use. Three is the minimum a rigid transform
 * needs; more is better, because each pair carries the operator's click error
 * and a least-squares fit averages it down.
 */
export const MIN_REG_PAIRS = 3;
export const MAX_REG_PAIRS = 8;

/**
 * Apply a plan's saved scans to the ones this session already has.
 *
 * A plan stores descriptors, not geometry, so loading one must not simply
 * replace the list: the common case is a plan reopened *after* the meshes have
 * been imported again, and overwriting would drop the loaded geometry in favour
 * of entries pointing at nothing. Matching on the file name instead means the
 * saved registration lands back on the mesh it was measured for, whatever id it
 * was given this time.
 *
 * A saved scan with no file loaded is kept anyway, as a placeholder: it is how
 * the UI can say which file to re-import to get the registration back. A loaded
 * scan the plan has never heard of is left alone.
 *
 * Exported for unit tests.
 */
export function mergePlanScans(current: ScanMesh[], saved: ScanMesh[]): ScanMesh[] {
  const taken = new Set<string>();
  const out = current.map((c) => {
    if (!c.fileName) return c;
    const match = saved.find((p) => p.fileName === c.fileName && !taken.has(p.id));
    if (!match) return c;
    taken.add(match.id);
    // Keep this session's id — the geometry registry is keyed by it.
    return { ...match, id: c.id };
  });
  for (const p of saved) if (!taken.has(p.id)) out.push(p);
  return out;
}

/** Exported for unit tests. */
export const initialState: ViewerState = {
  isInitialized: false,
  isLoading: false,
  loadProgress: null,
  study: null,
  studies: [],
  studyPlans: {},
  activeSeriesUID: null,
  activeTool: 'windowLevel',
  layoutMode: '1+3',
  panel: DEFAULT_PANEL,
  volumeId: null,
  viewMode: 'AXIAL' as ViewMode,
  currentSliceIndex: 0,
  totalSlices: 0,
  error: null,
  archCurveControlPoints: null,
  panoramicSlabWidth: 20,
  panoramicProjection: 'AVG' as ProjectionMode,
  panoramicResolution: 0.3,
  crossSectionPosition: 0.5,
  crossSectionTiltDeg: 0,
  implants: [],
  activeImplantId: null,
  implantPlacementMode: false,
  editingImplantId: null,
  activePanel: null,
  patientOpen: false,
  toolsOpen: false,
  layersOpen: false,
  seriesOpen: true,
  windowLevel: { wc: 300, ww: 2500 },
  safety: { marginMm: 1, color: '#ff3c3c', nerveMm: 2, sinusMm: 1, neighborMm: 3 },
  guide: { ...GUIDE_DEFAULTS },
  defaultSystemId: DEFAULT_IMPLANT_SYSTEM_ID,
  jawSide: 'both' as JawSide,
  anatomy: [],
  anatomyDrawMode: null,
  activeAnatomyId: null,
  scans: [],
  registration: null,
  // Empty defaults: real DICOM metadata must flow through (consumers fall back
  // to study values via `report?.field?.trim() || study?.field`); placeholders
  // here would override genuine patient data in exports.
  report: { patientName: '', patientAge: '', patientBirthDate: '', quoteNumber: '', statusDescription: '', clinic: '', studyDate: '', seriesName: '' },
  display: DISPLAY_DEFAULTS,
  measurements: [],
  planMismatch: false,
};

// World-space plan data is bound to one study/frame of reference — cleared
// whenever the active study or series changes (never carried across).
const PLAN_RESET = {
  volumeId: null,
  implants: [] as ImplantData[],
  anatomy: [] as AnatomyMarker[],
  measurements: [] as MeasurementLayer[],
  archCurveControlPoints: null,
  scans: [] as ScanMesh[],
  registration: null,
  activeImplantId: null,
  editingImplantId: null,
  activeAnatomyId: null,
  anatomyDrawMode: null,
} as const;

/** Append/replace studies by studyInstanceUID, preserving order (existing first). */
function upsertStudies(list: DicomStudyInfo[], incoming: DicomStudyInfo[]): DicomStudyInfo[] {
  const byUid = new Map(list.map((s) => [s.studyInstanceUID, s]));
  const order = list.map((s) => s.studyInstanceUID);
  for (const s of incoming) {
    if (!byUid.has(s.studyInstanceUID)) order.push(s.studyInstanceUID);
    byUid.set(s.studyInstanceUID, s);
  }
  return order.map((uid) => byUid.get(uid)!);
}

/** Extract the active study's working set (volume + plan) for later restore. */
function snapshotStudyPlan(state: ViewerState): StudyPlan {
  return {
    volumeId: state.volumeId,
    activeSeriesUID: state.activeSeriesUID,
    windowLevel: state.windowLevel,
    implants: state.implants,
    anatomy: state.anatomy,
    measurements: state.measurements,
    archCurveControlPoints: state.archCurveControlPoints,
    scans: state.scans,
    registration: state.registration,
    activeImplantId: state.activeImplantId,
    editingImplantId: state.editingImplantId,
    activeAnatomyId: state.activeAnatomyId,
    anatomyDrawMode: state.anatomyDrawMode,
  };
}

/**
 * Make `target` the active study: snapshot the outgoing study's working set into
 * studyPlans, then restore the target's saved plan (instant, lossless switch) or
 * start it fresh. A same-study re-dispatch keeps the current working set.
 */
function activateStudy(state: ViewerState, target: DicomStudyInfo, studiesNext: DicomStudyInfo[]): ViewerState {
  const currentUID = state.study?.studyInstanceUID ?? null;
  const targetUID = target.studyInstanceUID;
  const base = {
    ...state,
    studies: studiesNext,
    study: target,
    isLoading: false,
    loadProgress: null,
    planMismatch: false,
  };
  if (currentUID === targetUID) return base; // same-study re-dispatch: keep plan

  const studyPlans = currentUID
    ? { ...state.studyPlans, [currentUID]: snapshotStudyPlan(state) }
    : state.studyPlans;
  const saved = studyPlans[targetUID];
  return saved
    ? { ...base, studyPlans, ...saved }
    : { ...base, studyPlans, ...PLAN_RESET, activeSeriesUID: target.series[0]?.seriesInstanceUID ?? null };
}

// Exported for unit tests (reducer behavior is exercised directly).
export function viewerReducer(state: ViewerState, action: ViewerAction): ViewerState {
  switch (action.type) {
    case 'SET_INITIALIZED':
      return { ...state, isInitialized: true };
    case 'SET_LOADING':
      return { ...state, isLoading: action.payload, error: null, loadProgress: null };
    case 'SET_LOAD_PROGRESS':
      return { ...state, loadProgress: action.payload };
    case 'SET_STUDY':
      // Single load (sample / native CT): upsert into the tree and activate,
      // preserving any previously-saved per-study plan.
      return activateStudy(state, action.payload, upsertStudies(state.studies, [action.payload]));
    case 'ADD_STUDIES': {
      if (action.payload.length === 0) return state;
      // The newest load becomes the active study; the tree keeps the rest.
      return activateStudy(state, action.payload[0], upsertStudies(state.studies, action.payload));
    }
    case 'SET_ACTIVE_STUDY': {
      if (action.payload === state.study?.studyInstanceUID) return state;
      const study = state.studies.find((s) => s.studyInstanceUID === action.payload);
      if (!study) return state;
      return activateStudy(state, study, state.studies);
    }
    case 'REMOVE_STUDY': {
      const uid = action.payload;
      const studies = state.studies.filter((s) => s.studyInstanceUID !== uid);
      const studyPlans = { ...state.studyPlans };
      delete studyPlans[uid];
      // Removing a non-active study: just drop it from the tree.
      if (state.study?.studyInstanceUID !== uid) return { ...state, studies, studyPlans };
      // Removing the active study with none left → back to landing (keep prefs).
      if (studies.length === 0) return { ...initialState, isInitialized: state.isInitialized, display: state.display };
      // Otherwise activate the first remaining study (restore its saved plan).
      const next = studies[0];
      const saved = studyPlans[next.studyInstanceUID];
      const base = { ...state, studies, studyPlans, study: next, planMismatch: false };
      return saved
        ? { ...base, ...saved }
        : { ...base, ...PLAN_RESET, activeSeriesUID: next.series[0]?.seriesInstanceUID ?? null };
    }
    case 'SET_ACTIVE_SERIES': {
      if (action.payload === state.activeSeriesUID) return state;
      // M2: plan geometry lives in world coordinates. DicomSeriesInfo does not
      // carry FrameOfReferenceUID, so we cannot prove two series of one study
      // share a frame of reference — conservatively clear world-space plan data
      // on any series switch (scans stay: they are registered separately and
      // are not part of the persisted plan).
      return {
        ...state,
        activeSeriesUID: action.payload,
        volumeId: null,
        implants: [],
        anatomy: [],
        measurements: [],
        archCurveControlPoints: null,
        activeImplantId: null,
        editingImplantId: null,
        activeAnatomyId: null,
        anatomyDrawMode: null,
      };
    }
    case 'SET_ACTIVE_TOOL':
      return { ...state, activeTool: action.payload };
    case 'SET_LAYOUT_MODE':
      return { ...state, layoutMode: action.payload, viewMode: 'AXIAL' };
    case 'SET_PANEL': {
      const merged = { ...state.panel, ...action.payload };
      const norm = normalizePanelViews(merged.big, merged.small);
      return {
        ...state,
        panel: { ...merged, big: norm.big, small: norm.small, opgOrder: normalizeOpgOrder(merged.opgOrder) },
      };
    }
    case 'SET_VOLUME_ID':
      return { ...state, volumeId: action.payload };
    case 'SET_VIEW_MODE':
      return { ...state, viewMode: action.payload };
    case 'SET_SLICE_INFO':
      return { ...state, currentSliceIndex: action.payload.index, totalSlices: action.payload.total };
    case 'SET_ERROR':
      return { ...state, error: action.payload, isLoading: false, loadProgress: null };
    case 'SET_ARCH_CURVE':
      // By default nerve / sinus tracings stay where they were drawn in world
      // space. With display.anatomyFollowsArch on they move with the
      // panoramic surface instead (same arch position and height), in the
      // same update, so the panoramic is recomputed once (see
      // core/anatomyAnchor). A plan load sets curve and anatomy together and
      // is left as saved.
      return {
        ...state,
        archCurveControlPoints: action.payload,
        anatomy: state.display.anatomyFollowsArch
          ? reanchorAnatomy(state.anatomy, state.archCurveControlPoints, action.payload)
          : state.anatomy,
      };
    case 'SET_PANORAMIC_SLAB':
      return { ...state, panoramicSlabWidth: action.payload };
    case 'SET_PANORAMIC_PROJECTION':
      return { ...state, panoramicProjection: action.payload };
    case 'SET_PANORAMIC_RESOLUTION':
      return { ...state, panoramicResolution: action.payload };
    case 'SET_CROSS_SECTION_POSITION':
      return { ...state, crossSectionPosition: action.payload };
    case 'SET_CROSS_SECTION_TILT':
      return { ...state, crossSectionTiltDeg: action.payload };
    case 'ADD_IMPLANT':
      // Keep placement mode on so several implants can be dropped in a row;
      // the user exits with Esc or by toggling the "+ Implant" button.
      return { ...state, implants: [...state.implants, action.payload], activeImplantId: action.payload.id };
    case 'UPDATE_IMPLANT':
      return { ...state, implants: state.implants.map(imp => imp.id === action.payload.id ? action.payload : imp) };
    case 'REMOVE_IMPLANT':
      return {
        ...state,
        implants: state.implants.filter(imp => imp.id !== action.payload),
        activeImplantId: state.activeImplantId === action.payload ? null : state.activeImplantId,
        editingImplantId: state.editingImplantId === action.payload ? null : state.editingImplantId,
      };
    case 'SET_ACTIVE_IMPLANT':
      return { ...state, activeImplantId: action.payload };
    case 'SET_IMPLANT_PLACEMENT_MODE':
      return { ...state, implantPlacementMode: action.payload };
    case 'SET_EDITING_IMPLANT':
      return { ...state, editingImplantId: action.payload };
    case 'SET_ACTIVE_PANEL':
      return { ...state, activePanel: action.payload };
    case 'TOGGLE_PANEL':
      return { ...state, activePanel: state.activePanel === action.payload ? null : action.payload };
    case 'TOGGLE_PATIENT':
      return { ...state, patientOpen: !state.patientOpen };
    case 'TOGGLE_TOOLS':
      return { ...state, toolsOpen: !state.toolsOpen };
    case 'TOGGLE_LAYERS':
      return { ...state, layersOpen: !state.layersOpen };
    case 'TOGGLE_SERIES':
      return { ...state, seriesOpen: !state.seriesOpen };
    case 'SET_WINDOW_LEVEL':
      return { ...state, windowLevel: action.payload };
    case 'SET_SAFETY':
      return { ...state, safety: { ...state.safety, ...action.payload } };
    case 'SET_GUIDE':
      return { ...state, guide: { ...state.guide, ...action.payload } };
    case 'SET_FEATURE_PLAN': {
      const { implants, guide } = action.payload;
      const has = (id: string | null) => id !== null && implants.some((i) => i.id === id);
      return {
        ...state,
        implants,
        guide,
        activeImplantId: has(state.activeImplantId) ? state.activeImplantId : null,
        editingImplantId: has(state.editingImplantId) ? state.editingImplantId : null,
      };
    }
    case 'SET_DEFAULT_SYSTEM':
      return { ...state, defaultSystemId: action.payload };
    case 'ADD_ANATOMY':
      return { ...state, anatomy: [...state.anatomy, action.payload], activeAnatomyId: action.payload.id };
    case 'UPDATE_ANATOMY':
      return { ...state, anatomy: state.anatomy.map(a => a.id === action.payload.id ? action.payload : a) };
    case 'REMOVE_ANATOMY':
      return {
        ...state,
        anatomy: state.anatomy.filter(a => a.id !== action.payload),
        activeAnatomyId: state.activeAnatomyId === action.payload ? null : state.activeAnatomyId,
      };
    case 'SET_ANATOMY_DRAW_MODE':
      return { ...state, anatomyDrawMode: action.payload };
    case 'SET_ACTIVE_ANATOMY':
      return { ...state, activeAnatomyId: action.payload };
    case 'ADD_SCAN': {
      // A restored plan can be waiting for this very file: the autosave is
      // applied as soon as the study is known, which is before the sample's
      // own scans arrive. Without this the two would sit in the list side by
      // side — one with the geometry, one with the registration. The arriving
      // scan brings the mesh, the waiting entry brings the saved pose.
      const waiting = action.payload.fileName
        ? state.scans.find((sc) => sc.fileName === action.payload.fileName && sc.id !== action.payload.id)
        : undefined;
      if (waiting) {
        return {
          ...state,
          scans: state.scans.map((sc) => sc.id === waiting.id ? { ...waiting, id: action.payload.id } : sc),
        };
      }
      return { ...state, scans: [...state.scans, action.payload] };
    }
    case 'UPDATE_SCAN':
      return { ...state, scans: state.scans.map(s => s.id === action.payload.id ? action.payload : s) };
    case 'REMOVE_SCAN': {
      const scans = state.scans.filter(s => s.id !== action.payload);
      return {
        ...state,
        scans,
        // The IO view has nothing to show once the last arch scan is gone, and
        // its switcher button disappears with it — leave it rather than strand
        // the user in a layout they can no longer navigate back to.
        layoutMode: state.layoutMode === 'IO3D' && !scans.some(s => isIoScan(s.type)) ? '1+3' : state.layoutMode,
        registration: state.registration?.scanId === action.payload ? null : state.registration,
      };
    }
    case 'SET_REG_FIDUCIALS':
      if (!state.registration) return state;
      return { ...state, registration: { ...state.registration, fiducials: action.payload } };
    case 'ADD_REG_PAIR': {
      // More pairs, better fit: a rigid Kabsch solve averages out the operator's
      // click error, which falls roughly as 1/√N. Capped so the panel stays a
      // panel.
      if (!state.registration || state.registration.pairs.length >= MAX_REG_PAIRS) return state;
      return {
        ...state,
        registration: { ...state.registration, pairs: [...state.registration.pairs, { scan: null, cbct: null }] },
      };
    }
    case 'REMOVE_REG_PAIR': {
      const reg = state.registration;
      if (!reg || reg.pairs.length <= MIN_REG_PAIRS) return state;
      return {
        ...state,
        registration: {
          ...reg,
          pairs: reg.pairs.filter((_, i) => i !== action.payload),
          // The picking slot indexes into the array that just changed.
          picking: null,
        },
      };
    }
    case 'START_REGISTRATION':
      return {
        ...state,
        registration: {
          scanId: action.payload,
          pairs: Array.from({ length: MIN_REG_PAIRS }, () => ({ scan: null, cbct: null })),
          fiducials: [],
          picking: null,
        },
      };
    case 'SET_REG_PICKING':
      return state.registration ? { ...state, registration: { ...state.registration, picking: action.payload } } : state;
    case 'SET_REG_POINT': {
      if (!state.registration) return state;
      const pairs = state.registration.pairs.map((p, i) =>
        i === action.payload.slot ? { ...p, [action.payload.kind]: action.payload.point } : p);
      return { ...state, registration: { ...state.registration, pairs, picking: null } };
    }
    case 'END_REGISTRATION':
      return { ...state, registration: null };
    case 'LOAD_PLAN': {
      // C2: never silently apply a plan recorded for a different study — the
      // world-space coordinates would land on the wrong patient. Surface the
      // mismatch (planMismatch flag) so the UI can ask for confirmation later.
      const planUID = action.payload.studyInstanceUID;
      if (planUID && state.study && planUID !== state.study.studyInstanceUID) {
        console.warn('[DQ-DICOM] Plan ignored: recorded for a different study', planUID);
        return { ...state, planMismatch: true };
      }
      // Replace the persistable slices in one shot; clear transient selection
      const { studyInstanceUID: _ignored, ...plan } = action.payload;
      return {
        ...state,
        ...plan,
        scans: mergePlanScans(state.scans, plan.scans),
        planMismatch: false,
        activeImplantId: null,
        editingImplantId: null,
        activeAnatomyId: null,
        anatomyDrawMode: null,
        implantPlacementMode: false,
      };
    }
    case 'SET_REPORT':
      return { ...state, report: { ...state.report, ...action.payload } };
    case 'SET_JAW_SIDE':
      return { ...state, jawSide: action.payload };
    case 'SET_DISPLAY':
      return { ...state, display: { ...state.display, ...action.payload } };
    case 'ADD_MEASUREMENT':
      return { ...state, measurements: [...state.measurements, action.payload] };
    case 'UPDATE_MEASUREMENT':
      return { ...state, measurements: state.measurements.map(m => m.id === action.payload.id ? action.payload : m) };
    case 'REMOVE_MEASUREMENT':
      return { ...state, measurements: state.measurements.filter(m => m.id !== action.payload) };
    case 'RESET':
      return { ...initialState, isInitialized: state.isInitialized };
    default:
      return state;
  }
}

const ViewerContext = createContext<{
  state: ViewerState;
  dispatch: Dispatch<ViewerAction>;
  /** Puts back what a disabled feature holds for the active study (autosave / host plan API). */
  withHeldPlan: <P extends { implants: ImplantData[]; guide: GuideParams }>(plan: P) => P;
} | null>(null);

export function ViewerProvider({ children }: { children: ReactNode }) {
  // Start from the user's remembered layout (see core/viewPrefs). A host that
  // passes `initialLayout` still wins: App applies it once after mount.
  const [state, rawDispatch] = useReducer(viewerReducer, initialState, (init) => {
    const prefs = loadViewPrefs();
    return { ...init, layoutMode: prefs.layoutMode, panel: prefs.panel, jawSide: prefs.jawSide };
  });

  // Every action passes the edition's feature gate first (core/features), so a
  // disabled feature's data cannot arrive by any route — UI, plan file,
  // autosave or the imperative API. The ref keeps dispatch's identity stable.
  const features = useFeatures();
  const featuresRef = useRef(features);
  featuresRef.current = features;
  const stateRef = useRef(state);
  stateRef.current = state;

  // What a disabled feature took out of each study's plan (by study UID; ''
  // before any study is open). Held, not deleted: the autosave and the host's
  // plan callbacks still persist it, and it comes back when the feature does.
  const heldRef = useRef(new Map<string, HeldPlan>());
  const setHeld = (key: string, h: HeldPlan) => {
    if (isHeldEmpty(h)) heldRef.current.delete(key);
    else heldRef.current.set(key, h);
  };

  const dispatch = useCallback<Dispatch<ViewerAction>>((action) => {
    const f = featuresRef.current;
    const current = stateRef.current.study?.studyInstanceUID ?? '';
    if (action.type === 'RESET') heldRef.current.clear();
    if (action.type === 'REMOVE_STUDY') heldRef.current.delete(action.payload);
    if (action.type === 'SET_ACTIVE_SERIES' && action.payload !== stateRef.current.activeSeriesUID) {
      // Held implants are in world coordinates like the shown ones, which the
      // reducer clears on a series switch (M2): they must not come back on
      // another series. The guide settings carry no geometry and stay.
      const held = heldRef.current.get(current);
      if (held) setHeld(current, { implants: [], guided: {}, guide: held.guide });
    }
    if (action.type === 'LOAD_PLAN') {
      const planUID = action.payload.studyInstanceUID;
      // A plan for another study is refused by the reducer: leave the held data alone.
      if (!(planUID && current && planUID !== current)) {
        const { plan, held } = holdBack(action.payload, f);
        setHeld(current, held);
        rawDispatch({ ...action, payload: plan });
        return;
      }
    }
    const gated = gateAction(action, f);
    if (gated) rawDispatch(gated);
  }, []);

  // A host switching a feature off or on, or another study becoming active:
  // hold back what the edition cannot show, and give back what it can again.
  const studyKey = state.study?.studyInstanceUID ?? '';
  useEffect(() => {
    const s = stateRef.current;
    const f = featuresRef.current;
    const { plan, held } = applyFeatures({ implants: s.implants, guide: s.guide }, heldRef.current.get(studyKey), f);
    setHeld(studyKey, held);
    if (!f.implantPlanning && s.implantPlacementMode) rawDispatch({ type: 'SET_IMPLANT_PLACEMENT_MODE', payload: false });
    const changed = plan.guide !== s.guide || plan.implants.length !== s.implants.length
      || plan.implants.some((imp, i) => imp !== s.implants[i]);
    if (changed) rawDispatch({ type: 'SET_FEATURE_PLAN', payload: { implants: plan.implants, guide: plan.guide } });
  }, [features.implantPlanning, features.drillGuide, studyKey]);

  /** The plan with this study's held data put back in, for persistence. */
  const withHeldPlan = useCallback(<P extends { implants: ImplantData[]; guide: GuideParams }>(p: P): P =>
    withHeld(p, heldRef.current.get(stateRef.current.study?.studyInstanceUID ?? '')), []);

  // Remember the arrangement whenever it changes.
  useEffect(() => {
    saveViewPrefs({ layoutMode: state.layoutMode, panel: state.panel, jawSide: state.jawSide });
  }, [state.layoutMode, state.panel, state.jawSide]);

  return (
    <ViewerContext.Provider value={{ state, dispatch, withHeldPlan }}>
      {children}
    </ViewerContext.Provider>
  );
}

export function useViewer() {
  const context = useContext(ViewerContext);
  if (!context) throw new Error('useViewer must be used within ViewerProvider');
  return context;
}
