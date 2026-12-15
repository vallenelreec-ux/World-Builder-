import { useMemo, type ReactNode } from 'react';
import type {
  IslandBarrier,
  IslandRoad,
  SavedIslandEntry,
} from '../../types/lab';
import type {
  BiomeDefinition,
  LakeDefinition,
  RiverDefinition,
  WorldProject,
} from '../../types/world';
import type { BuildMetrics } from '../../types/lab';
import { ContextDock } from './ContextDock';
import type { EditorRightDockTab } from './editorLayout';
import {
  getSceneSelectionTypeLabel,
  resolveSceneSelection,
  type SceneSelection,
  type SceneRow,
} from './selectionModel';

export interface InspectorDockProps {
  project: WorldProject;
  island: SavedIslandEntry;
  selection: SceneSelection | null;
  selectedWorldPlacementIds: readonly string[];
  selectedIslandPlacementId: string | null;
  activeToolLabel: string;
  workspaceLabel: string;
  rightDockTab: EditorRightDockTab;
  onChangeRightDockTab: (tab: EditorRightDockTab) => void;
  onOpenScene: () => void;
  onOpenTools: () => void;
  metrics: BuildMetrics;
  saveLabel: string;
  isDirty: boolean;
  onAlignSelectedWorldPlacements: () => void;
  onDuplicateSelectedWorldPlacements: () => void;
  onDeleteSelectedWorldPlacements: () => void;
  onDuplicateSelectedIslandPlacement: () => void;
  onDeleteSelectedIslandPlacement: () => void;
  onDeleteWorldBiome: (id: string) => void;
  onUpdateWorldBiome: (id: string, patch: Partial<BiomeDefinition>) => void;
  onDeleteWorldRiver: (id: string) => void;
  onDeleteWorldLake: (id: string) => void;
  onDeleteWorldRoad: (id: string) => void;
  onDeleteWorldBarrier: (id: string) => void;
  onUpdateWorldRiver: (id: string, patch: Partial<RiverDefinition>) => void;
  onUpdateWorldLake: (id: string, patch: Partial<LakeDefinition>) => void;
  onUpdateWorldRoad: (id: string, patch: Partial<IslandRoad>) => void;
  onUpdateWorldBarrier: (id: string, patch: Partial<IslandBarrier>) => void;
  onToggleWorldLayerVisible: (id: string, visible: boolean) => void;
  onToggleWorldLayerLocked: (id: string, locked: boolean) => void;
  onDeleteIslandRoad: (id: string) => void;
  onDeleteIslandBarrier: (id: string) => void;
  onFocusWorld: () => void;
  onFocusIsland: () => void;
  onOpenWorldWorkspace: () => void;
  onOpenIslandWorkspace: () => void;
}

const actionButton =
  'rounded-[6px] border border-[#34443a] bg-[#202d25] px-2 py-1 text-[10.5px] font-semibold text-[#dbe7d7] transition-colors hover:border-[#4e6656] focus-visible:outline-2 focus-visible:outline-[#a8d47b] disabled:cursor-not-allowed disabled:opacity-40';
const dangerButton =
  'rounded-[6px] border border-[#5a3730] bg-[#2a1d19] px-2 py-1 text-[10.5px] font-semibold text-[#e6a89a] transition-colors hover:border-[#a8564a] focus-visible:outline-2 focus-visible:outline-[#e6a89a] disabled:cursor-not-allowed disabled:opacity-40';
const numberInput =
  'w-full rounded-[6px] border border-[#34443a] bg-[#101913] px-2 py-1 text-[11.5px] text-[#edf4e9] focus-visible:outline-2 focus-visible:outline-[#a8d47b]';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-[#26352b] px-3 py-2.5 last:border-b-0">
    <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9285]">{title}</h3>
    {children}
  </section>
);

const PropertyRows = ({ rows }: { rows: SceneRow[] }) => (
  <dl className="space-y-0.5">
    {rows.map((entry) => (
      <div key={`${entry.label}:${entry.value}`} className="flex items-baseline justify-between gap-3 text-[11.5px]">
        <dt className="shrink-0 text-[#9bada0]">{entry.label}</dt>
        <dd className="truncate text-right font-mono-nums text-[#dbe7d7]">{entry.value}</dd>
      </div>
    ))}
  </dl>
);

const NumberField = ({
  label,
  value,
  min,
  max,
  step = 0.1,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) => (
  <label className="flex items-center justify-between gap-2 py-0.5 text-[11.5px]">
    <span className="text-[#9bada0]">{label}</span>
    <input
      type="number"
      value={Number.isFinite(value) ? value : 0}
      min={min}
      max={max}
      step={step}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (Number.isFinite(next)) onChange(next);
      }}
      className={`${numberInput} max-w-[96px] text-right font-mono-nums`}
    />
  </label>
);

export const InspectorDock = ({
  project,
  island,
  selection,
  selectedWorldPlacementIds,
  selectedIslandPlacementId,
  activeToolLabel,
  workspaceLabel,
  rightDockTab,
  onChangeRightDockTab,
  onOpenScene,
  onOpenTools,
  metrics,
  saveLabel,
  isDirty,
  onAlignSelectedWorldPlacements,
  onDuplicateSelectedWorldPlacements,
  onDeleteSelectedWorldPlacements,
  onDuplicateSelectedIslandPlacement,
  onDeleteSelectedIslandPlacement,
  onDeleteWorldBiome,
  onUpdateWorldBiome,
  onDeleteWorldRiver,
  onDeleteWorldLake,
  onDeleteWorldRoad,
  onDeleteWorldBarrier,
  onUpdateWorldRiver,
  onUpdateWorldLake,
  onUpdateWorldRoad,
  onUpdateWorldBarrier,
  onToggleWorldLayerVisible,
  onToggleWorldLayerLocked,
  onDeleteIslandRoad,
  onDeleteIslandBarrier,
  onFocusWorld,
  onFocusIsland,
  onOpenWorldWorkspace,
  onOpenIslandWorkspace,
}: InspectorDockProps) => {
  const resolved = useMemo(
    () => resolveSceneSelection(selection, project, island),
    [island, project, selection],
  );

  const multiWorldSelection = selectedWorldPlacementIds.length > 1;
  const noSelection = !resolved && selectedWorldPlacementIds.length === 0;

  const renderActions = () => {
    if (multiWorldSelection) {
      return (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={onAlignSelectedWorldPlacements} className={actionButton}>
            Align to ground
          </button>
          <button type="button" onClick={onDuplicateSelectedWorldPlacements} className={actionButton}>
            Duplicate
          </button>
          <button type="button" onClick={onDeleteSelectedWorldPlacements} className={dangerButton}>
            Delete {selectedWorldPlacementIds.length}
          </button>
        </div>
      );
    }
    if (!resolved) return null;

    switch (resolved.kind) {
      case 'world-placement':
        return (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={onAlignSelectedWorldPlacements} className={actionButton}>
              Align to ground
            </button>
            <button type="button" onClick={onDuplicateSelectedWorldPlacements} className={actionButton}>
              Duplicate
            </button>
            <button type="button" onClick={onDeleteSelectedWorldPlacements} className={dangerButton}>
              Delete
            </button>
          </div>
        );

      case 'island-placement':
        return (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onDuplicateSelectedIslandPlacement}
              disabled={!selectedIslandPlacementId}
              className={actionButton}
            >
              Duplicate
            </button>
            <button
              type="button"
              onClick={onDeleteSelectedIslandPlacement}
              disabled={!selectedIslandPlacementId}
              className={dangerButton}
            >
              Delete
            </button>
          </div>
        );

      case 'biome': {
        const biome = project.biomes.find((entry) => entry.id === resolved.id);
        if (!biome) return null;
        return (
          <div className="space-y-1.5">
            <NumberField
              label="Blend width"
              value={biome.blendWidth}
              min={0}
              step={0.5}
              onChange={(value) => onUpdateWorldBiome(biome.id, { blendWidth: value })}
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateWorldBiome(biome.id, { enabled: !biome.enabled })}
                className={actionButton}
              >
                {biome.enabled ? 'Disable' : 'Enable'}
              </button>
              <button
                type="button"
                onClick={() => onUpdateWorldBiome(biome.id, { locked: !biome.locked })}
                className={actionButton}
              >
                {biome.locked ? 'Unlock' : 'Lock'}
              </button>
              <button type="button" onClick={() => onDeleteWorldBiome(biome.id)} className={dangerButton}>
                Delete
              </button>
            </div>
          </div>
        );
      }

      case 'river': {
        const river = project.water.rivers.find((entry) => entry.id === resolved.id);
        if (!river) return null;
        return (
          <div className="space-y-1.5">
            <NumberField
              label="Width"
              value={river.width}
              min={0.2}
              step={0.1}
              onChange={(value) => onUpdateWorldRiver(river.id, { width: value })}
            />
            <NumberField
              label="Depth"
              value={river.depth}
              min={0.05}
              step={0.05}
              onChange={(value) => onUpdateWorldRiver(river.id, { depth: value })}
            />
            <button type="button" onClick={() => onDeleteWorldRiver(river.id)} className={dangerButton}>
              Delete river
            </button>
          </div>
        );
      }

      case 'lake': {
        const lake = project.water.lakes.find((entry) => entry.id === resolved.id);
        if (!lake) return null;
        return (
          <div className="space-y-1.5">
            <NumberField
              label="Water level"
              value={lake.waterLevel}
              step={0.1}
              onChange={(value) => onUpdateWorldLake(lake.id, { waterLevel: value })}
            />
            <NumberField
              label="Depth"
              value={lake.depth}
              min={0.05}
              step={0.05}
              onChange={(value) => onUpdateWorldLake(lake.id, { depth: value })}
            />
            <button type="button" onClick={() => onDeleteWorldLake(lake.id)} className={dangerButton}>
              Delete lake
            </button>
          </div>
        );
      }

      case 'world-road': {
        const road = project.roads.find((entry) => entry.id === resolved.id);
        if (!road) return null;
        return (
          <div className="space-y-1.5">
            <NumberField
              label="Width"
              value={road.width}
              min={0.2}
              step={0.1}
              onChange={(value) => onUpdateWorldRoad(road.id, { width: value })}
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateWorldRoad(road.id, { curbs: !road.curbs })}
                className={actionButton}
              >
                {road.curbs ? 'Remove curbs' : 'Add curbs'}
              </button>
              <button type="button" onClick={() => onDeleteWorldRoad(road.id)} className={dangerButton}>
                Delete road
              </button>
            </div>
          </div>
        );
      }

      case 'world-barrier': {
        const barrier = project.barriers.find((entry) => entry.id === resolved.id);
        if (!barrier) return null;
        return (
          <div className="space-y-1.5">
            <NumberField
              label="Height"
              value={barrier.height}
              min={0.2}
              step={0.05}
              onChange={(value) => onUpdateWorldBarrier(barrier.id, { height: value })}
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onUpdateWorldBarrier(barrier.id, { closed: !barrier.closed })}
                className={actionButton}
              >
                {barrier.closed ? 'Open barrier' : 'Close barrier'}
              </button>
              <button type="button" onClick={() => onDeleteWorldBarrier(barrier.id)} className={dangerButton}>
                Delete barrier
              </button>
            </div>
          </div>
        );
      }

      case 'world-layer': {
        const layer = project.layers.find((entry) => entry.id === resolved.id);
        if (!layer) return null;
        return (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onToggleWorldLayerVisible(layer.id, !layer.visible)}
              className={actionButton}
            >
              {layer.visible ? 'Hide layer' : 'Show layer'}
            </button>
            <button
              type="button"
              onClick={() => onToggleWorldLayerLocked(layer.id, !layer.locked)}
              className={actionButton}
            >
              {layer.locked ? 'Unlock layer' : 'Lock layer'}
            </button>
          </div>
        );
      }

      case 'world-island':
        return (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={onFocusWorld} className={actionButton}>
              Frame world
            </button>
            <button type="button" onClick={onOpenWorldWorkspace} className={actionButton}>
              World workspace
            </button>
          </div>
        );

      case 'island':
        return (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={onFocusIsland} className={actionButton}>
              Frame island
            </button>
            <button type="button" onClick={onOpenIslandWorkspace} className={actionButton}>
              Island workspace
            </button>
          </div>
        );

      case 'island-road':
        return (
          <button type="button" onClick={() => onDeleteIslandRoad(resolved.id)} className={dangerButton}>
            Delete road
          </button>
        );

      case 'island-barrier':
        return (
          <button type="button" onClick={() => onDeleteIslandBarrier(resolved.id)} className={dangerButton}>
            Delete barrier
          </button>
        );
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[#34443a] px-2">
        <div className="flex min-w-0 flex-1 items-center gap-0.5" role="tablist" aria-label="Right dock panels">
          {([
            { id: 'inspector', label: 'Inspector' },
            { id: 'context', label: 'Context' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={rightDockTab === tab.id}
              onClick={() => onChangeRightDockTab(tab.id)}
              className={`rounded-[5px] px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                rightDockTab === tab.id
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#9bada0] hover:bg-[#1d2a22] hover:text-[#edf4e9]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {rightDockTab === 'context' ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ContextDock
            project={project}
            workspaceLabel={workspaceLabel}
            metrics={metrics}
            saveLabel={saveLabel}
            isDirty={isDirty}
            selectedWorldCount={selectedWorldPlacementIds.length}
            selectedIslandPlacementLabel={
              island.placements.find((entry) => entry.id === selectedIslandPlacementId)?.presetName ?? null
            }
            hideHeader
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {noSelection ? (
            <div className="px-3 py-4">
              <div className="rounded-[8px] border border-dashed border-[#34443a] bg-[#141d18] px-3 py-4">
                <h3 className="text-[12px] font-semibold text-[#dbe7d7]">No selection</h3>
                <p className="mt-1 text-[11px] leading-relaxed text-[#7f9285]">
                  Select an object in the viewport or the Scene hierarchy to inspect its real properties.
                </p>
              </div>
              <Section title="Active tool">
                <PropertyRows
                  rows={[
                    { label: 'Tool', value: activeToolLabel },
                    { label: 'Workspace', value: workspaceLabel },
                    { label: 'Project', value: project.metadata.name },
                  ]}
                />
              </Section>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button type="button" onClick={onOpenScene} className={actionButton}>
                  Open Scene hierarchy
                </button>
                <button type="button" onClick={onOpenTools} className={actionButton}>
                  Open Tools
                </button>
              </div>
            </div>
          ) : multiWorldSelection ? (
            <div className="px-3 py-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-[4px] bg-[#1a2a1f] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a8d47b]">
                  World objects
                </span>
                <span className="font-mono-nums text-[10.5px] text-[#7f9285]">
                  {selectedWorldPlacementIds.length} selected
                </span>
              </div>
              <h3 className="mt-2 text-[13px] font-semibold text-[#edf4e9]">Multiple objects</h3>
              <p className="mt-1 text-[11px] text-[#7f9285]">
                Actions apply to the current viewport multi-selection.
              </p>
              <div className="mt-3">{renderActions()}</div>
            </div>
          ) : resolved ? (
            <div className="px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-[4px] bg-[#1a2a1f] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#a8d47b]">
                  {getSceneSelectionTypeLabel(resolved.kind)}
                </span>
                <span className="shrink-0 font-mono-nums text-[9.5px] text-[#6f8275]">ID {resolved.id}</span>
              </div>
              <h3 className="mt-2 truncate text-[13px] font-semibold text-[#edf4e9]" title={resolved.title}>
                {resolved.title}
              </h3>

              <div className="mt-3">
                <PropertyRows rows={resolved.rows} />
              </div>

              {renderActions() && <div className="mt-3 border-t border-[#26352b] pt-3">{renderActions()}</div>}
            </div>
          ) : (
            <div className="px-3 py-4 text-[11px] text-[#7f9285]">
              The selected item is no longer part of the project — it may have been undone or deleted.
              <button type="button" onClick={onOpenScene} className={`${actionButton} mt-2 block`}>
                Open Scene hierarchy
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
