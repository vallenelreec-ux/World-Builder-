export interface StatusBarProps {
  workspaceLabel: string;
  saveLabel: string;
  isDirty: boolean;
  modeLabel: string;
  selectionLabel: string;
  fps: number;
  drawCalls: number;
  visibleTriangles: number;
  contextLost: boolean;
}

export const StatusBar = ({
  workspaceLabel,
  saveLabel,
  isDirty,
  modeLabel,
  selectionLabel,
  fps,
  drawCalls,
  visibleTriangles,
  contextLost,
}: StatusBarProps) => {
  return (
    <div className="no-scrollbar flex h-7 shrink-0 items-center gap-3 overflow-x-auto border-t border-[#34443a] bg-[#0b120e] px-2.5 font-mono-nums text-[10.5px] text-[#9bada0]">
      <span className={isDirty ? 'text-[#f0c96a]' : 'text-[#a8d47b]'}>{saveLabel}</span>
      <span className="h-3.5 w-px shrink-0 bg-[#2c3b31]" />
      <span className="whitespace-nowrap text-[#cddcc9]">{workspaceLabel}</span>
      <span className="h-3.5 w-px shrink-0 bg-[#2c3b31]" />
      <span className="whitespace-nowrap">{modeLabel}</span>
      <span className="h-3.5 w-px shrink-0 bg-[#2c3b31]" />
      <span className="whitespace-nowrap">{selectionLabel}</span>
      <span className="h-3.5 w-px shrink-0 bg-[#2c3b31]" />
      <span className="whitespace-nowrap">{fps.toFixed(1)} FPS</span>
      <span className="whitespace-nowrap">{drawCalls} draws</span>
      <span className="whitespace-nowrap">{visibleTriangles.toLocaleString('en-US')} tris</span>
      <span className="ml-auto flex items-center gap-1.5 pl-2">
        <span
          className={`inline-block h-1.5 w-1.5 rounded-full ${
            contextLost ? 'bg-[#f28fad]' : 'bg-[#a8d47b]'
          }`}
        />
        <span>{contextLost ? 'WebGL context lost' : 'WebGL ready'}</span>
      </span>
    </div>
  );
};
