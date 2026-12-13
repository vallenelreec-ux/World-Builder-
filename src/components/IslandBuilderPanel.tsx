import React, { useRef } from 'react';
import { formatCount } from '../core/GeometryUtils';
import { GROUND_SURFACE_OPTIONS } from '../core/GroundTextures';
import { DEFAULT_GROUND_TEXTURE_SETTINGS } from '../core/IslandStorage';
import { BARRIER_STYLE_OPTIONS, ROAD_STYLE_OPTIONS } from '../engine/IslandInfrastructure';
import type { ScatterDensityPreset } from '../engine/IslandScatter';
import type {
  AssetPreset,
  BarrierStyleId,
  BuildMetrics,
  GroundTextureId,
  GroundTextureSettings,
  IslandBarrier,
  IslandConfig,
  IslandOptimizationSettings,
  IslandPathPoint,
  IslandPlacement,
  IslandQualityProfile,
  IslandRoad,
  IslandShape,
  IslandTool,
  RoadStyleId,
  SavedIslandEntry,
  SavedPresetEntry,
  SeasonId,
} from '../types/lab';

interface IslandBuilderPanelProps {
  islands: SavedIslandEntry[];
  activeIslandId: string;
  activeIslandName: string;
  savedPresets: SavedPresetEntry[];
  activePresetId: string | null;
  islandConfig: IslandConfig;
  optimization: IslandOptimizationSettings;
  placements: IslandPlacement[];
  selectedPlacement: IslandPlacement | null;
  tool: IslandTool;
  brushRadius: number;
  brushDensity: number;
  brushMixAll: boolean;
  scatterDensity: ScatterDensityPreset;
  placeScale: number;
  randomYaw: boolean;
  randomScaleJitter: boolean;
  canUndo: boolean;
  isExporting: boolean;
  metrics: BuildMetrics;
  onSelectIsland: (id: string) => void;
  onCreateRandomIsland: () => void;
  onDuplicateIsland: () => void;
  onDeleteIsland: (id: string) => void;
  onRenameIsland: (name: string) => void;
  onSelectPreset: (id: string) => void;
  onSaveCurrentToLibrary: () => void;
  onOpenGlbViewer: () => void;
  onAddStarterAssets: () => void;
  onChangeTool: (tool: IslandTool) => void;
  onChangeBrushRadius: (v: number) => void;
  onChangeBrushDensity: (v: number) => void;
  onToggleBrushMixAll: () => void;
  onChangeScatterDensity: (d: ScatterDensityPreset) => void;
  onAutoPopulateIsland: () => void;
  onChangePlaceScale: (v: number) => void;
  onToggleRandomYaw: () => void;
  onToggleRandomScaleJitter: () => void;
  onChangeIslandConfig: (next: IslandConfig) => void;
  onRandomizeIslandSeed: () => void;
  onChangeOptimization: (next: IslandOptimizationSettings) => void;
  onUpdateSelectedPlacement: (patch: { rotationY?: number; scale?: number }) => void;
  onDuplicateSelectedPlacement: () => void;
  onDeleteSelectedPlacement: () => void;
  onUndoPlacement: () => void;
  onClearIsland: () => void;
  onExportIslandGlb: () => void;
  onExportIslandJson: () => void;
  onImportIslandJson: (file: File) => void;
  roads: IslandRoad[];
  barriers: IslandBarrier[];
  draftPoints: IslandPathPoint[];
  roadStyle: RoadStyleId;
  roadWidth: number;
  roadCurbs: boolean;
  barrierStyle: BarrierStyleId;
  barrierHeight: number;
  barrierSpacing: number;
  barrierClosed: boolean;
  onChangeRoadStyle: (style: RoadStyleId) => void;
  onChangeRoadWidth: (width: number) => void;
  onToggleRoadCurbs: () => void;
  onChangeBarrierStyle: (style: BarrierStyleId) => void;
  onChangeBarrierHeight: (h: number) => void;
  onChangeBarrierSpacing: (s: number) => void;
  onToggleBarrierClosed: () => void;
  onUndoDraftPoint: () => void;
  onClearDraft: () => void;
  onCommitDraft: () => void;
  onDeleteRoad: (id: string) => void;
  onDeleteBarrier: (id: string) => void;
}

const TOOL_BUTTONS: Array<{ id: IslandTool; label: string }> = [
  { id: 'place', label: 'Place' },
  { id: 'brush', label: 'Brush' },
  { id: 'move', label: 'Move' },
  { id: 'select', label: 'Select' },
  { id: 'erase', label: 'Erase' },
  { id: 'road', label: 'Road' },
  { id: 'barrier', label: 'Barrier' },
];

const SHAPE_BUTTONS: Array<{ id: IslandShape; label: string }> = [
  { id: 'meadow', label: 'Meadow' },
  { id: 'cove', label: 'Cove' },
  { id: 'plateau', label: 'Plateau' },
  { id: 'archipelago', label: 'Archipelago' },
  { id: 'volcanic', label: 'Volcanic' },
];

const PROFILE_BUTTONS: Array<{ id: IslandQualityProfile; label: string }> = [
  { id: 'high', label: 'High' },
  { id: 'balanced', label: 'Auto LOD' },
  { id: 'low-draw', label: 'Low-Draw' },
];

function formatPresetSubLabel(preset: AssetPreset): string {
  if (preset.type === 'glb') return `Custom GLB · ${(preset.customGlbScale ?? 1).toFixed(2)}×`;
  if (preset.type === 'tree') return `${preset.species} tree`;
  if (preset.type === 'bush') return `${preset.bushSpecies || 'dense'} bush`;
  if (preset.type === 'flower') return `${preset.flowerSpecies || 'daisy'} flower`;
  if (preset.type === 'rock') return `${preset.rockSpecies || 'boulder'} rock`;
  return `${preset.grassSpecies || 'meadow'} grass`;
}

export const IslandBuilderPanel: React.FC<IslandBuilderPanelProps> = ({
  islands,
  activeIslandId,
  activeIslandName,
  savedPresets,
  activePresetId,
  islandConfig,
  optimization,
  placements,
  selectedPlacement,
  tool,
  brushRadius,
  brushDensity,
  brushMixAll,
  scatterDensity,
  placeScale,
  randomYaw,
  randomScaleJitter,
  canUndo,
  isExporting,
  metrics,
  onSelectIsland,
  onCreateRandomIsland,
  onDuplicateIsland,
  onDeleteIsland,
  onRenameIsland,
  onSelectPreset,
  onSaveCurrentToLibrary,
  onOpenGlbViewer,
  onAddStarterAssets,
  onChangeTool,
  onChangeBrushRadius,
  onChangeBrushDensity,
  onToggleBrushMixAll,
  onChangeScatterDensity,
  onAutoPopulateIsland,
  onChangePlaceScale,
  onToggleRandomYaw,
  onToggleRandomScaleJitter,
  onChangeIslandConfig,
  onRandomizeIslandSeed,
  onChangeOptimization,
  onUpdateSelectedPlacement,
  onDuplicateSelectedPlacement,
  onDeleteSelectedPlacement,
  onUndoPlacement,
  onClearIsland,
  onExportIslandGlb,
  onExportIslandJson,
  onImportIslandJson,
  roads,
  barriers,
  draftPoints,
  roadStyle,
  roadWidth,
  roadCurbs,
  barrierStyle,
  barrierHeight,
  barrierSpacing,
  barrierClosed,
  onChangeRoadStyle,
  onChangeRoadWidth,
  onToggleRoadCurbs,
  onChangeBarrierStyle,
  onChangeBarrierHeight,
  onChangeBarrierSpacing,
  onToggleBarrierClosed,
  onUndoDraftPoint,
  onClearDraft,
  onCommitDraft,
  onDeleteRoad,
  onDeleteBarrier,
}) => {
  const importInputRef = useRef<HTMLInputElement>(null);

  const btnBase =
    'rounded-[9px] border border-[#34443a] bg-[#202d25] px-2.5 py-2 text-[12px] font-medium text-[#edf4e9] transition-colors hover:border-[#4e6656] focus-visible:outline-2 focus-visible:outline-[#a8d47b] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap';
  const btnPrimary =
    'rounded-[9px] border border-[#a8d47b] bg-[#a8d47b] px-2.5 py-2 text-[12.5px] font-bold text-[#142012] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-45 disabled:cursor-wait cursor-pointer whitespace-nowrap';

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            My Islands ({islands.length})
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onDuplicateIsland}
              className="rounded-[7px] border border-[#34443a] bg-[#202d25] px-2 py-1 text-[11px] font-medium text-[#d9e5d5] hover:border-[#4e6656] cursor-pointer whitespace-nowrap"
            >
              Clone
            </button>
            <button
              type="button"
              onClick={onCreateRandomIsland}
              className="rounded-[7px] border border-[#a8d47b] bg-[#a8d47b] px-2 py-1 text-[11px] font-bold text-[#142012] hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              + New Random Island
            </button>
          </div>
        </div>

        <input
          type="text"
          value={activeIslandName}
          onChange={(e) => onRenameIsland(e.target.value)}
          aria-label="Active island name"
          placeholder="Island name"
          className="mb-1.5 w-full rounded-[8px] border border-[#34443a] bg-[#101913] px-2.5 py-1.5 text-[12px] font-semibold text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]"
        />

        <div className="max-h-[146px] space-y-1.5 overflow-y-auto pr-0.5">
          {islands.map((isl) => {
            const isActive = isl.id === activeIslandId;
            return (
              <div
                key={isl.id}
                className={`flex items-center justify-between gap-2 rounded-[9px] border px-2.5 py-1.5 transition-colors ${
                  isActive
                    ? 'border-[#a8d47b] bg-[#263628]'
                    : 'border-[#34443a] bg-[#101913] hover:border-[#4e6656]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectIsland(isl.id)}
                  className="min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="truncate text-[12px] font-semibold text-[#edf4e9]">
                    {isl.name}
                  </div>
                  <div className="font-mono-nums text-[10.5px] text-[#a7b7a7]">
                    {isl.config.shape} · {isl.config.season} · #{isl.config.seed} · {isl.placements.length} obj
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteIsland(isl.id)}
                  title="Delete island"
                  className="shrink-0 rounded-[6px] border border-[#34443a] bg-[#18231d] px-1.5 py-1 text-[10.5px] text-[#a7b7a7] hover:border-[#f28fad] hover:text-[#f28fad] cursor-pointer"
                >
                  Del
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-1.5">
          <h2 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
            Library Components
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenGlbViewer}
              className="rounded-[7px] border border-[#34443a] bg-[#202d25] px-2 py-1 text-[11px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
            >
              + GLB
            </button>
            <button
              type="button"
              onClick={onSaveCurrentToLibrary}
              className="rounded-[7px] border border-[#4a634b] bg-[#213022] px-2 py-1 text-[11px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
            >
              + Studio
            </button>
          </div>
        </div>

        {savedPresets.length === 0 ? (
          <div className="space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-3 text-[12px] text-[#a7b7a7]">
            <p className="leading-relaxed">
              Your Library is empty. Save any asset from Studio/GLB Viewer, or load starter components to start building on the island.
            </p>
            <button
              type="button"
              onClick={onAddStarterAssets}
              className={`${btnPrimary} w-full`}
            >
              Add Starter Kit (7 Assets)
            </button>
          </div>
        ) : (
          <div className="max-h-[160px] space-y-1.5 overflow-y-auto pr-0.5">
            {savedPresets.map((entry) => {
              const selected = entry.id === activePresetId;
              const speciesLabel = formatPresetSubLabel(entry.preset);
              const metaLine =
                entry.preset.type === 'glb'
                  ? speciesLabel
                  : `${speciesLabel} · #${entry.preset.seed} · ${entry.preset.palette}`;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => onSelectPreset(entry.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[9px] border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#a8d47b] bg-[#263628]'
                      : 'border-[#34443a] bg-[#101913] hover:border-[#4e6656]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold text-[#edf4e9]">
                      {entry.name}
                    </div>
                    <div className="font-mono-nums text-[11px] text-[#a7b7a7]">{metaLine}</div>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium text-[#a8d47b]">
                    {selected ? 'Active' : 'Use'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
          Build Tools
        </h2>
        <div className="grid grid-cols-4 gap-1 rounded-[10px] border border-[#34443a] bg-[#101913] p-1">
          {TOOL_BUTTONS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTool(t.id)}
              className={`rounded-[7px] py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                tool === t.id
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:text-[#edf4e9]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-1.5 text-[10.5px] text-[#a7b7a7]">
          Shortcuts: 1–7 Tools · Enter Finish Path · Del Remove · Ctrl+Z Undo
        </div>

        {(tool === 'place' || tool === 'brush') && (
          <div className="mt-2.5 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
            <div>
              <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Placement scale</span>
                <span className="font-mono-nums text-[#a8d47b]">{placeScale.toFixed(2)}×</span>
              </label>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.05}
                value={placeScale}
                onChange={(e) => onChangePlaceScale(parseFloat(e.target.value))}
                className="w-full accent-[#a8d47b]"
              />
            </div>

            {tool === 'brush' && (
              <>
                <div>
                  <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Brush radius</span>
                    <span className="font-mono-nums text-[#a8d47b]">{brushRadius}m</span>
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={12}
                    step={1}
                    value={brushRadius}
                    onChange={(e) => onChangeBrushRadius(parseInt(e.target.value, 10))}
                    className="w-full accent-[#a8d47b]"
                  />
                </div>
                <div>
                  <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Cluster count</span>
                    <span className="font-mono-nums text-[#a8d47b]">{brushDensity}</span>
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    step={1}
                    value={brushDensity}
                    onChange={(e) => onChangeBrushDensity(parseInt(e.target.value, 10))}
                    className="w-full accent-[#a8d47b]"
                  />
                </div>
                <button
                  type="button"
                  onClick={onToggleBrushMixAll}
                  className={`w-full rounded-[7px] border px-2 py-1.5 text-[11px] font-semibold cursor-pointer ${
                    brushMixAll
                      ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                      : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                  }`}
                >
                  Brush Mode: {brushMixAll ? 'Mix All Library Assets' : 'Active Asset Only'}
                </button>
              </>
            )}

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={onToggleRandomYaw}
                className={`rounded-[7px] border px-2 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  randomYaw
                    ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Random Yaw: {randomYaw ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={onToggleRandomScaleJitter}
                className={`rounded-[7px] border px-2 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  randomScaleJitter
                    ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
                }`}
              >
                Scale ±20%: {randomScaleJitter ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        )}

        {tool === 'erase' && (
          <div className="mt-2.5 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
            <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
              <span>Erase radius</span>
              <span className="font-mono-nums text-[#f28fad]">{brushRadius}m</span>
            </label>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              value={brushRadius}
              onChange={(e) => onChangeBrushRadius(parseInt(e.target.value, 10))}
              className="w-full accent-[#f28fad]"
            />
          </div>
        )}

        {tool === 'move' && (
          <div className="mt-2.5 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 text-[11.5px]">
            {selectedPlacement ? (
              <div className="space-y-1">
                <div className="font-semibold text-[#6fd0c8]">
                  Moving: {selectedPlacement.presetName}
                </div>
                <p className="text-[#a7b7a7]">
                  Click anywhere on island land to move this component, or click another placed asset to pick it up.
                </p>
              </div>
            ) : (
              <p className="text-[#a7b7a7]">
                Click any placed component on the island to pick it up, then click valid land to drop it.
              </p>
            )}
          </div>
        )}

        {tool === 'select' && (
          <div className="mt-2.5 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
            {selectedPlacement ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-semibold text-[#f4d35e]">
                    {selectedPlacement.presetName}
                  </span>
                  <span className="font-mono-nums text-[11px] text-[#a7b7a7]">
                    ({selectedPlacement.x.toFixed(1)}, {selectedPlacement.z.toFixed(1)})
                  </span>
                </div>
                <div>
                  <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Rotation</span>
                    <span className="font-mono-nums text-[#a8d47b]">
                      {Math.round((selectedPlacement.rotationY * 180) / Math.PI)}°
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={Math.round(((selectedPlacement.rotationY * 180) / Math.PI + 360) % 360)}
                    onChange={(e) =>
                      onUpdateSelectedPlacement({ rotationY: (parseFloat(e.target.value) * Math.PI) / 180 })
                    }
                    className="w-full accent-[#a8d47b]"
                  />
                </div>
                <div>
                  <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                    <span>Scale</span>
                    <span className="font-mono-nums text-[#a8d47b]">
                      {selectedPlacement.scale.toFixed(2)}×
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.4}
                    max={2.2}
                    step={0.05}
                    value={selectedPlacement.scale}
                    onChange={(e) => onUpdateSelectedPlacement({ scale: parseFloat(e.target.value) })}
                    className="w-full accent-[#a8d47b]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={onDuplicateSelectedPlacement}
                    className="rounded-[7px] border border-[#4a634b] bg-[#213022] py-1.5 text-[11.5px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer"
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    onClick={onDeleteSelectedPlacement}
                    className="rounded-[7px] border border-[#5f3542] bg-[#2a191f] py-1.5 text-[11.5px] font-semibold text-[#f28fad] hover:border-[#f28fad] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-[11.5px] text-[#a7b7a7]">
                Click any placed component on the island to inspect, rotate, scale, duplicate, or delete it.
              </p>
            )}
          </div>
        )}

        {tool === 'road' && (
          <div className="mt-2.5 space-y-2.5 rounded-[9px] border border-[#4a634b] bg-[#101913] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#e8ffd4]">Road Maker</span>
              <span className="font-mono-nums text-[10.5px] text-[#f4d35e]">
                {draftPoints.length} pt{draftPoints.length === 1 ? '' : 's'} drafted
              </span>
            </div>
            <p className="text-[11px] leading-snug text-[#a7b7a7]">
              Click points across the island terrain to trace a smooth road, then click Finish Road.
            </p>

            <div className="grid grid-cols-2 gap-1">
              {ROAD_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeRoadStyle(opt.id)}
                  className={`flex items-center gap-1.5 rounded-[7px] border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                    roadStyle === opt.id
                      ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                      : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7] hover:text-[#edf4e9]'
                  }`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                    style={{ backgroundColor: opt.swatch }}
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}
            </div>

            <div>
              <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Road width</span>
                <span className="font-mono-nums text-[#a8d47b]">{roadWidth.toFixed(1)}m</span>
              </label>
              <input
                type="range"
                min={1.2}
                max={6.0}
                step={0.2}
                value={roadWidth}
                onChange={(e) => onChangeRoadWidth(parseFloat(e.target.value))}
                className="w-full accent-[#a8d47b]"
              />
            </div>

            <button
              type="button"
              onClick={onToggleRoadCurbs}
              className={`w-full rounded-[7px] border px-2 py-1.5 text-[11px] font-semibold cursor-pointer ${
                roadCurbs
                  ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                  : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
              }`}
            >
              Border Curbs / Rails: {roadCurbs ? 'ON' : 'OFF'}
            </button>

            <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
              <button
                type="button"
                disabled={draftPoints.length < 2}
                onClick={onCommitDraft}
                className={btnPrimary}
              >
                Finish Road
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={onUndoDraftPoint}
                className={btnBase}
              >
                Undo Pt
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={onClearDraft}
                className={btnBase}
              >
                Clear
              </button>
            </div>

            {roads.length > 0 && (
              <div className="space-y-1 border-t border-[#34443a] pt-2">
                <div className="text-[11px] font-semibold text-[#a7b7a7]">
                  Built Roads ({roads.length})
                </div>
                <div className="max-h-[110px] space-y-1 overflow-y-auto pr-0.5">
                  {roads.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[11px]"
                    >
                      <span className="truncate text-[#edf4e9]">
                        {r.name} · {r.width.toFixed(1)}m · {r.points.length}pts
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteRoad(r.id)}
                        className="shrink-0 text-[#a7b7a7] hover:text-[#f28fad] cursor-pointer"
                      >
                        Del
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tool === 'barrier' && (
          <div className="mt-2.5 space-y-2.5 rounded-[9px] border border-[#3d6b69] bg-[#101913] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#6fd0c8]">Barrier Maker</span>
              <span className="font-mono-nums text-[10.5px] text-[#f4d35e]">
                {draftPoints.length} pt{draftPoints.length === 1 ? '' : 's'} drafted
              </span>
            </div>
            <p className="text-[11px] leading-snug text-[#a7b7a7]">
              Click points along terrain to build fences, stone walls, palisades, or railings.
            </p>

            <div className="grid grid-cols-2 gap-1">
              {BARRIER_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeBarrierStyle(opt.id)}
                  className={`flex items-center gap-1.5 rounded-[7px] border px-2 py-1.5 text-[11px] font-medium cursor-pointer ${
                    barrierStyle === opt.id
                      ? 'border-[#6fd0c8] bg-[#1b3130] text-[#d9faf6]'
                      : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7] hover:text-[#edf4e9]'
                  }`}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                    style={{ backgroundColor: opt.swatch }}
                  />
                  <span className="truncate">{opt.label}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 flex justify-between text-[11px] text-[#d9e5d5]">
                  <span>Height</span>
                  <span className="font-mono-nums text-[#6fd0c8]">{barrierHeight.toFixed(2)}m</span>
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={3.0}
                  step={0.1}
                  value={barrierHeight}
                  onChange={(e) => onChangeBarrierHeight(parseFloat(e.target.value))}
                  className="w-full accent-[#6fd0c8]"
                />
              </div>
              <div>
                <label className="mb-1 flex justify-between text-[11px] text-[#d9e5d5]">
                  <span>Post span</span>
                  <span className="font-mono-nums text-[#6fd0c8]">{barrierSpacing.toFixed(1)}m</span>
                </label>
                <input
                  type="range"
                  min={1.2}
                  max={4.5}
                  step={0.1}
                  value={barrierSpacing}
                  onChange={(e) => onChangeBarrierSpacing(parseFloat(e.target.value))}
                  className="w-full accent-[#6fd0c8]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleBarrierClosed}
              className={`w-full rounded-[7px] border px-2 py-1.5 text-[11px] font-semibold cursor-pointer ${
                barrierClosed
                  ? 'border-[#6fd0c8] bg-[#1b3130] text-[#d9faf6]'
                  : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7]'
              }`}
            >
              Closed Perimeter Loop: {barrierClosed ? 'ON' : 'OFF'}
            </button>

            <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
              <button
                type="button"
                disabled={draftPoints.length < 2}
                onClick={onCommitDraft}
                className={btnPrimary}
              >
                Finish Barrier
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={onUndoDraftPoint}
                className={btnBase}
              >
                Undo Pt
              </button>
              <button
                type="button"
                disabled={draftPoints.length === 0}
                onClick={onClearDraft}
                className={btnBase}
              >
                Clear
              </button>
            </div>

            {barriers.length > 0 && (
              <div className="space-y-1 border-t border-[#34443a] pt-2">
                <div className="text-[11px] font-semibold text-[#a7b7a7]">
                  Built Barriers ({barriers.length})
                </div>
                <div className="max-h-[110px] space-y-1 overflow-y-auto pr-0.5">
                  {barriers.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[11px]"
                    >
                      <span className="truncate text-[#edf4e9]">
                        {b.name} · {b.height.toFixed(1)}m{b.closed ? ' · Loop' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteBarrier(b.id)}
                        className="shrink-0 text-[#a7b7a7] hover:text-[#f28fad] cursor-pointer"
                      >
                        Del
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button type="button" disabled={!canUndo} onClick={onUndoPlacement} className={btnBase}>
            Undo Last
          </button>
          <button
            type="button"
            disabled={placements.length === 0 && roads.length === 0 && barriers.length === 0}
            onClick={onClearIsland}
            className={btnBase}
          >
            Empty ({placements.length + roads.length + barriers.length})
          </button>
        </div>

        <div className="mt-2.5 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[#e8ffd4]">Auto-Populate Biome</span>
            <span className="text-[10.5px] text-[#a7b7a7]">Slope &amp; shore aware</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(['light', 'medium', 'lush'] as ScatterDensityPreset[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChangeScatterDensity(lvl)}
                className={`rounded-[7px] border py-1 text-[11px] font-medium capitalize cursor-pointer ${
                  scatterDensity === lvl
                    ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7] hover:text-[#edf4e9]'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onAutoPopulateIsland}
            className={`${btnPrimary} w-full`}
          >
            Scatter Library Across Island
          </button>
        </div>
      </div>

      <div>
        <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
          Island Terrain
        </h2>
        <div className="grid grid-cols-3 gap-1.5">
          {SHAPE_BUTTONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onChangeIslandConfig({ ...islandConfig, shape: s.id })}
              className={`rounded-[8px] border py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                islandConfig.shape === s.id
                  ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'border-[#34443a] bg-[#202d25] text-[#edf4e9]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="mt-2.5 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
          <div>
            <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
              <span>Island radius</span>
              <span className="font-mono-nums text-[#a8d47b]">{islandConfig.radius}m</span>
            </label>
            <input
              type="range"
              min={24}
              max={54}
              step={2}
              value={islandConfig.radius}
              onChange={(e) => onChangeIslandConfig({ ...islandConfig, radius: parseInt(e.target.value, 10) })}
              className="w-full accent-[#a8d47b]"
            />
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <select
              value={islandConfig.season}
              onChange={(e) => onChangeIslandConfig({ ...islandConfig, season: e.target.value as SeasonId })}
              className="rounded-[7px] border border-[#34443a] bg-[#18231d] px-2 py-1.5 text-[12px] text-[#edf4e9]"
            >
              <option value="spring">Spring Biome</option>
              <option value="summer">Summer Biome</option>
              <option value="autumn">Autumn Biome</option>
              <option value="winter">Winter Biome</option>
              <option value="undead">Undead Biome</option>
            </select>
            <button type="button" onClick={onRandomizeIslandSeed} className={btnBase}>
              New Shape #{islandConfig.seed}
            </button>
          </div>
        </div>

        <div className="mt-2.5 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold text-[#e8ffd4]">Ground Texture (PBR)</span>
            <span className="text-[10.5px] text-[#a7b7a7]">
              {(islandConfig.ground?.surface ?? 'auto') === 'auto' ? 'Biome-matched' : 'Custom surface'}
            </span>
          </div>
          {(() => {
            const gCfg: GroundTextureSettings = islandConfig.ground || DEFAULT_GROUND_TEXTURE_SETTINGS;
            const updateGround = (patch: Partial<GroundTextureSettings>) =>
              onChangeIslandConfig({
                ...islandConfig,
                ground: { ...gCfg, ...patch },
              });
            return (
              <>
                <div className="grid grid-cols-4 gap-1">
                  {GROUND_SURFACE_OPTIONS.map((opt) => {
                    const active = gCfg.surface === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.label}
                        onClick={() => updateGround({ surface: opt.id as GroundTextureId })}
                        className={`flex items-center gap-1 rounded-[7px] border px-1.5 py-1.5 text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-[#a8d47b] bg-[#243425] text-[#e8ffd4]'
                            : 'border-[#34443a] bg-[#18231d] text-[#a7b7a7] hover:text-[#edf4e9]'
                        }`}
                      >
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-white/25"
                          style={{ backgroundColor: opt.swatch }}
                        />
                        <span className="truncate">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                <div>
                  <label className="mb-1 flex justify-between text-[11px] text-[#d9e5d5]">
                    <span>Tile size</span>
                    <span className="font-mono-nums text-[#a8d47b]">{gCfg.tileSize.toFixed(1)}m</span>
                  </label>
                  <input
                    type="range"
                    min={2.5}
                    max={14}
                    step={0.5}
                    value={gCfg.tileSize}
                    onChange={(e) => updateGround({ tileSize: parseFloat(e.target.value) })}
                    className="w-full accent-[#a8d47b]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 flex justify-between text-[11px] text-[#d9e5d5]">
                      <span>Relief</span>
                      <span className="font-mono-nums text-[#a8d47b]">{gCfg.normalStrength.toFixed(1)}×</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      value={gCfg.normalStrength}
                      onChange={(e) => updateGround({ normalStrength: parseFloat(e.target.value) })}
                      className="w-full accent-[#a8d47b]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 flex justify-between text-[11px] text-[#d9e5d5]">
                      <span>Roughness</span>
                      <span className="font-mono-nums text-[#a8d47b]">{gCfg.roughness.toFixed(2)}</span>
                    </label>
                    <input
                      type="range"
                      min={0.4}
                      max={1}
                      step={0.05}
                      value={gCfg.roughness}
                      onChange={(e) => updateGround({ roughness: parseFloat(e.target.value) })}
                      className="w-full accent-[#a8d47b]"
                    />
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      </div>

      <div>
        <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
          Optimization Profile
        </h2>
        <div className="grid grid-cols-3 gap-1 rounded-[10px] border border-[#34443a] bg-[#101913] p-1">
          {PROFILE_BUTTONS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onChangeOptimization({ ...optimization, qualityProfile: p.id })}
              className={`rounded-[7px] py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                optimization.qualityProfile === p.id
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:text-[#edf4e9]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="mt-2 space-y-2 rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] text-[#d9e5d5]">Foliage shadows (costly)</span>
            <button
              type="button"
              onClick={() =>
                onChangeOptimization({ ...optimization, foliageShadows: !optimization.foliageShadows })
              }
              className={`rounded-[7px] border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                optimization.foliageShadows
                  ? 'border-[#f0a030] bg-[#2f2617] text-[#f4d35e]'
                  : 'border-[#a8d47b] bg-[#213022] text-[#cbe9a7]'
              }`}
            >
              {optimization.foliageShadows ? 'ON' : 'OFF (Fast)'}
            </button>
          </div>
          <div>
            <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
              <span>Distance culling</span>
              <span className="font-mono-nums text-[#a8d47b]">{optimization.cullDistance}m</span>
            </label>
            <input
              type="range"
              min={35}
              max={160}
              step={5}
              value={optimization.cullDistance}
              onChange={(e) =>
                onChangeOptimization({ ...optimization, cullDistance: parseInt(e.target.value, 10) })
              }
              className="w-full accent-[#a8d47b]"
            />
          </div>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono-nums">
          <div className="rounded-[8px] border border-[#34443a] bg-[#101913] p-2">
            <div className="text-[10.5px] text-[#a7b7a7]">FPS / Draw Calls</div>
            <div className="text-[13px] font-bold text-[#a8d47b]">
              {metrics.fps} · {metrics.drawCalls} dc
            </div>
          </div>
          <div className="rounded-[8px] border border-[#34443a] bg-[#101913] p-2">
            <div className="text-[10.5px] text-[#a7b7a7]">Visible Triangles</div>
            <div className="text-[13px] font-bold text-[#a8d47b]">
              {formatCount(metrics.visibleTriangles)}
            </div>
          </div>
          <div className="rounded-[8px] border border-[#34443a] bg-[#101913] p-2">
            <div className="text-[10.5px] text-[#a7b7a7]">Placed / Visible</div>
            <div className="text-[13px] font-bold text-[#a8d47b]">
              {placements.length} · {metrics.geometryObjects}
            </div>
          </div>
          <div className="rounded-[8px] border border-[#34443a] bg-[#101913] p-2">
            <div className="text-[10.5px] text-[#a7b7a7]">GPU Geos / Tex</div>
            <div className="text-[13px] font-bold text-[#a8d47b]">
              {metrics.gpuGeometries} / {metrics.gpuTextures}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-1.5 pt-1">
        <button
          type="button"
          disabled={isExporting}
          onClick={onExportIslandGlb}
          className={`${btnPrimary} w-full`}
        >
          Export Built Island (GLB)
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={onExportIslandJson} className={btnBase}>
            Export Layout JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportIslandJson(f);
              e.target.value = '';
            }}
          />
          <button type="button" onClick={() => importInputRef.current?.click()} className={btnBase}>
            Import Island JSON
          </button>
        </div>
      </div>
    </div>
  );
};
