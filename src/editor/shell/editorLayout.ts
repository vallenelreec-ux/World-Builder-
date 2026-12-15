import type { BottomDockTab } from './BottomDock';

export const EDITOR_LAYOUT_STORAGE_KEY = 'iwstudio-v9-editor-layout-v1';

export type EditorLayoutPresetId =
  | 'default'
  | 'wide-viewport'
  | 'scene-editing'
  | 'asset-work'
  | 'diagnostics';

export type EditorLayoutPresetSelection = EditorLayoutPresetId | 'custom';

export type EditorLeftDockView = 'scene' | 'assets' | 'tools';
export type EditorRightDockTab = 'inspector' | 'context';

export interface EditorLayoutState {
  version: 1;
  preset: EditorLayoutPresetSelection;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  bottomDockOpen: boolean;
  leftDockWidth: number;
  rightDockWidth: number;
  bottomDockHeight: number;
  bottomDockTab: BottomDockTab;
  leftDockView: EditorLeftDockView;
  rightDockTab: EditorRightDockTab;
}

export interface EditorLayoutLimit {
  min: number;
  max: number;
}

export const EDITOR_LAYOUT_LIMITS: Record<'leftDockWidth' | 'rightDockWidth' | 'bottomDockHeight', EditorLayoutLimit> = {
  leftDockWidth: { min: 260, max: 560 },
  rightDockWidth: { min: 240, max: 480 },
  bottomDockHeight: { min: 120, max: 360 },
};

const clamp = (value: number, limit: EditorLayoutLimit): number =>
  Math.min(limit.max, Math.max(limit.min, Math.round(value)));

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isBottomDockTab = (value: unknown): value is BottomDockTab =>
  value === 'performance' ||
  value === 'console' ||
  value === 'history' ||
  value === 'jobs' ||
  value === 'assets' ||
  value === 'world' ||
  value === 'shortcuts';

const isLeftDockView = (value: unknown): value is EditorLeftDockView =>
  value === 'scene' || value === 'assets' || value === 'tools';

const isRightDockTab = (value: unknown): value is EditorRightDockTab =>
  value === 'inspector' || value === 'context';

export const DEFAULT_EDITOR_LAYOUT: EditorLayoutState = {
  version: 1,
  preset: 'default',
  leftDockOpen: true,
  rightDockOpen: true,
  bottomDockOpen: false,
  leftDockWidth: 360,
  rightDockWidth: 292,
  bottomDockHeight: 180,
  bottomDockTab: 'performance',
  leftDockView: 'scene',
  rightDockTab: 'inspector',
};

export const EDITOR_LAYOUT_PRESETS: Array<{
  id: EditorLayoutPresetId;
  label: string;
  layout: EditorLayoutState;
}> = [
  {
    id: 'default',
    label: 'Default',
    layout: { ...DEFAULT_EDITOR_LAYOUT, preset: 'default' },
  },
  {
    id: 'wide-viewport',
    label: 'Wide Viewport',
    layout: {
      ...DEFAULT_EDITOR_LAYOUT,
      preset: 'wide-viewport',
      leftDockWidth: 280,
      rightDockWidth: 240,
      bottomDockOpen: false,
    },
  },
  {
    id: 'scene-editing',
    label: 'Scene Editing',
    layout: {
      ...DEFAULT_EDITOR_LAYOUT,
      preset: 'scene-editing',
      leftDockWidth: 340,
      rightDockWidth: 400,
      bottomDockOpen: false,
    },
  },
  {
    id: 'asset-work',
    label: 'Asset Work',
    layout: {
      ...DEFAULT_EDITOR_LAYOUT,
      preset: 'asset-work',
      leftDockWidth: 480,
      rightDockWidth: 260,
      bottomDockOpen: false,
      leftDockView: 'assets',
    },
  },
  {
    id: 'diagnostics',
    label: 'Diagnostics',
    layout: {
      ...DEFAULT_EDITOR_LAYOUT,
      preset: 'diagnostics',
      leftDockWidth: 320,
      rightDockWidth: 260,
      bottomDockOpen: true,
      bottomDockHeight: 260,
      bottomDockTab: 'performance',
      leftDockView: 'tools',
      rightDockTab: 'context',
    },
  },
];

export const getEditorLayoutPreset = (id: EditorLayoutPresetId): EditorLayoutState =>
  EDITOR_LAYOUT_PRESETS.find((preset) => preset.id === id)?.layout ?? DEFAULT_EDITOR_LAYOUT;

/**
 * Accept only the known V9 layout shape. Unknown/invalid values fall back to
 * defaults so a corrupt preference can never hide the editor permanently.
 */
export const sanitizeEditorLayout = (raw: unknown): EditorLayoutState => {
  if (!raw || typeof raw !== 'object') return DEFAULT_EDITOR_LAYOUT;
  const value = raw as Partial<EditorLayoutState>;
  const presetIds = EDITOR_LAYOUT_PRESETS.map((preset) => preset.id);
  const preset: EditorLayoutPresetSelection =
    value.preset === 'custom' || (typeof value.preset === 'string' && presetIds.includes(value.preset as EditorLayoutPresetId))
      ? (value.preset as EditorLayoutPresetSelection)
      : 'custom';

  return {
    version: 1,
    preset,
    leftDockOpen: typeof value.leftDockOpen === 'boolean' ? value.leftDockOpen : DEFAULT_EDITOR_LAYOUT.leftDockOpen,
    rightDockOpen: typeof value.rightDockOpen === 'boolean' ? value.rightDockOpen : DEFAULT_EDITOR_LAYOUT.rightDockOpen,
    bottomDockOpen:
      typeof value.bottomDockOpen === 'boolean' ? value.bottomDockOpen : DEFAULT_EDITOR_LAYOUT.bottomDockOpen,
    leftDockWidth: isFiniteNumber(value.leftDockWidth)
      ? clamp(value.leftDockWidth, EDITOR_LAYOUT_LIMITS.leftDockWidth)
      : DEFAULT_EDITOR_LAYOUT.leftDockWidth,
    rightDockWidth: isFiniteNumber(value.rightDockWidth)
      ? clamp(value.rightDockWidth, EDITOR_LAYOUT_LIMITS.rightDockWidth)
      : DEFAULT_EDITOR_LAYOUT.rightDockWidth,
    bottomDockHeight: isFiniteNumber(value.bottomDockHeight)
      ? clamp(value.bottomDockHeight, EDITOR_LAYOUT_LIMITS.bottomDockHeight)
      : DEFAULT_EDITOR_LAYOUT.bottomDockHeight,
    bottomDockTab: isBottomDockTab(value.bottomDockTab)
      ? value.bottomDockTab
      : DEFAULT_EDITOR_LAYOUT.bottomDockTab,
    leftDockView: isLeftDockView(value.leftDockView)
      ? value.leftDockView
      : DEFAULT_EDITOR_LAYOUT.leftDockView,
    rightDockTab: isRightDockTab(value.rightDockTab)
      ? value.rightDockTab
      : DEFAULT_EDITOR_LAYOUT.rightDockTab,
  };
};

export const loadEditorLayout = (): EditorLayoutState => {
  try {
    const raw = window.localStorage.getItem(EDITOR_LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_EDITOR_LAYOUT;
    return sanitizeEditorLayout(JSON.parse(raw));
  } catch {
    return DEFAULT_EDITOR_LAYOUT;
  }
};

export const saveEditorLayout = (layout: EditorLayoutState): void => {
  try {
    window.localStorage.setItem(EDITOR_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore private-mode/quota failures; layout is a non-critical preference.
  }
};
