import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GitCompare,
  Lock,
  Pin,
  Redo2,
  RotateCcw,
  Shuffle,
  Undo2,
  Unlock,
} from 'lucide-react';
import {
  DEFAULT_OAK_STUDIO_CONFIG,
  type CanopyShape,
  type LeafShape,
  type TreeSectionLocks,
  type TreeStudioConfig,
  type TreeStudioSection,
} from '../types/treeStudio';

export interface CompareSnapshotInfo {
  seed: number;
  summary: string;
}

interface TreeStudioPanelProps {
  config: TreeStudioConfig;
  locks: TreeSectionLocks;
  canUndo: boolean;
  canRedo: boolean;
  pinnedBaseline: CompareSnapshotInfo | null;
  isComparing: boolean;
  onUpdateConfig: (next: TreeStudioConfig, lightingOnly?: boolean) => void;
  onToggleLock: (section: TreeStudioSection) => void;
  onResetSection: (section: TreeStudioSection) => void;
  onRandomizeSection: (section: TreeStudioSection) => void;
  onRandomizeUnlocked: () => void;
  onResetAll: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onPinBaseline: () => void;
  onToggleCompare: () => void;
  onClearBaseline: () => void;
}

const SECTION_META: Array<{ id: TreeStudioSection; title: string; subtitle: string }> = [
  { id: 'trunk', title: '1. Trunk', subtitle: 'Height, flare, bend, twist, knots' },
  { id: 'roots', title: '2. Roots', subtitle: 'Primary & secondary surface roots' },
  { id: 'branches', title: '3. Branches', subtitle: 'Hierarchy, angles, droop, broken limbs' },
  { id: 'canopy', title: '4. Canopy', subtitle: 'Silhouette shape, spread & sky gaps' },
  { id: 'leaves', title: '5. Leaves', subtitle: 'Oak lobes, cluster spread & shading' },
  { id: 'bark', title: '6. Bark & Materials', subtitle: 'Color, fissures, moss & scars' },
  { id: 'details', title: '7. Details', subtitle: 'Fungi, rocks, plants & fallen litter' },
  { id: 'lighting', title: '8. Lighting & Preview', subtitle: 'Sun azimuth, elevation & exposure' },
];

const CANOPY_SHAPES: Array<{ id: CanopyShape; label: string }> = [
  { id: 'rounded', label: 'Rounded dome' },
  { id: 'wide', label: 'Wide spreading' },
  { id: 'tall', label: 'Tall crown' },
  { id: 'irregular', label: 'Irregular natural' },
  { id: 'dense', label: 'Dense full' },
  { id: 'sparse', label: 'Sparse airy' },
  { id: 'drooping', label: 'Drooping boughs' },
];

const LEAF_SHAPES: Array<{ id: LeafShape; label: string }> = [
  { id: 'oak_lobed', label: 'Oak lobed' },
  { id: 'broad', label: 'Broadleaf spray' },
  { id: 'cluster', label: 'Dense cluster' },
];

const BARK_PRESET_COLORS = ['#6b533b', '#56422f', '#786149', '#4c3e32', '#7e6a56'];

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
  suffix?: string;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  decimals = 2,
  suffix = '',
  onChange,
}) => (
  <div className="my-2">
    <label className="mb-1 flex justify-between text-[11.5px] text-[#d9e5d5]">
      <span>{label}</span>
      <span className="font-mono-nums font-semibold text-[#a8d47b]">
        {value.toFixed(decimals)}
        {suffix}
      </span>
    </label>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full"
    />
  </div>
);

export const TreeStudioPanel: React.FC<TreeStudioPanelProps> = ({
  config,
  locks,
  canUndo,
  canRedo,
  pinnedBaseline,
  isComparing,
  onUpdateConfig,
  onToggleLock,
  onResetSection,
  onRandomizeSection,
  onRandomizeUnlocked,
  onResetAll,
  onUndo,
  onRedo,
  onPinBaseline,
  onToggleCompare,
  onClearBaseline,
}) => {
  const [openSections, setOpenSections] = useState<Record<TreeStudioSection, boolean>>({
    trunk: true,
    roots: false,
    branches: false,
    canopy: false,
    leaves: false,
    bark: false,
    details: false,
    lighting: false,
  });

  const toggleOpen = (id: TreeStudioSection) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const patchSection = <K extends TreeStudioSection>(
    section: K,
    patch: Partial<TreeStudioConfig[K]>,
    lightingOnly = false,
  ) => {
    onUpdateConfig(
      {
        ...config,
        [section]: {
          ...config[section],
          ...patch,
        },
      },
      lightingOnly,
    );
  };

  const btnSm =
    'inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#34443a] bg-[#202d25] px-2 py-1.5 text-[11.5px] font-medium text-[#edf4e9] transition-colors hover:border-[#4e6656] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';
  const inputSelect =
    'w-full rounded-[8px] border border-[#34443a] bg-[#101913] px-2.5 py-1.5 text-[12px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]';

  const renderSectionBody = (section: TreeStudioSection) => {
    switch (section) {
      case 'trunk':
        return (
          <div>
            <SliderRow
              label="Trunk height"
              value={config.trunk.height}
              min={2.5}
              max={8.5}
              step={0.1}
              decimals={1}
              suffix="m"
              onChange={(v) => patchSection('trunk', { height: v })}
            />
            <SliderRow
              label="Base radius"
              value={config.trunk.radius}
              min={0.18}
              max={0.75}
              step={0.01}
              onChange={(v) => patchSection('trunk', { radius: v })}
            />
            <SliderRow
              label="Taper"
              value={config.trunk.taper}
              min={0.35}
              max={0.9}
              step={0.02}
              onChange={(v) => patchSection('trunk', { taper: v })}
            />
            <SliderRow
              label="Root flare"
              value={config.trunk.baseFlare}
              min={0}
              max={2}
              step={0.05}
              onChange={(v) => patchSection('trunk', { baseFlare: v })}
            />
            <SliderRow
              label="Trunk bend"
              value={config.trunk.bend}
              min={0}
              max={0.6}
              step={0.02}
              onChange={(v) => patchSection('trunk', { bend: v })}
            />
            <SliderRow
              label="Grain twist"
              value={config.trunk.twist}
              min={0}
              max={2.5}
              step={0.05}
              onChange={(v) => patchSection('trunk', { twist: v })}
            />
            <SliderRow
              label="Irregularity"
              value={config.trunk.irregularity}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('trunk', { irregularity: v })}
            />
            <SliderRow
              label="Trunk knots"
              value={config.trunk.knots}
              min={0}
              max={8}
              step={1}
              decimals={0}
              onChange={(v) => patchSection('trunk', { knots: v })}
            />
            <SliderRow
              label="Bark scar / damage"
              value={config.trunk.damage}
              min={0}
              max={1}
              step={0.05}
              onChange={(v) => patchSection('trunk', { damage: v })}
            />
          </div>
        );

      case 'roots':
        return (
          <div>
            <label className="my-1.5 flex items-center justify-between text-[12px] text-[#d9e5d5] cursor-pointer">
              <span>Enable surface roots</span>
              <input
                type="checkbox"
                checked={config.roots.enabled}
                onChange={(e) => patchSection('roots', { enabled: e.target.checked })}
              />
            </label>
            <SliderRow
              label="Primary roots"
              value={config.roots.primaryCount}
              min={3}
              max={10}
              step={1}
              decimals={0}
              onChange={(v) => patchSection('roots', { primaryCount: v })}
            />
            <SliderRow
              label="Secondary fork roots"
              value={config.roots.secondaryCount}
              min={0}
              max={3}
              step={1}
              decimals={0}
              onChange={(v) => patchSection('roots', { secondaryCount: v })}
            />
            <SliderRow
              label="Root spread"
              value={config.roots.spread}
              min={0.8}
              max={3.2}
              step={0.05}
              onChange={(v) => patchSection('roots', { spread: v })}
            />
            <SliderRow
              label="Root length"
              value={config.roots.length}
              min={0.6}
              max={2.4}
              step={0.05}
              onChange={(v) => patchSection('roots', { length: v })}
            />
            <SliderRow
              label="Root thickness"
              value={config.roots.thickness}
              min={0.08}
              max={0.38}
              step={0.01}
              onChange={(v) => patchSection('roots', { thickness: v })}
            />
            <SliderRow
              label="Surface exposure"
              value={config.roots.surfaceExposure}
              min={0.1}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('roots', { surfaceExposure: v })}
            />
          </div>
        );

      case 'branches':
        return (
          <div>
            <SliderRow
              label="Branching levels"
              value={config.branches.levels}
              min={2}
              max={5}
              step={1}
              decimals={0}
              onChange={(v) => patchSection('branches', { levels: v })}
            />
            <SliderRow
              label="Primary boughs"
              value={config.branches.primaryCount}
              min={3}
              max={10}
              step={1}
              decimals={0}
              onChange={(v) => patchSection('branches', { primaryCount: v })}
            />
            <SliderRow
              label="Sub-branch density"
              value={config.branches.branchDensity}
              min={0.5}
              max={1.6}
              step={0.05}
              onChange={(v) => patchSection('branches', { branchDensity: v })}
            />
            <SliderRow
              label="Length scale"
              value={config.branches.lengthScale}
              min={0.5}
              max={1.5}
              step={0.05}
              onChange={(v) => patchSection('branches', { lengthScale: v })}
            />
            <SliderRow
              label="Thickness ratio"
              value={config.branches.thicknessRatio}
              min={0.4}
              max={0.75}
              step={0.02}
              onChange={(v) => patchSection('branches', { thicknessRatio: v })}
            />
            <SliderRow
              label="Spread angle"
              value={config.branches.spreadAngle}
              min={0.3}
              max={1.3}
              step={0.02}
              suffix=" rad"
              onChange={(v) => patchSection('branches', { spreadAngle: v })}
            />
            <SliderRow
              label="Gravity droop"
              value={config.branches.droop}
              min={-0.2}
              max={0.5}
              step={0.02}
              onChange={(v) => patchSection('branches', { droop: v })}
            />
            <SliderRow
              label="Limb irregularity"
              value={config.branches.irregularity}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('branches', { irregularity: v })}
            />
            <SliderRow
              label="Crown start height"
              value={config.branches.crownStart}
              min={0.25}
              max={0.72}
              step={0.02}
              onChange={(v) => patchSection('branches', { crownStart: v })}
            />
            <SliderRow
              label="Broken limb chance"
              value={config.branches.brokenChance}
              min={0}
              max={0.35}
              step={0.01}
              onChange={(v) => patchSection('branches', { brokenChance: v })}
            />
          </div>
        );

      case 'canopy':
        return (
          <div>
            <div className="my-2">
              <label className="mb-1 block text-[11.5px] text-[#d9e5d5]">Canopy shape profile</label>
              <select
                value={config.canopy.shape}
                onChange={(e) => patchSection('canopy', { shape: e.target.value as CanopyShape })}
                className={inputSelect}
              >
                {CANOPY_SHAPES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <SliderRow
              label="Canopy width"
              value={config.canopy.width}
              min={0.6}
              max={1.6}
              step={0.05}
              onChange={(v) => patchSection('canopy', { width: v })}
            />
            <SliderRow
              label="Canopy height"
              value={config.canopy.height}
              min={0.6}
              max={1.6}
              step={0.05}
              onChange={(v) => patchSection('canopy', { height: v })}
            />
            <SliderRow
              label="Crown density"
              value={config.canopy.density}
              min={0.4}
              max={1.6}
              step={0.05}
              onChange={(v) => patchSection('canopy', { density: v })}
            />
            <SliderRow
              label="Shape irregularity"
              value={config.canopy.irregularity}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('canopy', { irregularity: v })}
            />
            <SliderRow
              label="Canopy sky gaps"
              value={config.canopy.gaps}
              min={0}
              max={0.6}
              step={0.02}
              onChange={(v) => patchSection('canopy', { gaps: v })}
            />
          </div>
        );

      case 'leaves':
        return (
          <div>
            <div className="my-2">
              <label className="mb-1 block text-[11.5px] text-[#d9e5d5]">Leaf blade style</label>
              <select
                value={config.leaves.shape}
                onChange={(e) => patchSection('leaves', { shape: e.target.value as LeafShape })}
                className={inputSelect}
              >
                {LEAF_SHAPES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <SliderRow
              label="Leaf scale"
              value={config.leaves.size}
              min={0.6}
              max={1.6}
              step={0.05}
              onChange={(v) => patchSection('leaves', { size: v })}
            />
            <SliderRow
              label="Leaf cluster density"
              value={config.leaves.density}
              min={0.4}
              max={1.8}
              step={0.05}
              onChange={(v) => patchSection('leaves', { density: v })}
            />
            <SliderRow
              label="Cluster spread"
              value={config.leaves.clusterSpread}
              min={0.2}
              max={1.4}
              step={0.04}
              onChange={(v) => patchSection('leaves', { clusterSpread: v })}
            />
            <SliderRow
              label="Hue & tone variation"
              value={config.leaves.colorVariation}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('leaves', { colorVariation: v })}
            />
            <SliderRow
              label="Inner crown shadow"
              value={config.leaves.innerShadow}
              min={0}
              max={0.85}
              step={0.02}
              onChange={(v) => patchSection('leaves', { innerShadow: v })}
            />
          </div>
        );

      case 'bark':
        return (
          <div>
            <div className="my-2">
              <label className="mb-1 flex items-center justify-between text-[11.5px] text-[#d9e5d5]">
                <span>Bark base tint</span>
                <span className="font-mono-nums text-[#a8d47b]">{config.bark.color}</span>
              </label>
              <div className="flex items-center gap-2">
                {BARK_PRESET_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Bark color ${hex}`}
                    onClick={() => patchSection('bark', { color: hex })}
                    style={{ backgroundColor: hex }}
                    className={`h-6 w-6 rounded-full border-2 border-[#657565] cursor-pointer ${
                      config.bark.color.toLowerCase() === hex ? 'outline-2 outline-offset-1 outline-[#a8d47b]' : ''
                    }`}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom bark color"
                  value={config.bark.color}
                  onChange={(e) => patchSection('bark', { color: e.target.value })}
                  className="ml-auto h-7 w-9 cursor-pointer rounded border border-[#34443a] bg-[#101913] p-0.5"
                />
              </div>
            </div>
            <SliderRow
              label="Roughness"
              value={config.bark.roughness}
              min={0.55}
              max={1}
              step={0.01}
              onChange={(v) => patchSection('bark', { roughness: v })}
            />
            <SliderRow
              label="Fissure depth"
              value={config.bark.fissureDepth}
              min={0.3}
              max={2.2}
              step={0.05}
              onChange={(v) => patchSection('bark', { fissureDepth: v })}
            />
            <SliderRow
              label="Surface irregularity"
              value={config.bark.irregularity}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('bark', { irregularity: v })}
            />
            <SliderRow
              label="Wood damage tint"
              value={config.bark.woodDamage}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('bark', { woodDamage: v })}
            />
            <SliderRow
              label="Moss growth"
              value={config.bark.moss}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('bark', { moss: v })}
            />
            <SliderRow
              label="Root collar gradient"
              value={config.bark.baseGradient}
              min={0}
              max={1}
              step={0.02}
              onChange={(v) => patchSection('bark', { baseGradient: v })}
            />
          </div>
        );

      case 'details': {
        const toggles: Array<{ key: keyof TreeStudioConfig['details']; label: string }> = [
          { key: 'mushrooms', label: 'Base & root mushrooms' },
          { key: 'groundPlants', label: 'Understory ground plants' },
          { key: 'extraRoots', label: 'Fine surface root tendrils' },
          { key: 'fallenBranches', label: 'Fallen twigs & branches' },
          { key: 'fallenLeaves', label: 'Scattered fallen leaves' },
          { key: 'smallRocks', label: 'Root-pocket small rocks' },
        ];
        return (
          <div className="space-y-1.5 py-1">
            {toggles.map((t) => (
              <label
                key={t.key}
                className="flex items-center justify-between rounded-[7px] border border-[#2a3830] bg-[#141d17] px-2.5 py-1.5 text-[12px] text-[#d9e5d5] cursor-pointer hover:border-[#41574a]"
              >
                <span>{t.label}</span>
                <input
                  type="checkbox"
                  checked={config.details[t.key]}
                  onChange={(e) => patchSection('details', { [t.key]: e.target.checked })}
                />
              </label>
            ))}
          </div>
        );
      }

      case 'lighting':
        return (
          <div>
            <SliderRow
              label="Sun azimuth"
              value={config.lighting.sunAzimuth}
              min={0}
              max={360}
              step={2}
              decimals={0}
              suffix="°"
              onChange={(v) => patchSection('lighting', { sunAzimuth: v }, true)}
            />
            <SliderRow
              label="Sun elevation"
              value={config.lighting.sunElevation}
              min={12}
              max={80}
              step={1}
              decimals={0}
              suffix="°"
              onChange={(v) => patchSection('lighting', { sunElevation: v }, true)}
            />
            <SliderRow
              label="Sun intensity"
              value={config.lighting.sunIntensity}
              min={1}
              max={4.5}
              step={0.05}
              onChange={(v) => patchSection('lighting', { sunIntensity: v }, true)}
            />
            <SliderRow
              label="Sky / ambient fill"
              value={config.lighting.ambientIntensity}
              min={0.5}
              max={2.2}
              step={0.05}
              onChange={(v) => patchSection('lighting', { ambientIntensity: v }, true)}
            />
            <SliderRow
              label="Tone exposure"
              value={config.lighting.exposure}
              min={0.75}
              max={1.5}
              step={0.02}
              onChange={(v) => patchSection('lighting', { exposure: v }, true)}
            />
          </div>
        );
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5">
        <div className="mb-2 flex items-center justify-between text-[11.5px]">
          <span className="font-semibold text-[#e8ffd4]">Oak Tree Studio</span>
          <span className="font-mono-nums text-[#a7b7a7]">8 modules</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" onClick={onUndo} disabled={!canUndo} className={btnSm}>
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button type="button" onClick={onRedo} disabled={!canRedo} className={btnSm}>
            <Redo2 className="h-3.5 w-3.5" />
            Redo
          </button>
          <button type="button" onClick={onRandomizeUnlocked} className={btnSm}>
            <Shuffle className="h-3.5 w-3.5" />
            Randomize unlocked
          </button>
          <button type="button" onClick={onResetAll} className={btnSm}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Oak
          </button>
        </div>

        <div className="mt-2 border-t border-[#25332b] pt-2">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#a7b7a7]">
            <span>Compare Versions (A / B)</span>
            {pinnedBaseline && (
              <span className="font-mono-nums text-[#a8d47b]">A: #{pinnedBaseline.seed}</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={onPinBaseline} className={btnSm}>
              <Pin className="h-3.5 w-3.5" />
              {pinnedBaseline ? 'Update Baseline A' : 'Pin Baseline A'}
            </button>
            <button
              type="button"
              onClick={onToggleCompare}
              disabled={!pinnedBaseline}
              className={`inline-flex items-center justify-center gap-1 rounded-[7px] border px-2 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isComparing
                  ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'border-[#34443a] bg-[#202d25] text-[#edf4e9] hover:border-[#4e6656]'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              {isComparing ? 'Exit Compare' : 'Compare A vs B'}
            </button>
          </div>
          {pinnedBaseline && (
            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#a7b7a7]">
              <span className="truncate">{pinnedBaseline.summary}</span>
              <button
                type="button"
                onClick={onClearBaseline}
                className="shrink-0 text-[#a7b7a7] underline hover:text-[#f28fad] cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        {SECTION_META.map((sec) => {
          const isOpen = openSections[sec.id];
          const isLocked = locks[sec.id];
          return (
            <div
              key={sec.id}
              className="overflow-hidden rounded-[9px] border border-[#34443a] bg-[#101913]"
            >
              <div className="flex items-center justify-between gap-1 bg-[#16211b] px-2.5 py-2">
                <button
                  type="button"
                  onClick={() => toggleOpen(sec.id)}
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                >
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#a8d47b]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#a7b7a7]" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-semibold text-[#edf4e9]">
                      {sec.title}
                    </div>
                    <div className="truncate text-[10.5px] text-[#8fa190]">{sec.subtitle}</div>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    title={isLocked ? 'Unlock section' : 'Lock section'}
                    aria-label={isLocked ? `Unlock ${sec.title}` : `Lock ${sec.title}`}
                    onClick={() => onToggleLock(sec.id)}
                    className={`rounded-[6px] border p-1 cursor-pointer ${
                      isLocked
                        ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#a8d47b]'
                        : 'border-[#34443a] bg-[#202d25] text-[#a7b7a7] hover:text-[#edf4e9]'
                    }`}
                  >
                    {isLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    title="Randomize section"
                    aria-label={`Randomize ${sec.title}`}
                    disabled={isLocked}
                    onClick={() => onRandomizeSection(sec.id)}
                    className="rounded-[6px] border border-[#34443a] bg-[#202d25] p-1 text-[#d9e5d5] hover:border-[#4e6656] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Shuffle className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="Reset section"
                    aria-label={`Reset ${sec.title}`}
                    onClick={() => onResetSection(sec.id)}
                    className="rounded-[6px] border border-[#34443a] bg-[#202d25] p-1 text-[#a7b7a7] hover:text-[#edf4e9] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-[#26342c] px-2.5 py-2">
                  {renderSectionBody(sec.id)}
                  {sec.id !== 'lighting' &&
                    JSON.stringify(config[sec.id]) !== JSON.stringify(DEFAULT_OAK_STUDIO_CONFIG[sec.id]) && (
                      <div className="mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => onResetSection(sec.id)}
                          className="text-[10.5px] text-[#8fa190] hover:text-[#a8d47b] cursor-pointer"
                        >
                          Restore default {sec.id}
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
