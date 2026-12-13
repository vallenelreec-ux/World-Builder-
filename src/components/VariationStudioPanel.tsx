import React, { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Eye,
  GitCompare,
  RotateCw,
  Shuffle,
  Star,
  X,
} from 'lucide-react';
import { formatCount } from '../core/GeometryUtils';
import type {
  AssetType,
  TreeSpecies,
  VariantConfig,
  VariantLocks,
  VariantStatus,
  VariationSettings,
  VariationStrength,
} from '../types/lab';

interface VariationStudioPanelProps {
  assetType: AssetType;
  species: TreeSpecies;
  settings: VariationSettings;
  locks: VariantLocks;
  variants: VariantConfig[];
  selectedIndex: number;
  statusFilter: VariantStatus | 'all';
  turntableSpin: boolean;
  isCompareMode: boolean;
  onChangeSettings: (next: VariationSettings) => void;
  onChangeLocks: (next: VariantLocks) => void;
  onGenerateVariants: () => void;
  onSelectAndFocusVariant: (idx: number) => void;
  onSetVariantStatus: (idx: number, status: VariantStatus) => void;
  onRandomizeSelected: () => void;
  onOpenSelected: () => void;
  onFilterStatus: (filter: VariantStatus | 'all') => void;
  onToggleTurntable: () => void;
  onCompareLineup: (indices: number[]) => void;
  onBackToGrid: () => void;
  onSaveVariantToPresets: (cfg: VariantConfig) => void;
  onSaveApprovedToPresets: () => void;
  onExportCuratedJson: () => void;
}

const PRESET_COUNTS = [5, 10, 20, 50];

const STATUS_FILTERS: Array<{ id: VariantStatus | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'favorite', label: 'Fav' },
  { id: 'approved', label: 'Appr' },
  { id: 'draft', label: 'Draft' },
  { id: 'rejected', label: 'Rej' },
];

export const VariationStudioPanel: React.FC<VariationStudioPanelProps> = ({
  assetType,
  species,
  settings,
  locks,
  variants,
  selectedIndex,
  statusFilter,
  turntableSpin,
  isCompareMode,
  onChangeSettings,
  onChangeLocks,
  onGenerateVariants,
  onSelectAndFocusVariant,
  onSetVariantStatus,
  onRandomizeSelected,
  onOpenSelected,
  onFilterStatus,
  onToggleTurntable,
  onCompareLineup,
  onBackToGrid,
  onSaveVariantToPresets,
  onSaveApprovedToPresets,
  onExportCuratedJson,
}) => {
  const [comparePicks, setComparePicks] = useState<number[]>([]);
  const isOak = assetType === 'tree' && species === 'oak';

  const toggleComparePick = (idx: number) => {
    setComparePicks((prev) => {
      if (prev.includes(idx)) return prev.filter((i) => i !== idx);
      if (prev.length >= 6) return [...prev.slice(1), idx];
      return [...prev, idx];
    });
  };

  const handleTriggerCompare = () => {
    if (isCompareMode) {
      onBackToGrid();
      return;
    }
    if (comparePicks.length >= 2) {
      onCompareLineup(comparePicks);
      return;
    }
    const curated = variants
      .map((v, i) => ({ v, i }))
      .filter((x) => x.v.status === 'favorite' || x.v.status === 'approved')
      .map((x) => x.i);
    if (curated.length >= 2) {
      onCompareLineup(curated.slice(0, 6));
      return;
    }
    onCompareLineup(variants.slice(0, Math.min(4, variants.length)).map((_, i) => i));
  };

  const filteredVariants = variants
    .map((v, idx) => ({ v, idx }))
    .filter(({ v }) => statusFilter === 'all' || (v.status || 'draft') === statusFilter);

  const curatedCount = variants.filter(
    (v) => v.status === 'approved' || v.status === 'favorite',
  ).length;

  const btnSm =
    'inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#34443a] bg-[#202d25] px-2 py-1.5 text-[11.5px] font-medium text-[#edf4e9] transition-colors hover:border-[#4e6656] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';
  const btnPrimary =
    'inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-[#a8d47b] bg-[#a8d47b] px-2.5 py-2 text-[12.5px] font-bold text-[#142012] transition-opacity hover:opacity-90 disabled:opacity-45 cursor-pointer';

  const perfBadgeColor = (tier?: string) => {
    if (tier === 'Light') return 'text-[#a8d47b]';
    if (tier === 'Balanced') return 'text-[#f4d35e]';
    return 'text-[#f28fad]';
  };

  const statusColor = (st?: VariantStatus) => {
    if (st === 'favorite') return 'text-[#f4d35e]';
    if (st === 'approved') return 'text-[#a8d47b]';
    if (st === 'rejected') return 'text-[#f28fad]';
    return 'text-[#8fa190]';
  };

  return (
    <div className="space-y-3">
      <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
        <div className="mb-2 flex items-center justify-between text-[11.5px]">
          <span className="font-semibold text-[#e8ffd4]">Variation Generator</span>
          <span className="font-mono-nums text-[#a7b7a7]">{settings.count} variants</span>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {PRESET_COUNTS.map((cnt) => (
            <button
              key={cnt}
              type="button"
              onClick={() => onChangeSettings({ ...settings, count: cnt })}
              className={`rounded-[7px] border py-1.5 font-mono-nums text-[11.5px] font-semibold cursor-pointer ${
                settings.count === cnt
                  ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'border-[#34443a] bg-[#202d25] text-[#d9e5d5] hover:border-[#4e6656]'
              }`}
            >
              {cnt}
            </button>
          ))}
          <input
            type="number"
            min={2}
            max={60}
            aria-label="Custom variant count"
            value={settings.count}
            onChange={(e) => {
              const v = Math.min(60, Math.max(2, parseInt(e.target.value, 10) || 5));
              onChangeSettings({ ...settings, count: v });
            }}
            className="w-full rounded-[7px] border border-[#34443a] bg-[#18231d] px-1.5 py-1 text-center font-mono-nums text-[11.5px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]"
          />
        </div>

        <div className="mt-2.5">
          <div className="mb-1 text-[11px] text-[#a7b7a7]">Geometric variation strength</div>
          <div className="grid grid-cols-3 gap-1">
            {(['subtle', 'balanced', 'expressive'] as VariationStrength[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onChangeSettings({ ...settings, strength: st })}
                className={`rounded-[7px] border py-1 text-[11px] font-medium capitalize cursor-pointer ${
                  settings.strength === st
                    ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#202d25] text-[#d9e5d5] hover:border-[#4e6656]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2.5 border-t border-[#25332b] pt-2">
          <div className="mb-1.5 text-[11px] text-[#a7b7a7]">
            {isOak ? 'Structural variation axes (Oak)' : 'Variation locks & axes'}
          </div>
          {isOak && (
            <div className="mb-2 grid grid-cols-2 gap-1 text-[11px] text-[#d9e5d5]">
              {(
                [
                  ['varyTrunk', 'Trunk shape'],
                  ['varyRoots', 'Root spread'],
                  ['varyBranches', 'Branch layout'],
                  ['varyCanopy', 'Canopy form'],
                  ['varyLeaves', 'Leaf clusters'],
                  ['varyDetails', 'Ground details'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-1.5 rounded-[6px] border border-[#24322a] bg-[#151f19] px-2 py-1 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(e) => onChangeSettings({ ...settings, [key]: e.target.checked })}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex items-center gap-3 text-[11px] text-[#a7b7a7]">
            <span>Lock:</span>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={locks.size}
                onChange={(e) => onChangeLocks({ ...locks, size: e.target.checked })}
              />
              Size
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={locks.density}
                onChange={(e) => onChangeLocks({ ...locks, density: e.target.checked })}
              />
              Density
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={locks.color}
                onChange={(e) => onChangeLocks({ ...locks, color: e.target.checked })}
              />
              Color
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={onGenerateVariants}
          className={`${btnPrimary} mt-2.5 w-full`}
        >
          Generate {settings.count} Geometric Variants
        </button>
      </div>

      {variants.length > 0 && (
        <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-[#e8ffd4]">Comparison &amp; Review</span>
            <span className="font-mono-nums text-[#a7b7a7]">
              {curatedCount} curated / {variants.length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={onToggleTurntable} className={btnSm}>
              <RotateCw className={`h-3.5 w-3.5 ${turntableSpin ? 'text-[#a8d47b]' : ''}`} />
              Spin: {turntableSpin ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={handleTriggerCompare}
              className={`inline-flex items-center justify-center gap-1 rounded-[7px] border px-2 py-1.5 text-[11.5px] font-semibold cursor-pointer ${
                isCompareMode
                  ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'border-[#34443a] bg-[#202d25] text-[#edf4e9] hover:border-[#4e6656]'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              {isCompareMode
                ? 'Back to Grid'
                : comparePicks.length >= 2
                  ? `Compare (${comparePicks.length})`
                  : 'Compare Lineup'}
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1">
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onFilterStatus(f.id)}
                className={`rounded-[6px] border py-1 text-[10.5px] font-medium cursor-pointer ${
                  statusFilter === f.id
                    ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'border-[#2a3830] bg-[#16201a] text-[#a7b7a7] hover:text-[#edf4e9]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {selectedIndex >= 0 && variants[selectedIndex] && (
            <div className="grid grid-cols-2 gap-1.5 border-t border-[#25332b] pt-2">
              <button type="button" onClick={onOpenSelected} className={btnSm}>
                <Eye className="h-3.5 w-3.5" />
                Open #{selectedIndex + 1}
              </button>
              <button type="button" onClick={onRandomizeSelected} className={btnSm}>
                <Shuffle className="h-3.5 w-3.5" />
                Mutate #{selectedIndex + 1}
              </button>
            </div>
          )}

          <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredVariants.map(({ v, idx }) => {
              const isSel = idx === selectedIndex;
              const isPicked = comparePicks.includes(idx);
              const m = v.metrics;
              return (
                <div
                  key={`${idx}-${v.seed}`}
                  className={`rounded-[8px] border p-2 transition-colors ${
                    isSel
                      ? 'border-[#a8d47b] bg-[#1d2b22]'
                      : 'border-[#2a3830] bg-[#141d17] hover:border-[#42574b]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <input
                        type="checkbox"
                        title="Include in side-by-side compare"
                        checked={isPicked}
                        onChange={() => toggleComparePick(idx)}
                      />
                      <button
                        type="button"
                        onClick={() => onSelectAndFocusVariant(idx)}
                        className="truncate text-left text-[12px] font-semibold text-[#edf4e9] hover:text-[#a8d47b] cursor-pointer"
                      >
                        #{idx + 1} · <span className="font-mono-nums">{v.seed}</span>
                      </button>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        title="Mark Favorite"
                        onClick={() =>
                          onSetVariantStatus(idx, v.status === 'favorite' ? 'draft' : 'favorite')
                        }
                        className={`rounded p-1 cursor-pointer ${
                          v.status === 'favorite'
                            ? 'bg-[#363119] text-[#f4d35e]'
                            : 'text-[#7f9181] hover:text-[#f4d35e]'
                        }`}
                      >
                        <Star className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Approve Variant"
                        onClick={() =>
                          onSetVariantStatus(idx, v.status === 'approved' ? 'draft' : 'approved')
                        }
                        className={`rounded p-1 cursor-pointer ${
                          v.status === 'approved'
                            ? 'bg-[#253a24] text-[#a8d47b]'
                            : 'text-[#7f9181] hover:text-[#a8d47b]'
                        }`}
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Reject Variant"
                        onClick={() =>
                          onSetVariantStatus(idx, v.status === 'rejected' ? 'draft' : 'rejected')
                        }
                        className={`rounded p-1 cursor-pointer ${
                          v.status === 'rejected'
                            ? 'bg-[#3b212a] text-[#f28fad]'
                            : 'text-[#7f9181] hover:text-[#f28fad]'
                        }`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Save variant preset"
                        onClick={() => onSaveVariantToPresets(v)}
                        className="rounded p-1 text-[#8fa190] hover:text-[#edf4e9] cursor-pointer"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 font-mono-nums text-[10.5px] text-[#a7b7a7]">
                    <span>
                      {m ? `${m.width}×${m.height}m` : `s${v.size.toFixed(2)}`}
                    </span>
                    <span>
                      {m ? `${formatCount(m.triangles)} tris · ${m.instances} inst` : `d${v.density}`}
                    </span>
                    {m && <span className={`font-semibold ${perfBadgeColor(m.perfTier)}`}>{m.perfTier}</span>}
                  </div>

                  <div className="mt-0.5 flex items-center justify-between text-[10.5px]">
                    <span className="truncate text-[#8fa190]">
                      {v.treeStudio
                        ? `${v.treeStudio.canopy.shape} · ${v.treeStudio.trunk.height.toFixed(1)}m trunk · ${v.treeStudio.branches.primaryCount} boughs`
                        : `scale ${v.size.toFixed(2)} · density ${v.density}`}
                    </span>
                    <span className={`uppercase font-semibold ${statusColor(v.status)}`}>
                      {v.status || 'draft'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-[#25332b] pt-2">
            <button
              type="button"
              disabled={curatedCount === 0}
              onClick={onSaveApprovedToPresets}
              className={btnSm}
            >
              Save Curated ({curatedCount})
            </button>
            <button
              type="button"
              disabled={variants.length === 0}
              onClick={onExportCuratedJson}
              className={btnSm}
            >
              Export JSON
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
