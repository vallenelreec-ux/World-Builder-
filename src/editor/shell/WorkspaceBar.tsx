import type { ReactNode } from 'react';
import {
  Box,
  Download,
  Globe,
  Mountain,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Route,
  Sparkles,
  Trees,
  User,
  Waves,
} from 'lucide-react';
import type { SidebarTabId } from '../../components/Sidebar';
import type { WorldInspectorSectionId } from '../../components/world/WorldInspector';

export type WorldTaskWorkspaceId =
  | 'world'
  | 'terrain'
  | 'water'
  | 'infrastructure'
  | 'nature'
  | 'objects'
  | 'export';

export interface WorkspaceBarProps {
  activeTab: SidebarTabId;
  worldInspectorSection: WorldInspectorSectionId;
  onOpenAssetLab: () => void;
  onOpenCharacters: () => void;
  onSelectWorldWorkspace: (workspace: WorldTaskWorkspaceId) => void;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  bottomDockOpen: boolean;
  onToggleLeftDock: () => void;
  onToggleRightDock: () => void;
  onToggleBottomDock: () => void;
}

const WORLD_TASK_WORKSPACES: Array<{
  id: WorldTaskWorkspaceId;
  label: string;
  icon: ReactNode;
}> = [
  { id: 'world', label: 'World', icon: <Globe className="h-3.5 w-3.5" /> },
  { id: 'terrain', label: 'Terrain', icon: <Mountain className="h-3.5 w-3.5" /> },
  { id: 'water', label: 'Water', icon: <Waves className="h-3.5 w-3.5" /> },
  { id: 'infrastructure', label: 'Infrastructure', icon: <Route className="h-3.5 w-3.5" /> },
  { id: 'nature', label: 'Nature', icon: <Trees className="h-3.5 w-3.5" /> },
  { id: 'objects', label: 'Objects', icon: <Box className="h-3.5 w-3.5" /> },
  { id: 'export', label: 'Export', icon: <Download className="h-3.5 w-3.5" /> },
];

const ASSET_LAB_TABS = new Set<SidebarTabId>(['studio', 'oak', 'variants', 'glb']);

function resolveActiveWorldTaskWorkspace(
  activeTab: SidebarTabId,
  section: WorldInspectorSectionId,
): WorldTaskWorkspaceId | null {
  if (activeTab !== 'world') return null;
  switch (section) {
    case 'sculpt':
    case 'guards':
      return 'terrain';
    case 'water':
      return 'water';
    case 'roads':
      return 'infrastructure';
    case 'nature':
    case 'biomes':
      return 'nature';
    case 'objects':
      return 'objects';
    default:
      return 'world';
  }
}

const dockToggle = (active: boolean) =>
  `inline-flex h-7 w-7 items-center justify-center rounded-[6px] border transition-colors cursor-pointer ${
    active
      ? 'border-[#5f7f4d] bg-[#2a3d27] text-[#e8ffd4]'
      : 'border-[#34443a] bg-[#162019] text-[#8fa093] hover:text-[#edf4e9]'
  }`;

export const WorkspaceBar = ({
  activeTab,
  worldInspectorSection,
  onOpenAssetLab,
  onOpenCharacters,
  onSelectWorldWorkspace,
  leftDockOpen,
  rightDockOpen,
  bottomDockOpen,
  onToggleLeftDock,
  onToggleRightDock,
  onToggleBottomDock,
}: WorkspaceBarProps) => {
  const activeWorldTask = resolveActiveWorldTaskWorkspace(activeTab, worldInspectorSection);
  const isAssetLabActive = ASSET_LAB_TABS.has(activeTab);

  return (
    <div className="no-scrollbar flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-[#34443a] bg-[#0f1712] px-2">
      <div className="flex shrink-0 items-center gap-1" role="group" aria-label="World workspaces">
        {WORLD_TASK_WORKSPACES.map((ws) => {
          const active = activeWorldTask === ws.id;
          return (
            <button
              key={ws.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectWorldWorkspace(ws.id)}
              className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#2c3c2c] text-[#e8ffd4]'
                  : 'text-[#a7b7a7] hover:bg-[#1c2920] hover:text-[#edf4e9]'
              }`}
            >
              {ws.icon}
              <span>{ws.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mx-1 h-5 w-px shrink-0 bg-[#2c3b31]" />

      <button
        type="button"
        aria-pressed={isAssetLabActive}
        onClick={onOpenAssetLab}
        className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          isAssetLabActive
            ? 'bg-[#2c3c2c] text-[#e8ffd4]'
            : 'text-[#a7b7a7] hover:bg-[#1c2920] hover:text-[#edf4e9]'
        }`}
      >
        <Sparkles className="h-3.5 w-3.5" />
        <span>Asset Lab</span>
      </button>

      <button
        type="button"
        aria-pressed={activeTab === 'characters'}
        onClick={onOpenCharacters}
        className={`inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
          activeTab === 'characters'
            ? 'bg-[#2c3c2c] text-[#e8ffd4]'
            : 'text-[#a7b7a7] hover:bg-[#1c2920] hover:text-[#edf4e9]'
        }`}
      >
        <User className="h-3.5 w-3.5" />
        <span>Characters</span>
      </button>

      <div className="ml-auto flex shrink-0 items-center gap-1 pl-3">
        <button
          type="button"
          aria-label="Toggle Left Dock"
          title="Toggle Left Dock"
          aria-pressed={leftDockOpen}
          onClick={onToggleLeftDock}
          className={dockToggle(leftDockOpen)}
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Right Dock"
          title="Toggle Right Dock"
          aria-pressed={rightDockOpen}
          onClick={onToggleRightDock}
          className={`${dockToggle(rightDockOpen)} max-lg:hidden`}
        >
          <PanelRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label="Toggle Bottom Dock"
          title="Toggle Bottom Dock"
          aria-pressed={bottomDockOpen}
          onClick={onToggleBottomDock}
          className={dockToggle(bottomDockOpen)}
        >
          <PanelBottom className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
