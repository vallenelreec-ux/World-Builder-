import React from 'react';
import { GROUND_SURFACE_OPTIONS } from '../core/GroundTextures';
import type { GroundTextureId } from '../types/lab';

interface ViewportOverlayProps {
  statusLabel: string;
  showGround: boolean;
  showGrid: boolean;
  groundSurface: GroundTextureId;
  isIslandMode?: boolean;
  isWorldMode?: boolean;
  isGlbMode?: boolean;
  isDraggingGlb?: boolean;
  toastMessage: string | null;
  contextLost: boolean;
  onToggleGround: () => void;
  onChangeGroundSurface: (surface: GroundTextureId) => void;
  onToggleGrid: () => void;
  onCenterCamera: () => void;
  onCaptureScreenshot: () => void;
}

export const ViewportOverlay: React.FC<ViewportOverlayProps> = ({
  statusLabel,
  showGround,
  showGrid,
  groundSurface,
  isIslandMode = false,
  isWorldMode = false,
  isGlbMode = false,
  isDraggingGlb = false,
  toastMessage,
  contextLost,
  onToggleGround,
  onChangeGroundSurface,
  onToggleGrid,
  onCenterCamera,
  onCaptureScreenshot,
}) => {
  return (
    <>
      <div className="pointer-events-none absolute top-3.5 left-3.5 right-3.5 flex justify-between gap-2 max-md:top-2 max-md:left-2 max-md:right-2">
        <div className="rounded-[10px] border border-white/15 bg-[#101913]/90 px-3 py-2 text-[12px] text-[#edf4e9] max-md:px-2 max-md:py-1.5 max-md:text-[10px]">
          {isWorldMode
            ? 'World Studio · chunked 3D terrain · drag to orbit · right-drag to pan · scroll to zoom'
            : isIslandMode
              ? 'Island Builder · place assets, roads & barriers · drag to orbit · right-drag to pan'
              : isGlbMode
                ? 'GLB Viewer · drop .glb / .gltf anywhere · drag to orbit · scroll to zoom'
                : '3D Preview · drag to orbit · drop .glb to inspect'}
        </div>
        <div className="font-mono-nums rounded-[10px] border border-white/15 bg-[#101913]/90 px-3 py-2 text-[12px] text-[#edf4e9] max-md:px-2 max-md:py-1.5 max-md:text-[10px]">
          {statusLabel}
        </div>
      </div>

      <div className="absolute bottom-3.5 left-1/2 flex w-max max-w-[95%] -translate-x-1/2 flex-wrap justify-center gap-2 max-md:bottom-2">
        <button
          type="button"
          onClick={onToggleGround}
          className="rounded-[9px] border border-[#34443a] bg-[#101913]/90 px-3 py-2 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
        >
          {isIslandMode || isWorldMode ? 'Water' : 'Ground'}: {showGround ? 'ON' : 'OFF'}
        </button>
        <select
          aria-label="Ground texture"
          title="Ground surface texture"
          value={groundSurface}
          onChange={(e) => onChangeGroundSurface(e.target.value as GroundTextureId)}
          className="rounded-[9px] border border-[#34443a] bg-[#101913]/90 px-2.5 py-2 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] focus-visible:outline-2 focus-visible:outline-[#a8d47b] cursor-pointer"
        >
          {GROUND_SURFACE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              Floor: {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onToggleGrid}
          className="rounded-[9px] border border-[#34443a] bg-[#101913]/90 px-3 py-2 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
        >
          Grid: {showGrid ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          onClick={onCenterCamera}
          className="rounded-[9px] border border-[#34443a] bg-[#101913]/90 px-3 py-2 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
        >
          {isWorldMode ? 'Center world' : isIslandMode ? 'Center island' : 'Center camera'}
        </button>
        <button
          type="button"
          onClick={onCaptureScreenshot}
          className="rounded-[9px] border border-[#34443a] bg-[#101913]/90 px-3 py-2 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
        >
          Snapshot PNG
        </button>
      </div>

      <div
        className={`pointer-events-none absolute bottom-[66px] left-1/2 -translate-x-1/2 rounded-[8px] bg-[#d8efc4] px-3 py-2 text-[13px] font-medium text-[#142012] transition-opacity duration-200 ${
          toastMessage ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {toastMessage || ''}
      </div>

      {isDraggingGlb && (
        <div className="pointer-events-none absolute inset-4 z-10 flex items-center justify-center rounded-[14px] border-2 border-dashed border-[#a8d47b] bg-[#101913]/85">
          <div className="rounded-[10px] border border-[#34443a] bg-[#18231d] px-5 py-3 text-center">
            <div className="text-[15px] font-bold text-[#e8ffd4]">Drop .GLB / .GLTF to Inspect</div>
            <div className="mt-0.5 text-[12px] text-[#a7b7a7]">
              Imports into GLB Viewer &amp; makes it ready to place on any Island
            </div>
          </div>
        </div>
      )}

      {contextLost && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#101713]/95 p-6 text-center">
          <div className="max-w-sm rounded-[10px] border border-[#34443a] bg-[#18231d] p-5">
            <h2 className="mb-2 text-[16px] font-bold text-[#edf4e9]">WebGL Context Interrupted</h2>
            <p className="text-[13px] text-[#a7b7a7]">
              Waiting for GPU context restoration. Reload the viewport if the graphics driver stays suspended.
            </p>
          </div>
        </div>
      )}
    </>
  );
};
