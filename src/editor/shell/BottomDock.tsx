import { useEffect, useState } from 'react';
import type { BuildMetrics, CustomGlbAssetInfo, SavedPresetEntry } from '../../types/lab';
import type { CommandHistorySnapshot } from '../../world/CommandHistory';
import type { WorldProject } from '../../types/world';
import {
  clearDiagnosticLogs,
  getDiagnosticLogs,
  subscribeDiagnosticLogs,
  type DiagnosticLogEntry,
  type DiagnosticLogLevel,
} from './editorDiagnosticsLog';

export type BottomDockTab =
  | 'performance'
  | 'console'
  | 'history'
  | 'jobs'
  | 'assets'
  | 'world'
  | 'shortcuts';

export interface BottomDockProps {
  metrics: BuildMetrics;
  project: WorldProject;
  saveLabel: string;
  isDirty: boolean;
  historySnapshot: CommandHistorySnapshot;
  islandUndoCount: number;
  oakUndoCount: number;
  oakRedoCount: number;
  isExporting: boolean;
  isVerifying: boolean;
  saveState: string;
  savedPresets: readonly SavedPresetEntry[];
  customGlbs: readonly CustomGlbAssetInfo[];
  activeGlbId: string | null;
  onUndoWorld: () => void;
  onRedoWorld: () => void;
  onOpenAssetBrowser: () => void;
  onOpenExport: () => void;
  onRunVerification: () => void;
  activeTab: BottomDockTab;
  onChangeTab: (tab: BottomDockTab) => void;
  onCollapse: () => void;
}

const tabLabel: Record<BottomDockTab, string> = {
  performance: 'Performance',
  console: 'Console',
  history: 'History',
  jobs: 'Jobs',
  assets: 'Assets Ops',
  world: 'World',
  shortcuts: 'Shortcuts',
};

const Metric = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-2.5 py-2">
    <div className="text-[9.5px] uppercase tracking-[0.12em] text-[#7f9285]">{label}</div>
    <div className="mt-0.5 truncate font-mono-nums text-[13px] font-semibold text-[#dbe7d7]" title={value}>
      {value}
    </div>
  </div>
);

const SHORTCUTS: Array<{ keys: string; action: string; scope: string }> = [
  { keys: 'Ctrl/Cmd + K', action: 'Open Command Palette', scope: 'Global' },
  { keys: 'Ctrl/Cmd + Z', action: 'Undo', scope: 'World + Island' },
  { keys: 'Ctrl/Cmd + Shift + Z', action: 'Redo', scope: 'World' },
  { keys: 'Ctrl/Cmd + Y', action: 'Redo', scope: 'World' },
  { keys: 'Enter', action: 'Commit water / road / barrier / biome path', scope: 'World + Island' },
  { keys: 'Escape', action: 'Cancel drawing, clear selection, exit tool', scope: 'World + Island' },
  { keys: 'Backspace', action: 'Remove last draft point', scope: 'World + Island' },
  { keys: 'Delete / Backspace', action: 'Delete selected placement', scope: 'World + Island' },
  { keys: '1 … 7', action: 'Place, Brush, Move, Select, Erase, Road, Barrier', scope: 'Island' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const BottomDock = ({
  metrics,
  project,
  saveLabel,
  isDirty,
  historySnapshot,
  islandUndoCount,
  oakUndoCount,
  oakRedoCount,
  isExporting,
  isVerifying,
  saveState,
  savedPresets,
  customGlbs,
  activeGlbId,
  onUndoWorld,
  onRedoWorld,
  onOpenAssetBrowser,
  onOpenExport,
  onRunVerification,
  activeTab,
  onChangeTab,
  onCollapse,
}: BottomDockProps) => {
  const [logs, setLogs] = useState<readonly DiagnosticLogEntry[]>(() => getDiagnosticLogs());
  const [logFilter, setLogFilter] = useState<'all' | DiagnosticLogLevel>('all');

  useEffect(() => {
    setLogs(getDiagnosticLogs());
    return subscribeDiagnosticLogs(() => {
      setLogs([...getDiagnosticLogs()]);
    });
  }, []);

  const filteredLogs =
    logFilter === 'all' ? logs : logs.filter((entry) => entry.level === logFilter);

  const totalGlbBytes = customGlbs.reduce((sum, g) => sum + g.byteLength, 0);
  const totalGlbTriangles = customGlbs.reduce((sum, g) => sum + g.triangles, 0);
  const activeGlbName = customGlbs.find((g) => g.id === activeGlbId)?.name ?? 'None';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="no-scrollbar flex h-8 shrink-0 items-center gap-1 overflow-x-auto border-b border-[#2c3b31] px-2">
        {(Object.keys(tabLabel) as BottomDockTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={activeTab === tab}
            onClick={() => onChangeTab(tab)}
            className={`shrink-0 rounded-[5px] px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === tab
                ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                : 'text-[#8fa093] hover:bg-[#1c2920] hover:text-[#edf4e9]'
            }`}
          >
            {tabLabel[tab]}
            {tab === 'console' && logs.length > 0 && (
              <span className="ml-1 font-mono-nums text-[10px] opacity-75">({logs.length})</span>
            )}
          </button>
        ))}
        <span className="ml-auto shrink-0 pl-2 font-mono-nums text-[10px] text-[#6f8275]">
          {isDirty ? 'Modified' : 'Saved'} · {saveLabel}
        </span>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Collapse bottom dock"
          className="ml-2 shrink-0 rounded-[5px] border border-[#34443a] px-1.5 py-0.5 text-[11px] text-[#9bada0] hover:text-[#edf4e9] cursor-pointer"
        >
          ×
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {activeTab === 'performance' && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <Metric label="FPS" value={metrics.fps.toFixed(1)} />
            <Metric label="Draw calls" value={String(metrics.drawCalls)} />
            <Metric label="Visible tris" value={metrics.visibleTriangles.toLocaleString('en-US')} />
            <Metric label="Instances" value={String(metrics.visibleInstances)} />
            <Metric label="Geometries" value={String(metrics.gpuGeometries)} />
            <Metric label="Textures" value={String(metrics.gpuTextures)} />
            <div className="col-span-2 sm:col-span-3 xl:col-span-6 rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-2.5 py-2 font-mono-nums text-[10.5px] text-[#9bada0]">
              {metrics.modeLabel} · {metrics.statusLabel}
            </div>
          </div>
        )}

        {activeTab === 'console' && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['all', 'info', 'warn', 'error'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    aria-pressed={logFilter === lvl}
                    onClick={() => setLogFilter(lvl)}
                    className={`rounded-[5px] border px-2 py-0.5 text-[10.5px] font-medium uppercase cursor-pointer ${
                      logFilter === lvl
                        ? 'border-[#5f7f4d] bg-[#243627] text-[#e8ffd4]'
                        : 'border-[#2c3b31] bg-[#141e18] text-[#8fa093]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={clearDiagnosticLogs}
                className="rounded-[5px] border border-[#34443a] bg-[#18231d] px-2 py-0.5 text-[10.5px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
              >
                Clear
              </button>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-3 py-3 text-[11.5px] text-[#7f9285]">
                No diagnostic events recorded yet.
              </div>
            ) : (
              <div className="flex flex-col gap-1 font-mono-nums text-[11px]">
                {[...filteredLogs].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 rounded-[6px] border border-[#26352b] bg-[#111a14] px-2.5 py-1.5"
                  >
                    <span className="shrink-0 text-[#6f8275]">{entry.time}</span>
                    <span
                      className={`shrink-0 rounded-[4px] px-1.5 py-0.2 text-[9.5px] font-bold uppercase ${
                        entry.level === 'error'
                          ? 'bg-[#361c1c] text-[#f2a29b]'
                          : entry.level === 'warn'
                            ? 'bg-[#2e2614] text-[#f0c96a]'
                            : 'bg-[#1b2c20] text-[#a8d47b]'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="shrink-0 text-[#8ea092]">[{entry.source}]</span>
                    <span className="min-w-0 break-words text-[#dbe7d7]">{entry.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'history' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="World Undo" value={String(historySnapshot.undoCount)} />
              <Metric label="World Redo" value={String(historySnapshot.redoCount)} />
              <Metric label="Island Undo" value={String(islandUndoCount)} />
              <Metric label="Oak Undo / Redo" value={`${oakUndoCount} / ${oakRedoCount}`} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-3 py-2 text-[11.5px]">
              <div className="flex flex-col gap-0.5">
                <div className="text-[#dbe7d7]">
                  Next Undo:{' '}
                  <span className="font-semibold text-[#cbe9a7]">
                    {historySnapshot.undoLabel ?? 'None'}
                  </span>
                </div>
                <div className="text-[#9bada0]">
                  Next Redo:{' '}
                  <span className="font-semibold text-[#dbe7d7]">
                    {historySnapshot.redoLabel ?? 'None'}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!historySnapshot.canUndo}
                  onClick={onUndoWorld}
                  className="rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] disabled:opacity-40 cursor-pointer"
                >
                  Undo
                </button>
                <button
                  type="button"
                  disabled={!historySnapshot.canRedo}
                  onClick={onRedoWorld}
                  className="rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] disabled:opacity-40 cursor-pointer"
                >
                  Redo
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'jobs' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="World Save" value={saveState} />
              <Metric label="Export Pipeline" value={isExporting ? 'Running' : 'Idle'} />
              <Metric label="Verification" value={isVerifying ? 'Running' : 'Idle'} />
              <Metric label="Dirty State" value={isDirty ? 'Unsaved edits' : 'Clean'} />
            </div>
            <div className="flex items-center justify-between rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-3 py-2 text-[11.5px] text-[#dbe7d7]">
              <span>Foundation &amp; V7 Asset Checks</span>
              <button
                type="button"
                disabled={isVerifying}
                onClick={onRunVerification}
                className="rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] disabled:opacity-40 cursor-pointer"
              >
                {isVerifying ? 'Running…' : 'Run Foundation Checks'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'assets' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Metric label="Library Presets" value={String(savedPresets.length)} />
              <Metric label="Custom GLBs" value={String(customGlbs.length)} />
              <Metric label="GLB Memory" value={formatBytes(totalGlbBytes)} />
              <Metric label="GLB Triangles" value={totalGlbTriangles.toLocaleString('en-US')} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[7px] border border-[#2c3b31] bg-[#111a14] px-3 py-2 text-[11.5px] text-[#dbe7d7]">
              <span>
                Active GLB: <strong className="text-[#cbe9a7]">{activeGlbName}</strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenAssetBrowser}
                  className="rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
                >
                  Open Asset Browser
                </button>
                <button
                  type="button"
                  onClick={onOpenExport}
                  className="rounded-[6px] border border-[#34443a] bg-[#1b2720] px-2.5 py-1 text-[11px] font-medium text-[#dbe7d7] hover:border-[#a8d47b] cursor-pointer"
                >
                  Export / Import
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'world' && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
            <Metric label="Project" value={project.metadata.name} />
            <Metric label="Size" value={`${project.settings.width}x${project.settings.length}`} />
            <Metric label="Islands" value={String(project.islands.length)} />
            <Metric label="Placements" value={String(project.placements.length)} />
            <Metric label="Roads" value={String(project.roads.length)} />
            <Metric label="Barriers" value={String(project.barriers.length)} />
            <Metric label="Biomes" value={String(project.biomes.length)} />
            <Metric label="Layers" value={String(project.layers.length)} />
          </div>
        )}

        {activeTab === 'shortcuts' && (
          <div className="overflow-hidden rounded-[7px] border border-[#2c3b31]">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="bg-[#16211a] text-[#8fa093]">
                <tr>
                  <th className="px-2.5 py-1.5 font-semibold">Keys</th>
                  <th className="px-2.5 py-1.5 font-semibold">Action</th>
                  <th className="px-2.5 py-1.5 font-semibold">Scope</th>
                </tr>
              </thead>
              <tbody>
                {SHORTCUTS.map((row) => (
                  <tr key={row.keys} className="border-t border-[#26352b] text-[#dbe7d7]">
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-mono-nums text-[#cbe9a7]">
                      {row.keys}
                    </td>
                    <td className="px-2.5 py-1.5">{row.action}</td>
                    <td className="px-2.5 py-1.5 text-[#9bada0]">{row.scope}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
