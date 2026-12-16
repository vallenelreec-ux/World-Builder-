import React, { useMemo, useRef } from 'react';
import {
  Box,
  Download,
  FolderUp,
  Layers,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { formatBytes, getCachedCustomGlb } from '../core/CustomGlbStorage';
import { formatCount } from '../core/GeometryUtils';
import {
  RIG_KIND_LABELS,
  RIG_KIND_ORDER,
  classifyRig,
  type CharacterRigInfo,
} from '../characters/rigClassification';
import type { CustomGlbAssetInfo } from '../types/lab';

interface GlbViewerPanelProps {
  glbs: CustomGlbAssetInfo[];
  activeGlbId: string | null;
  scale: number;
  clipIndex: number;
  animPlaying: boolean;
  wireframe: boolean;
  showBounds: boolean;
  turntableSpin: boolean;
  isExporting: boolean;
  onImportGlbFiles: (files: FileList | File[]) => void;
  onSelectGlb: (id: string) => void;
  onDeleteGlb: (id: string) => void;
  onRenameGlb: (id: string, name: string) => void;
  onChangeScale: (scale: number) => void;
  onChangeClipIndex: (idx: number) => void;
  onTogglePlay: () => void;
  onToggleWireframe: () => void;
  onToggleBounds: () => void;
  onToggleTurntable: () => void;
  onResetView: () => void;
  onSaveGlbToLibrary: (placeOnIsland: boolean) => void;
  onExportNormalizedGlb: () => void;
}

export const GlbViewerPanel: React.FC<GlbViewerPanelProps> = ({
  glbs,
  activeGlbId,
  scale,
  clipIndex,
  animPlaying,
  wireframe,
  showBounds,
  turntableSpin,
  isExporting,
  onImportGlbFiles,
  onSelectGlb,
  onDeleteGlb,
  onRenameGlb,
  onChangeScale,
  onChangeClipIndex,
  onTogglePlay,
  onToggleWireframe,
  onToggleBounds,
  onToggleTurntable,
  onResetView,
  onSaveGlbToLibrary,
  onExportNormalizedGlb,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const activeGlb = glbs.find((g) => g.id === activeGlbId) || null;

  // Real skeleton-based separation of every stored GLB.
  const rigById = useMemo(() => {
    const map = new Map<string, CharacterRigInfo>();
    for (const item of glbs) {
      const loaded = getCachedCustomGlb(item.id);
      if (loaded) map.set(item.id, classifyRig(loaded.scene));
    }
    return map;
  }, [glbs]);

  const rigGroups = useMemo(
    () =>
      RIG_KIND_ORDER.map((kind) => ({
        kind,
        items: glbs.filter((g) => (rigById.get(g.id)?.kind ?? 'prop') === kind),
      })).filter((group) => group.items.length > 0),
    [glbs, rigById],
  );

  const activeRig = activeGlb ? (rigById.get(activeGlb.id) ?? null) : null;

  const btnSm =
    'inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#34443a] bg-[#202d25] px-2.5 py-1.5 text-[11.5px] font-medium text-[#edf4e9] transition-colors hover:border-[#4e6656] disabled:opacity-45 cursor-pointer whitespace-nowrap';
  const btnPrimary =
    'inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#a8d47b] bg-[#a8d47b] px-2.5 py-2 text-[12.5px] font-bold text-[#142012] transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer whitespace-nowrap';

  const applyTargetHeight = (targetMeters: number | null) => {
    if (!activeGlb) return;
    if (targetMeters === null) {
      onChangeScale(1);
      return;
    }
    const rawH = Math.max(0.001, activeGlb.height);
    onChangeScale(Number(Math.min(100, Math.max(0.001, targetMeters / rawH)).toFixed(4)));
  };

  const scaledW = activeGlb ? (activeGlb.width * scale).toFixed(2) : '0';
  const scaledH = activeGlb ? (activeGlb.height * scale).toFixed(2) : '0';
  const scaledD = activeGlb ? (activeGlb.depth * scale).toFixed(2) : '0';
  const sliderMax = scale > 5 ? Math.ceil(scale * 1.4) : 5;

  return (
    <div className="space-y-3.5">
      <div className="rounded-[10px] border border-dashed border-[#4a634b] bg-[#101913] p-3 text-center">
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onImportGlbFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <FolderUp className="mx-auto mb-1.5 h-5 w-5 text-[#a8d47b]" />
        <div className="text-[12.5px] font-semibold text-[#edf4e9]">
          Import .GLB / .GLTF Model
        </div>
        <p className="mt-0.5 text-[11px] text-[#a7b7a7]">
          Characters, buildings, props — or drag &amp; drop onto the 3D viewport.
        </p>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={`${btnPrimary} mt-2.5 w-full`}
        >
          Choose .GLB File
        </button>
      </div>

      {glbs.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[12px]">
            <span className="font-semibold text-[#a7b7a7]">Imported GLBs</span>
            <span className="font-mono-nums text-[11px] text-[#a7b7a7]">
              {glbs.length} · {rigGroups.length} skeleton groups
            </span>
          </div>
          <div className="max-h-[260px] space-y-2 overflow-y-auto pr-0.5">
            {rigGroups.map(({ kind, items }) => (
              <div key={kind} className="space-y-1">
                <div
                  className={`flex items-center justify-between rounded-[6px] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${
                    kind === 'humanoid'
                      ? 'bg-[#16281d] text-[#a8d47b]'
                      : kind === 'animal'
                        ? 'bg-[#2a2112] text-[#e2b86b]'
                        : 'bg-[#18222a] text-[#9fb4c4]'
                  }`}
                >
                  <span>{RIG_KIND_LABELS[kind]}</span>
                  <span className="font-mono-nums">{items.length}</span>
                </div>
                {items.map((item) => {
                  const selected = item.id === activeGlb?.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-[9px] border px-2.5 py-1.5 transition-colors ${
                        selected
                          ? 'border-[#a8d47b] bg-[#263628]'
                          : 'border-[#34443a] bg-[#101913] hover:border-[#4e6656]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectGlb(item.id)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-[12px] font-semibold text-[#edf4e9]">
                          {item.name}
                        </div>
                        <div className="font-mono-nums text-[10.5px] text-[#a7b7a7]">
                          {formatCount(item.triangles)} tris · {formatBytes(item.byteLength)}
                          {item.animations.length > 0 ? ` · ${item.animations.length} anim` : ''}
                        </div>
                      </button>
                      <button
                        type="button"
                        title="Delete GLB from browser storage"
                        onClick={() => onDeleteGlb(item.id)}
                        className="shrink-0 rounded-[6px] border border-[#34443a] bg-[#18231d] p-1.5 text-[#a7b7a7] hover:border-[#f28fad] hover:text-[#f28fad] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeGlb ? (
        <div className="space-y-3 rounded-[9px] border border-[#34443a] bg-[#101913] p-3">
          <div>
            <label className="mb-1 block text-[11px] text-[#a7b7a7]">Asset Name</label>
            <input
              type="text"
              value={activeGlb.name}
              onChange={(e) => onRenameGlb(activeGlb.id, e.target.value)}
              className="w-full rounded-[8px] border border-[#34443a] bg-[#18231d] px-2.5 py-1.5 text-[12px] font-semibold text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]"
            />
          </div>

          {activeRig && (
            <div
              className={`flex items-center justify-between gap-2 rounded-[7px] border px-2.5 py-1.5 text-[11px] ${
                activeRig.kind === 'humanoid'
                  ? 'border-[#2a4a3a] bg-[#102019] text-[#a8d47b]'
                  : activeRig.kind === 'animal'
                    ? 'border-[#4a3d26] bg-[#1d180e] text-[#e2b86b]'
                    : 'border-[#2f3c46] bg-[#121a20] text-[#9fb4c4]'
              }`}
            >
              <span className="font-semibold">Skeleton: {RIG_KIND_LABELS[activeRig.kind]}</span>
              <span className="font-mono-nums text-[10px]">
                {activeRig.kind === 'prop'
                  ? 'no character skeleton'
                  : `${activeRig.humanoidBoneCount}/22 humanoid bones · ${activeRig.boneCount} joints`}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 font-mono-nums text-[11px]">
            <div className="rounded-[7px] border border-[#24322a] bg-[#151f19] p-2">
              <div className="text-[10px] text-[#a7b7a7]">Calibrated Size</div>
              <div className="font-semibold text-[#a8d47b]">
                {scaledW}×{scaledH}×{scaledD}m
              </div>
            </div>
            <div className="rounded-[7px] border border-[#24322a] bg-[#151f19] p-2">
              <div className="text-[10px] text-[#a7b7a7]">Tris / Meshes</div>
              <div className="font-semibold text-[#a8d47b]">
                {formatCount(activeGlb.triangles)} · {activeGlb.meshes}
              </div>
            </div>
            <div className="rounded-[7px] border border-[#24322a] bg-[#151f19] p-2">
              <div className="text-[10px] text-[#a7b7a7]">Mats / Textures</div>
              <div className="font-semibold text-[#edf4e9]">
                {activeGlb.materials} / {activeGlb.textures}
              </div>
            </div>
            <div className="rounded-[7px] border border-[#24322a] bg-[#151f19] p-2">
              <div className="text-[10px] text-[#a7b7a7]">File Size</div>
              <div className="font-semibold text-[#edf4e9]">{formatBytes(activeGlb.byteLength)}</div>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-[#24322a] pt-2.5">
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="text-[#d9e5d5]">Scale Multiplier</span>
              <input
                type="number"
                step={0.05}
                min={0.001}
                max={100}
                value={scale}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v) && v > 0) onChangeScale(Math.min(100, Math.max(0.001, v)));
                }}
                aria-label="Scale multiplier"
                className="w-20 rounded-[6px] border border-[#34443a] bg-[#18231d] px-1.5 py-0.5 text-right font-mono-nums text-[11.5px] font-semibold text-[#a8d47b]"
              />
            </div>
            <input
              type="range"
              min={0.01}
              max={sliderMax}
              step={0.01}
              value={Math.min(sliderMax, scale)}
              onChange={(e) => onChangeScale(parseFloat(e.target.value))}
              className="w-full accent-[#a8d47b]"
            />
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => applyTargetHeight(null)}
                className="rounded-[6px] border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#d9e5d5] hover:border-[#a8d47b] cursor-pointer"
              >
                1× Orig
              </button>
              <button
                type="button"
                onClick={() => applyTargetHeight(1.8)}
                className="rounded-[6px] border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#d9e5d5] hover:border-[#a8d47b] cursor-pointer"
              >
                1.8m Char
              </button>
              <button
                type="button"
                onClick={() => applyTargetHeight(3)}
                className="rounded-[6px] border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#d9e5d5] hover:border-[#a8d47b] cursor-pointer"
              >
                3m Prop
              </button>
              <button
                type="button"
                onClick={() => applyTargetHeight(6)}
                className="rounded-[6px] border border-[#34443a] bg-[#18231d] py-1 text-[10.5px] text-[#d9e5d5] hover:border-[#a8d47b] cursor-pointer"
              >
                6m Bldg
              </button>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-[#24322a] pt-2.5">
            <div className="flex items-center justify-between text-[11.5px] text-[#d9e5d5]">
              <span>Animations</span>
              <span className="font-mono-nums text-[10.5px] text-[#a7b7a7]">
                {activeGlb.animations.length} clip{activeGlb.animations.length === 1 ? '' : 's'}
              </span>
            </div>
            {activeGlb.animations.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <select
                    value={clipIndex}
                    onChange={(e) => onChangeClipIndex(parseInt(e.target.value, 10) || 0)}
                    className="min-w-0 flex-1 rounded-[7px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[11.5px] text-[#edf4e9]"
                  >
                    {activeGlb.animations.map((name, idx) => (
                      <option key={`${idx}-${name}`} value={idx}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={onTogglePlay} className={btnSm}>
                    {animPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {animPlaying ? 'Pause' : 'Play'}
                  </button>
                </div>
                {activeRig && activeRig.kind !== 'humanoid' && (
                  <div className="rounded-[7px] border border-[#3a3222] bg-[#19150d] px-2.5 py-1.5 text-[10.5px] text-[#cdb387]">
                    {activeRig.kind === 'animal'
                      ? 'Animal rig: only its own compatible clips play — humanoid library clips are blocked.'
                      : 'Scene/prop assembly: embedded clips below are the asset’s own; humanoid library clips are blocked.'}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-[7px] border border-[#24322a] bg-[#151f19] px-2.5 py-1.5 text-[11px] text-[#8fa190]">
                Static mesh (no animation clips embedded).
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-[#24322a] pt-2.5">
            <button
              type="button"
              onClick={onToggleWireframe}
              className={`${btnSm} ${wireframe ? '!border-[#a8d47b] !bg-[#263628] !text-[#e8ffd4]' : ''}`}
            >
              <Layers className="h-3.5 w-3.5" />
              Wireframe: {wireframe ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={onToggleBounds}
              className={`${btnSm} ${showBounds ? '!border-[#a8d47b] !bg-[#263628] !text-[#e8ffd4]' : ''}`}
            >
              <Box className="h-3.5 w-3.5" />
              Bounds: {showBounds ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={onToggleTurntable}
              className={`${btnSm} ${turntableSpin ? '!border-[#a8d47b] !bg-[#263628] !text-[#e8ffd4]' : ''}`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              Spin: {turntableSpin ? 'ON' : 'OFF'}
            </button>
            <button type="button" onClick={onResetView} className={btnSm}>
              <RotateCcw className="h-3.5 w-3.5" />
              Frame Model
            </button>
          </div>

          <div className="space-y-1.5 border-t border-[#24322a] pt-2.5">
            <button
              type="button"
              onClick={() => onSaveGlbToLibrary(true)}
              className={`${btnPrimary} w-full`}
            >
              <MapPin className="h-3.5 w-3.5" />
              Save &amp; Place on Island →
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => onSaveGlbToLibrary(false)} className={btnSm}>
                Save to Library
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={onExportNormalizedGlb}
                className={btnSm}
              >
                <Download className="h-3.5 w-3.5" />
                Export GLB
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-3 text-[11.5px] leading-relaxed text-[#a7b7a7]">
          Load any `.glb` or `.gltf` file (characters, rigs, buildings, vehicles, props) to inspect triangles &amp; animations, auto-ground to `y = 0`, calibrate scale, and place it onto your Islands.
        </div>
      )}
    </div>
  );
};
