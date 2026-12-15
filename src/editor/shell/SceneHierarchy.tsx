import { useMemo, useState } from 'react';
import type { SavedIslandEntry } from '../../types/lab';
import type { WorldProject } from '../../types/world';
import type { SidebarTabId } from '../../components/Sidebar';
import type { SceneSelection, SceneSelectionKind } from './selectionModel';

export interface SceneHierarchyProps {
  project: WorldProject;
  island: SavedIslandEntry;
  activeTab: SidebarTabId;
  activeToolLabel: string;
  selection: SceneSelection | null;
  selectedWorldPlacementIds: readonly string[];
  selectedIslandPlacementId: string | null;
  selectedBiomeId: string | null;
  onSelect: (selection: SceneSelection) => void;
}

type SceneFilter = 'all' | 'objects' | 'terrain' | 'water' | 'infra' | 'layers';

interface SceneRowDefinition {
  selection: SceneSelection;
  label: string;
  meta: string;
  searchText: string;
}

interface SceneGroupDefinition {
  key: string;
  label: string;
  filter: Exclude<SceneFilter, 'all'>;
  rows: SceneRowDefinition[];
}

interface SceneSectionDefinition {
  key: 'world' | 'island';
  title: string;
  subtitle: string;
  active: boolean;
  groups: SceneGroupDefinition[];
}

const FILTERS: Array<{ id: SceneFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'objects', label: 'Objects' },
  { id: 'terrain', label: 'Terrain' },
  { id: 'water', label: 'Water' },
  { id: 'infra', label: 'Infra' },
  { id: 'layers', label: 'Layers' },
];

const KIND_CODE: Record<SceneSelectionKind, string> = {
  'world-island': 'WI',
  biome: 'BI',
  river: 'RV',
  lake: 'LK',
  'world-road': 'RD',
  'world-barrier': 'BR',
  'world-layer': 'LY',
  'world-placement': 'OB',
  island: 'IS',
  'island-placement': 'IO',
  'island-road': 'IR',
  'island-barrier': 'IB',
};

const PAGE_SIZE = 40;
const MAX_SEARCH_ROWS = 200;

const row = (
  kind: SceneSelectionKind,
  id: string,
  label: string,
  meta: string,
  extra = '',
): SceneRowDefinition => ({
  selection: { kind, id },
  label,
  meta,
  searchText: `${label} ${meta} ${id} ${extra}`.toLowerCase(),
});

export const SceneHierarchy = ({
  project,
  island,
  activeTab,
  activeToolLabel,
  selection,
  selectedWorldPlacementIds,
  selectedIslandPlacementId,
  selectedBiomeId,
  onSelect,
}: SceneHierarchyProps) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SceneFilter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});

  const sections = useMemo<SceneSectionDefinition[]>(() => {
    const worldGroups: SceneGroupDefinition[] = [
      {
        key: 'world-islands',
        label: 'Islands',
        filter: 'terrain',
        rows: project.islands.map((entry) =>
          row('world-island', entry.id, entry.name, entry.boundary.type, `${entry.seed} ${entry.coast.coastStyle}`),
        ),
      },
      {
        key: 'biomes',
        label: 'Biomes',
        filter: 'terrain',
        rows: project.biomes.map((entry) =>
          row('biome', entry.id, entry.name, entry.preset, `${entry.enabled ? 'enabled' : 'disabled'} ${entry.seed}`),
        ),
      },
      {
        key: 'rivers',
        label: 'Rivers',
        filter: 'water',
        rows: project.water.rivers.map((entry) =>
          row('river', entry.id, entry.name, `${entry.points.length} pts`, `${entry.width} ${entry.depth}`),
        ),
      },
      {
        key: 'lakes',
        label: 'Lakes',
        filter: 'water',
        rows: project.water.lakes.map((entry) =>
          row('lake', entry.id, entry.name, entry.kind, `${entry.waterLevel} ${entry.seed}`),
        ),
      },
      {
        key: 'world-roads',
        label: 'Roads',
        filter: 'infra',
        rows: project.roads.map((entry) =>
          row('world-road', entry.id, entry.name, entry.style, `${entry.width} ${entry.points.length}`),
        ),
      },
      {
        key: 'world-barriers',
        label: 'Barriers',
        filter: 'infra',
        rows: project.barriers.map((entry) =>
          row('world-barrier', entry.id, entry.name, entry.style, `${entry.height} ${entry.points.length}`),
        ),
      },
      {
        key: 'world-objects',
        label: 'Objects',
        filter: 'objects',
        rows: project.placements.map((entry) =>
          row(
            'world-placement',
            entry.id,
            entry.presetName || entry.presetId,
            entry.kind,
            `${entry.layerId} ${entry.assetId}`,
          ),
        ),
      },
      {
        key: 'layers',
        label: 'Layers',
        filter: 'layers',
        rows: project.layers.map((entry) =>
          row('world-layer', entry.id, entry.name, `#${entry.index}`, `${entry.visible ? 'visible' : 'hidden'} ${entry.locked ? 'locked' : 'unlocked'}`),
        ),
      },
    ];

    const islandGroups: SceneGroupDefinition[] = [
      {
        key: 'island-objects',
        label: 'Objects',
        filter: 'objects',
        rows: island.placements.map((entry) =>
          row('island-placement', entry.id, entry.presetName || entry.presetId, entry.preset.type, entry.presetId),
        ),
      },
      {
        key: 'island-roads',
        label: 'Roads',
        filter: 'infra',
        rows: (island.roads ?? []).map((entry) =>
          row('island-road', entry.id, entry.name, entry.style, `${entry.width} ${entry.points.length}`),
        ),
      },
      {
        key: 'island-barriers',
        label: 'Barriers',
        filter: 'infra',
        rows: (island.barriers ?? []).map((entry) =>
          row('island-barrier', entry.id, entry.name, entry.style, `${entry.height} ${entry.points.length}`),
        ),
      },
    ];

    return [
      {
        key: 'world',
        title: project.metadata.name,
        subtitle: 'World project',
        active: activeTab === 'world',
        groups: worldGroups,
      },
      {
        key: 'island',
        title: island.name,
        subtitle: 'V7 island project',
        active: activeTab === 'island',
        groups: islandGroups,
      },
    ];
  }, [activeTab, island, project]);

  const totalCount = useMemo(
    () => sections.reduce((sum, section) => sum + section.groups.reduce((groupSum, group) => groupSum + group.rows.length, 0), 0),
    [sections],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const visibleSections = useMemo(() => {
    let remaining = isSearching ? MAX_SEARCH_ROWS : Number.POSITIVE_INFINITY;
    return sections
      .map((section) => {
        const groups = section.groups
          .filter((group) => filter === 'all' || group.filter === filter)
          .map((group) => {
            const matches = normalizedQuery
              ? group.rows.filter((entry) => entry.searchText.includes(normalizedQuery))
              : group.rows;
            const limit = isSearching ? matches.length : limits[group.key] ?? PAGE_SIZE;
            return { ...group, total: matches.length, rows: matches.slice(0, limit), truncated: matches.length > limit };
          })
          .filter((group) => !isSearching || group.total > 0);

        if (isSearching) {
          const limited = groups.map((group) => {
            const take = Math.min(group.rows.length, Math.max(0, remaining));
            remaining -= take;
            return { ...group, rows: group.rows.slice(0, take) };
          });
          return { ...section, groups: limited.filter((group) => group.rows.length > 0) };
        }
        return { ...section, groups };
      })
      .filter((section) => !isSearching || section.groups.length > 0);
  }, [filter, isSearching, limits, normalizedQuery, sections]);

  const isRowSelected = (entry: SceneRowDefinition): boolean => {
    const { kind, id } = entry.selection;
    if (kind === 'world-placement') return selectedWorldPlacementIds.includes(id);
    if (kind === 'island-placement') return selectedIslandPlacementId === id;
    if (kind === 'biome') return selectedBiomeId === id;
    return selection?.kind === kind && selection.id === id;
  };

  const toggleGroup = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const showMore = (group: SceneGroupDefinition, total: number) => {
    setLimits((prev) => {
      const current = prev[group.key] ?? PAGE_SIZE;
      return { ...prev, [group.key]: Math.min(total, current + PAGE_SIZE) };
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#18231d]">
      <div className="shrink-0 border-b border-[#2b3a30] px-3 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#cddcc9]">Scene</h2>
          <span className="font-mono-nums text-[10.5px] text-[#7f9285]">{totalCount} items</span>
        </div>
        <div className="mt-1 truncate text-[10.5px] text-[#7f9285]">
          Active tool: <span className="text-[#b9cbb9]">{activeToolLabel}</span>
        </div>
        <div className="relative mt-2">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search islands, objects, layers…"
            aria-label="Search scene hierarchy"
            className="w-full rounded-[7px] border border-[#34443a] bg-[#101913] px-2.5 py-1.5 pr-7 text-[12px] text-[#edf4e9] placeholder:text-[#6f8275] focus-visible:outline-2 focus-visible:outline-[#a8d47b]"
          />
          {isSearching && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear scene search"
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[11px] text-[#9bada0] hover:text-[#edf4e9]"
            >
              ×
            </button>
          )}
        </div>
        <div className="no-scrollbar mt-2 flex gap-1 overflow-x-auto">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setFilter(entry.id)}
              aria-pressed={filter === entry.id}
              className={`shrink-0 rounded-[5px] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                filter === entry.id
                  ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'border-[#34443a] text-[#9bada0] hover:border-[#4e6656] hover:text-[#edf4e9]'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {visibleSections.length === 0 ? (
          <div className="px-3 py-6 text-center text-[11.5px] text-[#7f9285]">
            No scene items match this search or filter.
            {(isSearching || filter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setFilter('all');
                }}
                className="mt-2 block w-full rounded-[6px] border border-[#34443a] px-2 py-1 text-[11px] text-[#cbe9a7] hover:border-[#a8d47b]"
              >
                Reset search and filter
              </button>
            )}
          </div>
        ) : (
          visibleSections.map((section) => (
            <section key={section.key} className="mb-1">
              <div className="flex items-center gap-2 px-3 py-1.5">
                <span className="truncate text-[11px] font-semibold text-[#dbe7d7]">{section.title}</span>
                {section.active && (
                  <span className="shrink-0 rounded-[3px] bg-[#1a2a1f] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[#a8d47b]">
                    Viewport
                  </span>
                )}
                <span className="ml-auto shrink-0 text-[9.5px] uppercase tracking-[0.08em] text-[#6f8275]">
                  {section.subtitle}
                </span>
              </div>

              {section.groups.map((group) => {
                const isCollapsed = !isSearching && collapsed.has(group.key);
                return (
                  <div key={group.key} className="mb-0.5">
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.key)}
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center gap-1.5 px-3 py-1 text-left text-[11px] text-[#9bada0] hover:bg-[#1d2a22] hover:text-[#dbe7d7]"
                    >
                      <span className="w-2.5 shrink-0 text-[9px] text-[#6f8275]">{isCollapsed ? '▸' : '▾'}</span>
                      <span className="truncate font-medium">{group.label}</span>
                      <span className="ml-auto shrink-0 rounded-[3px] bg-[#101913] px-1 font-mono-nums text-[9.5px] text-[#7f9285]">
                        {group.total ?? group.rows.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="pb-1">
                        {group.rows.map((entry) => {
                          const selected = isRowSelected(entry);
                          return (
                            <button
                              key={`${entry.selection.kind}:${entry.selection.id}`}
                              type="button"
                              onClick={() => onSelect(entry.selection)}
                              aria-pressed={selected}
                              title={`${entry.label} · ${entry.selection.id}`}
                              className={`flex w-full items-center gap-2 py-[3px] pl-6 pr-3 text-left text-[11.5px] transition-colors ${
                                selected
                                  ? 'border-l-2 border-[#a8d47b] bg-[#2b3f2c] text-[#e8ffd4]'
                                  : 'border-l-2 border-transparent text-[#c3d2c3] hover:bg-[#1d2a22] hover:text-[#edf4e9]'
                              }`}
                            >
                              <span
                                className={`w-[20px] shrink-0 rounded-[3px] text-center font-mono-nums text-[8.5px] font-bold ${
                                  selected ? 'bg-[#a8d47b] text-[#142012]' : 'bg-[#243329] text-[#8fa793]'
                                }`}
                              >
                                {KIND_CODE[entry.selection.kind]}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                              <span className="shrink-0 font-mono-nums text-[9.5px] text-[#7f9285]">{entry.meta}</span>
                            </button>
                          );
                        })}
                        {!isSearching && group.truncated && (
                          <button
                            type="button"
                            onClick={() => showMore(group, group.total)}
                            className="ml-6 mt-0.5 rounded-[4px] px-1.5 py-0.5 text-[10.5px] text-[#a8d47b] hover:bg-[#1d2a22]"
                          >
                            Show more ({group.total - group.rows.length} remaining)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ))
        )}
      </div>

      <div className="shrink-0 border-t border-[#2b3a30] px-3 py-1.5 text-[10px] text-[#6f8275]">
        Selection stays in sync with the viewport and the Inspector dock.
      </div>
    </div>
  );
};
