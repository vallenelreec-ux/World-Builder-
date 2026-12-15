import type { ReactNode } from 'react';
import type { BuildMetrics } from '../../types/lab';
import type { WorldProject } from '../../types/world';

export interface ContextDockProps {
  project: WorldProject;
  workspaceLabel: string;
  metrics: BuildMetrics;
  saveLabel: string;
  isDirty: boolean;
  selectedWorldCount: number;
  selectedIslandPlacementLabel: string | null;
  hideHeader?: boolean;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-[#26352b] px-3 py-2.5 last:border-b-0">
    <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9285]">
      {title}
    </h3>
    {children}
  </section>
);

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-3 py-0.5 text-[11.5px]">
    <span className="text-[#9bada0]">{label}</span>
    <span className="truncate text-right font-mono-nums text-[#dbe7d7]">{value}</span>
  </div>
);

export const ContextDock = ({
  project,
  workspaceLabel,
  metrics,
  saveLabel,
  isDirty,
  selectedWorldCount,
  selectedIslandPlacementLabel,
  hideHeader = false,
}: ContextDockProps) => {
  const selectionLabel =
    selectedWorldCount > 0
      ? `${selectedWorldCount} world placement${selectedWorldCount === 1 ? '' : 's'}`
      : selectedIslandPlacementLabel
        ? `Island: ${selectedIslandPlacementLabel}`
        : 'None';

  return (
      <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      {!hideHeader && (
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#34443a] px-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#cddcc9]">
            Context
          </span>
          <span
            className={`rounded-[4px] px-1.5 py-0.5 font-mono-nums text-[10px] ${
              isDirty ? 'bg-[#2a2415] text-[#f0c96a]' : 'bg-[#1a2a1f] text-[#a8d47b]'
            }`}
          >
            {saveLabel}
          </span>
        </div>
      )}

      <Section title="Project">
        <Row label="Name" value={project.metadata.name} />
        <Row label="Format" value={`${project.format} v${project.formatVersion}`} />
        <Row label="Editor" value={project.editorVersion} />
      </Section>

      <Section title="Workspace">
        <Row label="Active" value={workspaceLabel} />
        <Row label="Mode" value={metrics.modeLabel} />
        <Row label="Selection" value={selectionLabel} />
      </Section>

      <Section title="World">
        <Row label="Size" value={`${project.settings.width} x ${project.settings.length}`} />
        <Row label="Islands" value={String(project.islands.length)} />
        <Row label="Placements" value={String(project.placements.length)} />
        <Row label="Roads" value={String(project.roads.length)} />
        <Row label="Barriers" value={String(project.barriers.length)} />
        <Row label="Biomes" value={String(project.biomes.length)} />
        <Row label="Layers" value={String(project.layers.length)} />
      </Section>

      <Section title="Performance">
        <Row label="FPS" value={metrics.fps.toFixed(1)} />
        <Row label="Draw calls" value={String(metrics.drawCalls)} />
        <Row label="Visible tris" value={metrics.visibleTriangles.toLocaleString('en-US')} />
        <Row label="Instances" value={String(metrics.visibleInstances)} />
        <Row label="GPU geometries" value={String(metrics.gpuGeometries)} />
        <Row label="GPU textures" value={String(metrics.gpuTextures)} />
      </Section>

      <div className="px-3 py-2.5 text-[10.5px] leading-relaxed text-[#6f8275]">
        Inspector panels dock here in Phase UI-3. Current inspector controls stay available in the
        left dock.
      </div>
    </div>
  );
};
