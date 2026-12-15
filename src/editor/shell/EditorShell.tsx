import type { CSSProperties, DragEvent, ReactNode } from 'react';
import { DockResizeHandle } from './DockResizeHandle';
import {
  DEFAULT_EDITOR_LAYOUT,
  EDITOR_LAYOUT_LIMITS,
} from './editorLayout';

export interface EditorShellProps {
  menuBar: ReactNode;
  topToolbar: ReactNode;
  workspaceBar: ReactNode;
  leftDock: ReactNode;
  rightDock: ReactNode;
  bottomDock: ReactNode;
  statusBar: ReactNode;
  viewport: ReactNode;
  leftDockOpen: boolean;
  rightDockOpen: boolean;
  bottomDockOpen: boolean;
  leftDockWidth: number;
  rightDockWidth: number;
  bottomDockHeight: number;
  onResizeLeftDock: (width: number) => void;
  onResizeRightDock: (width: number) => void;
  onResizeBottomDock: (height: number) => void;
  onViewportDragOver?: (event: DragEvent<HTMLElement>) => void;
  onViewportDragLeave?: (event: DragEvent<HTMLElement>) => void;
  onViewportDrop?: (event: DragEvent<HTMLElement>) => void;
}

/**
 * V9 Editor Shell — layout chrome only.
 * Owns regions, never engine state. The Three.js canvas is passed through
 * untouched inside the center viewport slot.
 */
export const EditorShell = ({
  menuBar,
  topToolbar,
  workspaceBar,
  leftDock,
  rightDock,
  bottomDock,
  statusBar,
  viewport,
  leftDockOpen,
  rightDockOpen,
  bottomDockOpen,
  leftDockWidth,
  rightDockWidth,
  bottomDockHeight,
  onResizeLeftDock,
  onResizeRightDock,
  onResizeBottomDock,
  onViewportDragOver,
  onViewportDragLeave,
  onViewportDrop,
}: EditorShellProps) => {
  const dockVars = {
    '--left-dock-w': `${Math.round(leftDockWidth)}px`,
    '--right-dock-w': `${Math.round(rightDockWidth)}px`,
  } as CSSProperties;

  return (
    <div className="flex h-dvh min-h-[480px] flex-col overflow-hidden bg-[#101713] text-[#edf4e9] max-md:min-h-0">
      {menuBar}
      {topToolbar}
      {workspaceBar}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row" style={dockVars}>
        {leftDockOpen && (
          <>
            <div className="order-2 flex min-h-0 w-full shrink-0 flex-col border-t border-[#34443a] bg-[#18231d] max-md:max-h-[42dvh] md:order-none md:h-full md:w-[var(--left-dock-w)] md:border-r md:border-t-0">
              {leftDock}
            </div>
            <DockResizeHandle
              orientation="vertical"
              label="Resize left dock"
              size={leftDockWidth}
              defaultSize={DEFAULT_EDITOR_LAYOUT.leftDockWidth}
              limit={EDITOR_LAYOUT_LIMITS.leftDockWidth}
              direction={1}
              onChange={onResizeLeftDock}
            />
          </>
        )}

        <main
          onDragOver={onViewportDragOver}
          onDragLeave={onViewportDragLeave}
          onDrop={onViewportDrop}
          className="relative order-1 min-h-0 min-w-0 flex-1 max-md:min-h-[42dvh] md:order-none"
        >
          {viewport}
        </main>

        {rightDockOpen && (
          <>
            <DockResizeHandle
              orientation="vertical"
              label="Resize right dock"
              size={rightDockWidth}
              defaultSize={DEFAULT_EDITOR_LAYOUT.rightDockWidth}
              limit={EDITOR_LAYOUT_LIMITS.rightDockWidth}
              direction={-1}
              hideBelow="lg"
              onChange={onResizeRightDock}
            />
            <aside className="hidden h-full w-[var(--right-dock-w)] shrink-0 flex-col border-l border-[#34443a] bg-[#141d18] lg:flex">
              {rightDock}
            </aside>
          </>
        )}
      </div>

      {bottomDockOpen && (
        <div
          className="flex min-h-[120px] shrink-0 flex-col border-t border-[#34443a] bg-[#141d18] max-md:max-h-[42dvh]"
          style={{ height: Math.round(bottomDockHeight) }}
        >
          <DockResizeHandle
            orientation="horizontal"
            label="Resize bottom dock"
            size={bottomDockHeight}
            defaultSize={DEFAULT_EDITOR_LAYOUT.bottomDockHeight}
            limit={EDITOR_LAYOUT_LIMITS.bottomDockHeight}
            direction={-1}
            onChange={onResizeBottomDock}
          />
          <div className="min-h-0 flex-1">{bottomDock}</div>
        </div>
      )}

      {statusBar}
    </div>
  );
};
