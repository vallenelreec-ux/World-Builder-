import {
  Camera,
  Crosshair,
  FolderOpen,
  Grid3x3,
  Map as MapIcon,
  Package,
  Redo2,
  Save,
  Undo2,
  Waves,
} from 'lucide-react';
import { GROUND_SURFACE_OPTIONS } from '../../core/GroundTextures';
import type { GroundTextureId } from '../../types/lab';

export interface TopToolbarProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  saveDisabled: boolean;
  onNewWorld: () => void;
  onOpenWorld: () => void;
  onOpen2DIslands: () => void;
  onOpenExport: () => void;
  onSnapshot: () => void;
  showGround: boolean;
  groundLabel?: string;
  groundSurface: GroundTextureId;
  onChangeGroundSurface: (surface: GroundTextureId) => void;
  showGrid: boolean;
  onToggleGround: () => void;
  onToggleGrid: () => void;
  onCenterCamera: () => void;
}

const iconOnlyButton =
  'inline-flex h-8 w-8 items-center justify-center rounded-[6px] border border-[#34443a] bg-[#1b2720] text-[#dbe7d7] transition-colors hover:border-[#4e6656] hover:text-[#edf4e9] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer';

const iconLabelButton =
  'inline-flex h-8 items-center gap-1.5 rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 text-[11.5px] font-medium text-[#dbe7d7] transition-colors hover:border-[#4e6656] hover:text-[#edf4e9] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap';

const iconToggle = (active: boolean) =>
  `inline-flex h-8 w-8 items-center justify-center rounded-[6px] border transition-colors cursor-pointer ${
    active
      ? 'border-[#5f7f4d] bg-[#2a3d27] text-[#e8ffd4]'
      : 'border-[#34443a] bg-[#1b2720] text-[#a7b7a7] hover:text-[#edf4e9]'
  }`;

export const TopToolbar = ({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  saveDisabled,
  onNewWorld,
  onOpen2DIslands,
  onOpenExport,
  onSnapshot,
  showGround,
  groundLabel = 'Ground',
  groundSurface,
  onChangeGroundSurface,
  showGrid,
  onToggleGround,
  onToggleGrid,
  onCenterCamera,
}: TopToolbarProps) => {
  return (
    <div className="no-scrollbar flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[#34443a] bg-[#121b15] px-2">
      <div className="mr-1 flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label="Undo"
          title="Undo (Ctrl+Z)"
          disabled={!canUndo}
          onClick={onUndo}
          className={iconOnlyButton}
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          title="Redo (Ctrl+Shift+Z)"
          disabled={!canRedo}
          onClick={onRedo}
          className={iconOnlyButton}
        >
          <Redo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Save World"
          title="Save World (Ctrl+S)"
          disabled={saveDisabled}
          onClick={onSave}
          className={iconOnlyButton}
        >
          <Save className="h-4 w-4" />
        </button>
      </div>

      <div className="h-6 w-px shrink-0 bg-[#2c3b31]" />

      <div className="flex shrink-0 items-center gap-1">
        <button type="button" onClick={onNewWorld} title="New or Open World" className={iconLabelButton}>
          <FolderOpen className="h-3.5 w-3.5 text-[#a8d47b]" />
          <span>New / Open</span>
        </button>
        <button type="button" onClick={onOpen2DIslands} title="2D Island Shape Editor" className={iconLabelButton}>
          <MapIcon className="h-3.5 w-3.5 text-[#a8d47b]" />
          <span>2D Islands</span>
        </button>
        <button type="button" onClick={onOpenExport} title="Export / Import World" className={iconLabelButton}>
          <Package className="h-3.5 w-3.5 text-[#a8d47b]" />
          <span>Export / Import</span>
        </button>
      </div>

      <div className="h-6 w-px shrink-0 bg-[#2c3b31]" />

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={`Toggle ${groundLabel}`}
          title={`Toggle ${groundLabel}`}
          aria-pressed={showGround}
          onClick={onToggleGround}
          className={iconToggle(showGround)}
        >
          <Waves className="h-4 w-4" />
        </button>
        <select
          aria-label="Ground texture"
          title="Ground surface texture"
          value={groundSurface}
          onChange={(e) => onChangeGroundSurface(e.target.value as GroundTextureId)}
          className="h-8 rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2 text-[11.5px] font-medium text-[#dbe7d7] transition-colors hover:border-[#4e6656] focus-visible:outline-2 focus-visible:outline-[#a8d47b] cursor-pointer"
        >
          {GROUND_SURFACE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              Floor: {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Toggle Grid"
          title="Toggle Grid"
          aria-pressed={showGrid}
          onClick={onToggleGrid}
          className={iconToggle(showGrid)}
        >
          <Grid3x3 className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Center Camera"
          title="Center Camera"
          onClick={onCenterCamera}
          className={iconOnlyButton}
        >
          <Crosshair className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label="Snapshot PNG"
          title="Snapshot PNG"
          onClick={onSnapshot}
          className={iconOnlyButton}
        >
          <Camera className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
