import { useMemo, useRef, useState, type DragEvent } from 'react';
import { BUILTIN_OBJECT_TEMPLATES } from '../../engine/ProceduralObjectTemplates';
import { buildMergedNatureCatalog } from '../../nature/VegetationCluster';
import type { CustomGlbAssetInfo, SavedPresetEntry } from '../../types/lab';

export type AssetBrowserCategory = 'all' | 'presets' | 'glbs' | 'objects' | 'nature';
export type AssetBrowserViewMode = 'grid' | 'list';

export interface AssetBrowserProps {
  savedPresets: SavedPresetEntry[];
  customGlbs: CustomGlbAssetInfo[];
  activeGlbId: string | null;
  activeIslandPresetId: string | null;
  onLoadPreset: (id: string) => void;
  onPaintPresetInWorld: (id: string) => void;
  onDeletePreset: (id: string) => void;
  onImportPresetFile: (file: File) => void;
  onAddStarterAssets: () => void;
  onImportGlbFiles: (files: FileList | File[]) => void;
  onSelectGlb: (id: string) => void;
  onSaveGlbToLibrary: (id: string) => void;
  onDeleteGlb: (id: string) => void;
  onPlaceWorldObjectTemplate: (templateId: string) => void;
  onPaintWorldNatureItem: (presetId: string) => void;
}

interface UnifiedAssetItem {
  key: string;
  id: string;
  category: Exclude<AssetBrowserCategory, 'all'>;
  name: string;
  subtitle: string;
  badge: string;
  accent: string;
  iconKind: 'tree' | 'bush' | 'flower' | 'grass' | 'rock' | 'glb' | 'building' | 'prop';
  isActive?: boolean;
}

const PAGE_SIZE = 40;

const ICON_GLYPHS: Record<UnifiedAssetItem['iconKind'], string> = {
  tree: 'TR',
  bush: 'BS',
  flower: 'FL',
  grass: 'GR',
  rock: 'RK',
  glb: '3D',
  building: 'BL',
  prop: 'PR',
};

const ICON_COLORS: Record<UnifiedAssetItem['iconKind'], string> = {
  tree: '#5a8f49',
  bush: '#4d8858',
  flower: '#b57b9c',
  grass: '#7a9e48',
  rock: '#7b878a',
  glb: '#5f89b5',
  building: '#b38c54',
  prop: '#8e7bb0',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getPresetIconKind(preset: SavedPresetEntry['preset']): UnifiedAssetItem['iconKind'] {
  if (preset.type === 'glb') return 'glb';
  return preset.type;
}

function getPresetSpeciesLabel(preset: SavedPresetEntry['preset']): string {
  switch (preset.type) {
    case 'tree':
      return preset.species;
    case 'bush':
      return preset.bushSpecies ?? 'dense';
    case 'flower':
      return preset.flowerSpecies ?? 'daisy';
    case 'grass':
      return preset.grassSpecies ?? 'meadow';
    case 'rock':
      return preset.rockSpecies ?? 'boulder';
    case 'glb':
      return preset.customGlbName ?? 'glb';
  }
}

export const AssetBrowser = ({
  savedPresets,
  customGlbs,
  activeGlbId,
  activeIslandPresetId,
  onLoadPreset,
  onPaintPresetInWorld,
  onDeletePreset,
  onImportPresetFile,
  onAddStarterAssets,
  onImportGlbFiles,
  onSelectGlb,
  onSaveGlbToLibrary,
  onDeleteGlb,
  onPlaceWorldObjectTemplate,
  onPaintWorldNatureItem,
}: AssetBrowserProps) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<AssetBrowserCategory>('all');
  const [viewMode, setViewMode] = useState<AssetBrowserViewMode>('grid');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [isDragOver, setIsDragOver] = useState(false);

  const glbInputRef = useRef<HTMLInputElement>(null);
  const presetInputRef = useRef<HTMLInputElement>(null);

  const allItems = useMemo<UnifiedAssetItem[]>(() => {
    const items: UnifiedAssetItem[] = [];

    for (const entry of savedPresets) {
      const iconKind = getPresetIconKind(entry.preset);
      items.push({
        key: `preset:${entry.id}`,
        id: entry.id,
        category: 'presets',
        name: entry.name,
        subtitle: `${entry.preset.type} · ${getPresetSpeciesLabel(entry.preset)} · ${entry.preset.palette}`,
        badge: 'Preset',
        accent: ICON_COLORS[iconKind],
        iconKind,
        isActive: activeIslandPresetId === entry.id,
      });
    }

    for (const glb of customGlbs) {
      items.push({
        key: `glb:${glb.id}`,
        id: glb.id,
        category: 'glbs',
        name: glb.name,
        subtitle: `${glb.triangles.toLocaleString()} tris · ${formatBytes(glb.byteLength)}`,
        badge: 'GLB',
        accent: ICON_COLORS.glb,
        iconKind: 'glb',
        isActive: activeGlbId === glb.id,
      });
    }

    for (const obj of BUILTIN_OBJECT_TEMPLATES) {
      items.push({
        key: `object:${obj.id}`,
        id: obj.id,
        category: 'objects',
        name: obj.name,
        subtitle: `${obj.kind} · r=${obj.defaultFootprintRadius.toFixed(1)}m`,
        badge: obj.kind === 'building' ? 'Building' : 'Prop',
        accent: ICON_COLORS[obj.kind],
        iconKind: obj.kind,
      });
    }

    const natureCatalog = buildMergedNatureCatalog(savedPresets).filter((item) => item.source === 'starter');
    for (const nat of natureCatalog) {
      const iconKind = nat.preset.type === 'glb' ? 'glb' : nat.preset.type;
      items.push({
        key: `nature:${nat.id}`,
        id: nat.id,
        category: 'nature',
        name: nat.name,
        subtitle: `${nat.category} · ${nat.preset.palette}`,
        badge: 'Nature',
        accent: ICON_COLORS[iconKind],
        iconKind,
      });
    }

    return items;
  }, [savedPresets, customGlbs, activeGlbId, activeIslandPresetId]);

  const counts = useMemo(() => {
    const c = { all: allItems.length, presets: 0, glbs: 0, objects: 0, nature: 0 };
    for (const item of allItems) {
      c[item.category] += 1;
    }
    return c;
  }, [allItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.badge.toLowerCase().includes(q)
      );
    });
  }, [allItems, category, query]);

  const visibleItems = filtered.slice(0, visibleLimit);
  const hasMore = filtered.length > visibleLimit;

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);

    const files = Array.from(event.dataTransfer.files || []);
    if (files.length === 0) return;

    const glbFiles = files.filter((f) => /\.(glb|gltf)$/i.test(f.name));
    if (glbFiles.length > 0) {
      onImportGlbFiles(glbFiles);
    }

    const jsonFiles = files.filter((f) => /\.json$/i.test(f.name));
    for (const jsonFile of jsonFiles) {
      onImportPresetFile(jsonFile);
    }
  };

  const renderActions = (item: UnifiedAssetItem) => {
    switch (item.category) {
      case 'presets':
        return (
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => onLoadPreset(item.id)}
              className="rounded-[5px] border border-[#3a4e3f] bg-[#1d2b22] px-1.5 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
            >
              Load
            </button>
            <button
              type="button"
              onClick={() => onPaintPresetInWorld(item.id)}
              className="rounded-[5px] border border-[#34443a] bg-[#17221b] px-1.5 py-0.5 text-[10px] font-medium text-[#b9cbbd] hover:border-[#a8d47b] cursor-pointer"
            >
              World
            </button>
            <button
              type="button"
              aria-label={`Delete preset ${item.name}`}
              onClick={() => onDeletePreset(item.id)}
              className="rounded-[5px] border border-[#4d3330] bg-[#261918] px-1.5 py-0.5 text-[10px] font-medium text-[#e6a89a] hover:border-[#a8564a] cursor-pointer"
            >
              Del
            </button>
          </div>
        );

      case 'glbs':
        return (
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => onSelectGlb(item.id)}
              className="rounded-[5px] border border-[#3a4e3f] bg-[#1d2b22] px-1.5 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
            >
              Inspect
            </button>
            <button
              type="button"
              onClick={() => onSaveGlbToLibrary(item.id)}
              className="rounded-[5px] border border-[#34443a] bg-[#17221b] px-1.5 py-0.5 text-[10px] font-medium text-[#b9cbbd] hover:border-[#a8d47b] cursor-pointer"
            >
              To Lib
            </button>
            <button
              type="button"
              aria-label={`Delete GLB ${item.name}`}
              onClick={() => onDeleteGlb(item.id)}
              className="rounded-[5px] border border-[#4d3330] bg-[#261918] px-1.5 py-0.5 text-[10px] font-medium text-[#e6a89a] hover:border-[#a8564a] cursor-pointer"
            >
              Del
            </button>
          </div>
        );

      case 'objects':
        return (
          <button
            type="button"
            onClick={() => onPlaceWorldObjectTemplate(item.id)}
            className="rounded-[5px] border border-[#3a4e3f] bg-[#1d2b22] px-2 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
          >
            Place
          </button>
        );

      case 'nature':
        return (
          <button
            type="button"
            onClick={() => onPaintWorldNatureItem(item.id)}
            className="rounded-[5px] border border-[#3a4e3f] bg-[#1d2b22] px-2 py-0.5 text-[10px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
          >
            Paint
          </button>
        );
    }
  };

  return (
    <div
      className={`flex h-full min-h-0 flex-col bg-[#121b15] ${
        isDragOver ? 'ring-2 ring-inset ring-[#a8d47b]' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Header & Import Actions */}
      <div className="flex shrink-0 flex-col gap-2 border-b border-[#2c3b31] p-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#9fb2a3]">
            Asset Browser
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => presetInputRef.current?.click()}
              className="rounded-[5px] border border-[#34443a] bg-[#1b2720] px-1.5 py-0.5 text-[10.5px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
            >
              + Preset
            </button>
            <button
              type="button"
              onClick={() => glbInputRef.current?.click()}
              className="rounded-[5px] border border-[#34443a] bg-[#1b2720] px-1.5 py-0.5 text-[10.5px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
            >
              + GLB
            </button>
            {savedPresets.length === 0 && (
              <button
                type="button"
                onClick={onAddStarterAssets}
                className="rounded-[5px] border border-[#4e6656] bg-[#223526] px-1.5 py-0.5 text-[10.5px] font-medium text-[#d8efc4] hover:border-[#a8d47b] cursor-pointer"
              >
                + Starters
              </button>
            )}
          </div>
        </div>

        <input
          ref={glbInputRef}
          type="file"
          accept=".glb,.gltf"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) onImportGlbFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={presetInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportPresetFile(file);
            e.target.value = '';
          }}
        />

        {/* Search + View Toggle */}
        <div className="flex items-center gap-1.5">
          <input
            type="search"
            aria-label="Search assets"
            placeholder="Search presets, GLBs, objects..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="min-w-0 flex-1 rounded-[6px] border border-[#34443a] bg-[#0e1511] px-2 py-1 text-[11.5px] text-[#edf4e9] placeholder-[#6c7f72] focus-visible:outline-2 focus-visible:outline-[#a8d47b]"
          />
          <div className="inline-flex shrink-0 rounded-[6px] border border-[#34443a] bg-[#0e1511] p-0.5">
            <button
              type="button"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                viewMode === 'grid' ? 'bg-[#2c3c2c] text-[#e8ffd4]' : 'text-[#8ea092]'
              }`}
            >
              Grid
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                viewMode === 'list' ? 'bg-[#2c3c2c] text-[#e8ffd4]' : 'text-[#8ea092]'
              }`}
            >
              List
            </button>
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {(
            [
              ['all', 'All'],
              ['presets', 'Presets'],
              ['glbs', 'GLBs'],
              ['objects', 'Objects'],
              ['nature', 'Nature'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={category === id}
              onClick={() => {
                setCategory(id);
                setVisibleLimit(PAGE_SIZE);
              }}
              className={`shrink-0 rounded-[5px] border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                category === id
                  ? 'border-[#5f7f4d] bg-[#243627] text-[#e8ffd4]'
                  : 'border-[#2c3b31] bg-[#162019] text-[#94a698] hover:text-[#edf4e9]'
              }`}
            >
              {label} <span className="font-mono-nums opacity-75">{counts[id]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Items */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {filtered.length === 0 ? (
          <div className="rounded-[8px] border border-dashed border-[#2c3b31] bg-[#101813] p-4 text-center text-[11.5px] text-[#859889]">
            No assets match this filter. Drop <span className="text-[#cde3bd]">.glb</span> or{' '}
            <span className="text-[#cde3bd]">.json</span> files here to import.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 gap-2">
            {visibleItems.map((item) => (
              <div
                key={item.key}
                className={`flex flex-col justify-between rounded-[8px] border p-2 transition-colors ${
                  item.isActive
                    ? 'border-[#7ba85a] bg-[#1a281d]'
                    : 'border-[#2c3b31] bg-[#152019] hover:border-[#425747]'
                }`}
              >
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-1.5">
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[10px] font-bold text-[#0e1511]"
                      style={{ backgroundColor: item.accent }}
                    >
                      {ICON_GLYPHS[item.iconKind]}
                    </div>
                    <span className="rounded-[4px] border border-[#2c3b31] bg-[#101813] px-1.5 py-0.5 text-[9.5px] font-medium text-[#9fb2a3]">
                      {item.badge}
                    </span>
                  </div>
                  <div className="truncate text-[11.5px] font-semibold text-[#edf4e9]" title={item.name}>
                    {item.name}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-[#8ea092]" title={item.subtitle}>
                    {item.subtitle}
                  </div>
                </div>
                <div className="mt-2 pt-1.5 border-t border-[#243229]">{renderActions(item)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {visibleItems.map((item) => (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-2 rounded-[7px] border px-2 py-1.5 ${
                  item.isActive
                    ? 'border-[#7ba85a] bg-[#1a281d]'
                    : 'border-[#2c3b31] bg-[#152019] hover:border-[#425747]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] text-[9.5px] font-bold text-[#0e1511]"
                    style={{ backgroundColor: item.accent }}
                  >
                    {ICON_GLYPHS[item.iconKind]}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[11.5px] font-semibold text-[#edf4e9]" title={item.name}>
                      {item.name}
                    </div>
                    <div className="truncate text-[10px] text-[#8ea092]" title={item.subtitle}>
                      {item.badge} · {item.subtitle}
                    </div>
                  </div>
                </div>
                <div className="shrink-0">{renderActions(item)}</div>
              </div>
            ))}
          </div>
        )}

        {hasMore && (
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            className="mt-2.5 w-full rounded-[6px] border border-[#34443a] bg-[#18231d] py-1.5 text-[11px] font-medium text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer"
          >
            Show more ({filtered.length - visibleLimit} remaining)
          </button>
        )}
      </div>
    </div>
  );
};
