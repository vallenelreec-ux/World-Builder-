import React, { useMemo, useState } from 'react';
import type { SavedIslandEntry, SeasonId } from '../../types/lab';
import {
  TERRAIN_RESOLUTION_CELL_SIZE,
  type TerrainResolution,
  type WorldProject,
  type WorldProjectSummary,
} from '../../types/world';
import {
  CHUNK_SIZE_OPTIONS,
  WORLD_DIMENSION_QUICK_PICKS,
  WORLD_PRESET_CATALOG,
  clampWorldDimension,
  createWorldFromPreset,
  estimateWorldMemory,
  type WorldPresetId,
} from '../../world/WorldPresets';

interface NewWorldWizardProps {
  isOpen: boolean;
  onClose: () => void;
  v7Islands: SavedIslandEntry[];
  activeV7IslandId: string;
  savedWorldProjects: WorldProjectSummary[];
  activeWorldProjectId: string;
  onCreateWorld: (project: WorldProject, warnings: string[]) => void;
  onOpenSavedWorld: (id: string) => void;
  onRestoreRecovery: (id: string) => void;
  onDeleteSavedWorld: (id: string) => void;
  onOpenV7QuickStart: () => void;
}

const RESOLUTION_OPTIONS: ReadonlyArray<{
  id: TerrainResolution;
  label: string;
  detail: string;
}> = [
  { id: 'draft', label: 'Draft', detail: '2.0m cell' },
  { id: 'balanced', label: 'Balanced', detail: '1.0m cell' },
  { id: 'high', label: 'High', detail: '0.5m cell' },
  { id: 'ultra', label: 'Ultra', detail: '0.25m cell' },
];

export const NewWorldWizard: React.FC<NewWorldWizardProps> = ({
  isOpen,
  onClose,
  v7Islands,
  activeV7IslandId,
  savedWorldProjects,
  activeWorldProjectId,
  onCreateWorld,
  onOpenSavedWorld,
  onRestoreRecovery,
  onDeleteSavedWorld,
  onOpenV7QuickStart,
}) => {
  const [section, setSection] = useState<'create' | 'saved'>('create');
  const [preset, setPreset] = useState<WorldPresetId>('single');
  const [worldName, setWorldName] = useState('Archipelago Sector 01');
  const [width, setWidth] = useState(256);
  const [length, setLength] = useState(256);
  const [seaLevel, setSeaLevel] = useState(0);
  const [terrainResolution, setTerrainResolution] = useState<TerrainResolution>('balanced');
  const [chunkSize, setChunkSize] = useState<number>(64);
  const [seed, setSeed] = useState(4812);
  const [season, setSeason] = useState<SeasonId>('summer');
  const [selectedV7Id, setSelectedV7Id] = useState<string>(activeV7IslandId || v7Islands[0]?.id || '');

  const memoryEstimate = useMemo(
    () =>
      estimateWorldMemory({
        width,
        length,
        terrainResolution,
        chunkSize,
      }),
    [width, length, terrainResolution, chunkSize],
  );

  if (!isOpen) return null;

  const selectedV7Entry =
    v7Islands.find((i) => i.id === selectedV7Id) ??
    v7Islands.find((i) => i.id === activeV7IslandId) ??
    v7Islands[0] ??
    null;

  const handleSelectPreset = (nextPreset: WorldPresetId) => {
    setPreset(nextPreset);
    const meta = WORLD_PRESET_CATALOG.find((p) => p.id === nextPreset);
    if (!meta) return;
    setWidth(meta.defaultWidth);
    setLength(meta.defaultLength);
    setSeaLevel(meta.defaultSeaLevel);
    setTerrainResolution(meta.defaultResolution);
    if (nextPreset === 'v7-preset' && selectedV7Entry) {
      setWorldName(`${selectedV7Entry.name} (V8)`);
      setSeed(selectedV7Entry.config.seed);
      setSeason(selectedV7Entry.config.season);
    } else if (nextPreset !== 'v7-preset') {
      setWorldName(`${meta.label} World`);
    }
  };

  const handleRandomSeed = () => {
    const nextSeed = Math.floor(1000 + Math.random() * 89999);
    setSeed(nextSeed);
  };

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const { project, warnings } = createWorldFromPreset({
      preset,
      name: worldName,
      width: clampWorldDimension(width, 256),
      length: clampWorldDimension(length, 256),
      seaLevel,
      terrainResolution,
      chunkSize,
      seed,
      season,
      v7SourceEntry: preset === 'v7-preset' ? selectedV7Entry : null,
    });
    onCreateWorld(project, warnings);
  };

  const inputBase =
    'min-h-[44px] w-full rounded-[8px] border border-[#34443a] bg-[#101913] px-3 py-2 text-[13px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="World Project Wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-xs max-md:items-end max-md:p-0"
    >
      <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[14px] border border-[#34443a] bg-[#18231d] text-[#edf4e9] max-md:max-h-[94dvh] max-md:rounded-b-none max-md:rounded-t-[18px]">
        <div className="flex items-center justify-between gap-4 border-b border-[#34443a] px-5 py-3.5 max-md:px-4">
          <div className="min-w-0">
            <h2 className="m-0 truncate text-[17px] font-bold tracking-tight text-[#edf4e9]">
              New World Wizard
            </h2>
            <p className="m-0 text-[12px] text-[#a7b7a7]">
              Configure independent world dimensions, grid resolution, and starting layout
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-[8px] border border-[#34443a] bg-[#202d25] px-3 text-[13px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
          >
            Close
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 border-b border-[#34443a] bg-[#131d17] px-5 py-2.5 max-md:flex-wrap max-md:px-4">
          <div className="flex items-center gap-1 rounded-[9px] border border-[#34443a] bg-[#101913] p-1">
            <button
              type="button"
              onClick={() => setSection('create')}
              className={`min-h-[38px] rounded-[7px] px-3 text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                section === 'create'
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:text-[#edf4e9]'
              }`}
            >
              Create New World
            </button>
            <button
              type="button"
              onClick={() => setSection('saved')}
              className={`min-h-[38px] rounded-[7px] px-3 text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                section === 'saved'
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:text-[#edf4e9]'
              }`}
            >
              Saved Worlds ({savedWorldProjects.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenV7QuickStart}
            className="min-h-[40px] rounded-[8px] border border-[#4a634b] bg-[#213022] px-3 text-[12px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
          >
            Open V7 Quick Start
          </button>
        </div>

        {section === 'create' ? (
          <form onSubmit={handleSubmitCreate} className="flex min-h-0 flex-1 flex-col">
            <div className="grid min-h-0 flex-1 grid-cols-[1.25fr_1fr] gap-5 overflow-y-auto p-5 max-lg:grid-cols-1 max-md:p-4">
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-[12px] font-semibold text-[#d9e5d5]">
                    World Name
                  </label>
                  <input
                    type="text"
                    value={worldName}
                    onChange={(e) => setWorldName(e.target.value)}
                    placeholder="My Island World"
                    className={inputBase}
                  />
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[#d9e5d5]">Starting Template</span>
                    <span className="text-[11px] text-[#a7b7a7]">Editable later in 2D Island Editor</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
                    {WORLD_PRESET_CATALOG.map((item) => {
                      const active = preset === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectPreset(item.id)}
                          className={`flex min-h-[54px] flex-col items-start justify-center rounded-[9px] border px-3 py-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#a8d47b] bg-[#263626] text-[#e8ffd4]'
                              : 'border-[#34443a] bg-[#101913] text-[#edf4e9] hover:border-[#4e6656]'
                          }`}
                        >
                          <span className="text-[13px] font-semibold whitespace-nowrap">{item.label}</span>
                          <span className="mt-0.5 text-[11px] leading-snug text-[#a7b7a7]">
                            {item.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {preset === 'v7-preset' && (
                  <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3.5">
                    <label className="mb-1.5 block text-[12px] font-semibold text-[#d9e5d5]">
                      Source V7 Island Layout (Non-Destructive Copy)
                    </label>
                    <select
                      value={selectedV7Entry?.id || ''}
                      onChange={(e) => {
                        const next = v7Islands.find((i) => i.id === e.target.value);
                        setSelectedV7Id(e.target.value);
                        if (next) {
                          setWorldName(`${next.name} (V8)`);
                          setSeed(next.config.seed);
                          setSeason(next.config.season);
                        }
                      }}
                      className={inputBase}
                    >
                      {v7Islands.map((isl) => (
                        <option key={isl.id} value={isl.id}>
                          {isl.name} · {isl.config.shape} · {isl.placements.length} assets
                        </option>
                      ))}
                    </select>
                    {selectedV7Entry && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-[#a7b7a7] font-mono-nums">
                        <span>{selectedV7Entry.placements.length} placements</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedV7Entry.roads?.length ?? 0} roads</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedV7Entry.barriers?.length ?? 0} barriers</span>
                        <span aria-hidden="true">·</span>
                        <span>Seed #{selectedV7Entry.config.seed}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#d9e5d5]">
                      World Dimensions (World Units)
                    </span>
                    <span className="text-[11px] text-[#a7b7a7]">Independent of Grid Resolution</span>
                  </div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {WORLD_DIMENSION_QUICK_PICKS.map((q) => (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => {
                          setWidth(q.width);
                          setLength(q.length);
                        }}
                        className={`min-h-[38px] rounded-[7px] border px-2.5 text-[12px] font-mono-nums cursor-pointer whitespace-nowrap ${
                          width === q.width && length === q.length
                            ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                            : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#4e6656]'
                        }`}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Width (X, m)</label>
                      <input
                        type="number"
                        min={64}
                        max={4096}
                        step={16}
                        value={width}
                        onChange={(e) => setWidth(Number(e.target.value) || 64)}
                        className={`${inputBase} font-mono-nums`}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Length (Z, m)</label>
                      <input
                        type="number"
                        min={64}
                        max={4096}
                        step={16}
                        value={length}
                        onChange={(e) => setLength(Number(e.target.value) || 64)}
                        className={`${inputBase} font-mono-nums`}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3.5 space-y-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-[#d9e5d5]">
                        Terrain Resolution
                      </span>
                      <span className="font-mono-nums text-[11px] text-[#a8d47b]">
                        {TERRAIN_RESOLUTION_CELL_SIZE[terrainResolution]}m spacing
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {RESOLUTION_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTerrainResolution(opt.id)}
                          className={`min-h-[44px] rounded-[8px] border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                            terrainResolution === opt.id
                              ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                              : 'border-[#34443a] bg-[#18231d] text-[#d9e5d5] hover:border-[#4e6656]'
                          }`}
                        >
                          <div className="text-[12.5px] font-semibold whitespace-nowrap">{opt.label}</div>
                          <div className="font-mono-nums text-[11px] text-[#a7b7a7]">{opt.detail}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Chunk Size (m)</label>
                      <select
                        value={chunkSize}
                        onChange={(e) => setChunkSize(Number(e.target.value))}
                        className={`${inputBase} font-mono-nums`}
                      >
                        {CHUNK_SIZE_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}×{c}m
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Sea Level (m)</label>
                      <input
                        type="number"
                        min={-20}
                        max={50}
                        step={0.5}
                        value={seaLevel}
                        onChange={(e) => setSeaLevel(Number(e.target.value) || 0)}
                        className={`${inputBase} font-mono-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">Season</label>
                      <select
                        value={season}
                        onChange={(e) => setSeason(e.target.value as SeasonId)}
                        className={inputBase}
                      >
                        <option value="summer">Summer</option>
                        <option value="spring">Spring</option>
                        <option value="autumn">Autumn</option>
                        <option value="winter">Winter</option>
                        <option value="undead">Undead</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-[#a7b7a7]">World Seed</label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          value={seed}
                          onChange={(e) => setSeed(parseInt(e.target.value, 10) || 0)}
                          className={`${inputBase} min-w-0 flex-1 font-mono-nums`}
                        />
                        <button
                          type="button"
                          onClick={handleRandomSeed}
                          className="min-h-[44px] shrink-0 rounded-[8px] border border-[#34443a] bg-[#202d25] px-2.5 text-[12px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
                        >
                          Rand
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-3.5 text-[12px]">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-semibold text-[#d9e5d5]">Memory &amp; Chunk Forecast</span>
                    <span className="font-mono-nums text-[11.5px] text-[#a8d47b]">
                      {memoryEstimate.riskLevel.toUpperCase()}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between border-t border-[#243229] pt-1.5">
                      <span className="text-[#a7b7a7]">Physical Size</span>
                      <span className="font-mono-nums text-[#edf4e9]">
                        {memoryEstimate.width}m × {memoryEstimate.length}m
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#243229] pt-1.5">
                      <span className="text-[#a7b7a7]">Chunk Grid</span>
                      <span className="font-mono-nums text-[#edf4e9]">
                        {memoryEstimate.chunksX} × {memoryEstimate.chunksZ} ({memoryEstimate.totalChunks} chunks)
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#243229] pt-1.5">
                      <span className="text-[#a7b7a7]">Height Samples</span>
                      <span className="font-mono-nums text-[#edf4e9]">
                        {memoryEstimate.worldGridCols.toLocaleString()} × {memoryEstimate.worldGridRows.toLocaleString()}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#243229] pt-1.5">
                      <span className="text-[#a7b7a7]">Est. Working Memory</span>
                      <span className="font-mono-nums font-semibold text-[#a8d47b]">
                        {memoryEstimate.estimatedTotalMb.toFixed(2)} MB
                      </span>
                    </div>
                  </div>

                  {memoryEstimate.warnings.length > 0 && (
                    <div className="mt-3 rounded-[8px] border border-[#6a572a] bg-[#241e12] p-2.5 text-[11.5px] leading-relaxed text-[#f2d488]">
                      <div className="font-semibold">Device Budget Notice</div>
                      {memoryEstimate.warnings.map((w, idx) => (
                        <div key={idx} className="mt-0.5">
                          {w}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[#34443a] bg-[#131d17] px-5 py-3.5 max-md:flex-col max-md:items-stretch max-md:px-4">
              <div className="text-[11.5px] text-[#a7b7a7]">
                Stored in IndexedDB (`island-world-project-v8`) · V7 islands remain untouched
              </div>
              <div className="flex items-center gap-2 max-md:justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-[9px] border border-[#34443a] bg-[#202d25] px-4 text-[13px] font-medium text-[#edf4e9] hover:border-[#4e6656] cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-[9px] border border-[#a8d47b] bg-[#a8d47b] px-5 text-[13px] font-bold text-[#142012] hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  Create World Project
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 max-md:p-4">
            {savedWorldProjects.length === 0 ? (
              <div className="rounded-[10px] border border-[#34443a] bg-[#101913] p-6 text-center text-[13px] text-[#a7b7a7]">
                No V8 world projects saved in IndexedDB yet. Switch to Create New World or migrate a V7 island.
              </div>
            ) : (
              <div className="space-y-2">
                {savedWorldProjects.map((proj) => {
                  const isActive = proj.id === activeWorldProjectId;
                  return (
                    <div
                      key={proj.id}
                      className={`flex items-center justify-between gap-3 rounded-[10px] border px-4 py-3 max-sm:flex-col max-sm:items-stretch ${
                        isActive
                          ? 'border-[#a8d47b] bg-[#213022]'
                          : 'border-[#34443a] bg-[#101913]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[14px] font-semibold text-[#edf4e9]">
                          {proj.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] text-[#a7b7a7] font-mono-nums">
                          <span>{proj.width}×{proj.length}m</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.islandCount} islands</span>
                          <span aria-hidden="true">·</span>
                          <span>{proj.placementCount} assets</span>
                          {proj.hasRecovery && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#f2d488]">Autosave recovery available</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {proj.hasRecovery && (
                          <button
                            type="button"
                            onClick={() => onRestoreRecovery(proj.id)}
                            className="min-h-[40px] rounded-[8px] border border-[#6a572a] bg-[#241e12] px-3 text-[12px] font-semibold text-[#f2d488] hover:border-[#f2d488] cursor-pointer whitespace-nowrap"
                          >
                            Recover Draft
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenSavedWorld(proj.id)}
                          className="min-h-[40px] rounded-[8px] border border-[#a8d47b] bg-[#a8d47b] px-3.5 text-[12px] font-bold text-[#142012] hover:opacity-90 cursor-pointer whitespace-nowrap"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSavedWorld(proj.id)}
                          className="min-h-[40px] rounded-[8px] border border-[#34443a] bg-[#202d25] px-3 text-[12px] text-[#a7b7a7] hover:text-[#f28fad] cursor-pointer whitespace-nowrap"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
