import React, { useState } from 'react';
import {
  SCULPT_TOOL_CATALOG,
  type SculptBrushSettings,
  type SculptToolId,
} from '../../terrain/SculptEngine';
import type { ProtectionLockReason, SculptProtectionOptions } from '../../terrain/SculptProtectionGuard';

export type WorldCameraPreset = 'perspective' | 'top-3d' | 'top-2d' | 'game';
export type WorldInteractionMode = 'camera' | 'sculpt';

interface WorldToolbarProps {
  visible: boolean;
  interactionMode: WorldInteractionMode;
  cameraPreset: WorldCameraPreset;
  brush: SculptBrushSettings;
  protection: SculptProtectionOptions;
  activeLockWarning: ProtectionLockReason | null;
  canUndo: boolean;
  canRedo: boolean;
  onChangeInteractionMode: (mode: WorldInteractionMode) => void;
  onSelectCameraPreset: (preset: WorldCameraPreset) => void;
  onChangeBrush: (next: SculptBrushSettings) => void;
  onUndo: () => void;
  onRedo: () => void;
}

const CAMERA_PRESET_LABELS: Array<{ id: WorldCameraPreset; label: string; shortLabel: string }> = [
  { id: 'perspective', label: '3D Perspective', shortLabel: '3D' },
  { id: 'top-3d', label: 'Top 3D', shortLabel: 'Top 3D' },
  { id: 'top-2d', label: 'Top 2D', shortLabel: 'Top 2D' },
  { id: 'game', label: 'Game Camera', shortLabel: 'Game' },
];

function formatLockBanner(reason: ProtectionLockReason | null): string | null {
  if (!reason) return null;
  switch (reason) {
    case 'infrastructure':
      return 'Road/Barrier protected';
    case 'asset':
      return 'Placed asset protected';
    case 'sea-floor':
      return 'Sea floor locked';
    case 'water-corridor':
      return 'Water corridor locked';
    case 'locked-layer':
      return 'Terrain layer locked';
  }
}

export const WorldToolbar: React.FC<WorldToolbarProps> = ({
  visible,
  interactionMode,
  cameraPreset,
  brush,
  protection,
  activeLockWarning,
  canUndo,
  canRedo,
  onChangeInteractionMode,
  onSelectCameraPreset,
  onChangeBrush,
  onUndo,
  onRedo,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);

  if (!visible) return null;

  const lockBanner = formatLockBanner(activeLockWarning);
  const guardWarningOff = !protection.protectInfrastructure || !protection.protectPlacedAssets;

  return (
    <div className="pointer-events-none absolute top-14 left-3.5 right-3.5 z-10 flex flex-col gap-2 max-md:top-11 max-md:left-2 max-md:right-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Primary Camera / Sculpt Mode & Touch Lock Toggle */}
        <div className="pointer-events-auto inline-flex items-center gap-1 rounded-[10px] border border-[#34443a] bg-[#101913]/92 p-1 shadow-lg">
          <button
            type="button"
            onClick={() => onChangeInteractionMode('camera')}
            className={`min-h-[44px] min-w-[76px] rounded-[7px] px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
              interactionMode === 'camera'
                ? 'bg-[#2a3f30] text-[#e8ffd4] border border-[#a8d47b]'
                : 'text-[#a7b7a7] hover:text-[#edf4e9]'
            }`}
          >
            Camera
          </button>
          <button
            type="button"
            onClick={() => onChangeInteractionMode('sculpt')}
            className={`min-h-[44px] min-w-[76px] rounded-[7px] px-3 text-[12px] font-semibold transition-colors cursor-pointer ${
              interactionMode === 'sculpt'
                ? 'bg-[#364d2b] text-[#e8ffd4] border border-[#a8d47b]'
                : 'text-[#a7b7a7] hover:text-[#edf4e9]'
            }`}
          >
            Sculpt
          </button>

          <div className="mx-0.5 h-6 w-px bg-[#2b3930]" />

          <button
            type="button"
            aria-label="Undo world edit"
            disabled={!canUndo}
            onClick={onUndo}
            className="min-h-[44px] min-w-[44px] rounded-[7px] px-2.5 text-[12px] font-medium text-[#edf4e9] hover:bg-[#1e2c23] disabled:opacity-35 cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Redo world edit"
            disabled={!canRedo}
            onClick={onRedo}
            className="min-h-[44px] min-w-[44px] rounded-[7px] px-2.5 text-[12px] font-medium text-[#edf4e9] hover:bg-[#1e2c23] disabled:opacity-35 cursor-pointer"
          >
            Redo
          </button>

          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            className="hidden max-md:inline-flex min-h-[44px] items-center rounded-[7px] border border-[#34443a] bg-[#18231d] px-2.5 text-[11px] font-medium text-[#cbe9a7] cursor-pointer"
          >
            {mobileExpanded ? 'Hide' : 'Tools'}
          </button>
        </div>

        {/* Camera Presets */}
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-1 rounded-[10px] border border-[#34443a] bg-[#101913]/92 p-1 shadow-lg ${
            mobileExpanded ? 'flex' : 'max-md:hidden'
          }`}
        >
          {CAMERA_PRESET_LABELS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => onSelectCameraPreset(cam.id)}
              className={`min-h-[40px] max-md:min-h-[44px] rounded-[7px] px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                cameraPreset === cam.id
                  ? 'border border-[#a8d47b] bg-[#213325] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:bg-[#1b2720] hover:text-[#edf4e9]'
              }`}
            >
              <span className="max-md:hidden">{cam.label}</span>
              <span className="hidden max-md:inline">{cam.shortLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Quick Sculpt Strip when Sculpt Mode active (collapsible on narrow screens) */}
      {interactionMode === 'sculpt' && (
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-2 rounded-[10px] border border-[#34443a] bg-[#101913]/92 px-2.5 py-2 shadow-lg ${
            mobileExpanded ? 'flex' : 'max-md:hidden'
          }`}
        >
          <select
            aria-label="Sculpt brush tool"
            value={brush.tool}
            onChange={(e) => onChangeBrush({ ...brush, tool: e.target.value as SculptToolId })}
            className="min-h-[40px] max-md:min-h-[44px] rounded-[7px] border border-[#34443a] bg-[#18231d] px-2.5 text-[12px] font-medium text-[#edf4e9] cursor-pointer"
          >
            {SCULPT_TOOL_CATALOG.map((t) => (
              <option key={t.id} value={t.id}>
                Brush: {t.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-[11.5px] text-[#c8d8c8]">
            <span>R</span>
            <input
              type="range"
              min={2}
              max={36}
              step={1}
              value={brush.radius}
              onChange={(e) => onChangeBrush({ ...brush, radius: Number(e.target.value) })}
              className="w-20 accent-[#a8d47b] cursor-pointer"
            />
            <span className="font-mono-nums w-8 text-right text-[#a8d47b]">{brush.radius}m</span>
          </label>

          <label className="flex items-center gap-1.5 text-[11.5px] text-[#c8d8c8]">
            <span>Str</span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={brush.strength}
              onChange={(e) => onChangeBrush({ ...brush, strength: Number(e.target.value) })}
              className="w-20 accent-[#a8d47b] cursor-pointer"
            />
            <span className="font-mono-nums w-9 text-right text-[#a8d47b]">
              {Math.round(brush.strength * 100)}%
            </span>
          </label>

          {lockBanner && (
            <span className="rounded-[6px] border border-[#d6a947]/50 bg-[#2a2212] px-2 py-1 text-[11px] font-medium text-[#f4d35e]">
              {lockBanner}
            </span>
          )}

          {guardWarningOff && !lockBanner && (
            <span className="rounded-[6px] border border-[#f28fad]/45 bg-[#2a151d] px-2 py-1 text-[11px] font-medium text-[#f28fad]">
              Protection Partial: infra/assets adapt with Undo
            </span>
          )}
        </div>
      )}
    </div>
  );
};
