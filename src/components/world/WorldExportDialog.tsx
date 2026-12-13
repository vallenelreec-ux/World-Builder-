import React, { useRef, useState } from 'react';
import type { VerificationReport } from '../../types/lab';
import type { WorldProject } from '../../types/world';
import { estimateWorldMemory } from '../../world/WorldPresets';
import type { MemoryLifecycleProgress } from '../../engine/MemoryLifecycleAuditor';
import { formatMetricValue } from '../../engine/PerformanceBudget';
import type { CacheAwareMemoryVerificationResult } from '../../engine/VerificationSuite';

interface WorldExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  project: WorldProject;
  onExportNativeArchive: () => void;
  onExportNativeJson: () => void;
  onImportNativeFile: (file: File) => Promise<void>;
  onExportRuntimePackage: (options: {
    respectLayerExportFlags: boolean;
    includeEmbeddedGlbs: boolean;
  }) => Promise<void>;
  onExportGlbPreview: () => Promise<void>;
  onVerifyExports: () => Promise<VerificationReport>;
  onRunMemoryDiagnostics: (options?: {
    onProgress?: (progress: MemoryLifecycleProgress) => void;
    signal?: AbortSignal;
  }) => Promise<CacheAwareMemoryVerificationResult>;
}

const cardStyle = 'rounded-[10px] border border-[#314137] bg-[#141f18] p-3.5 space-y-2.5';
const btnPrimary =
  'min-h-[42px] rounded-[8px] border border-[#56744c] bg-[#2b4227] px-3 py-2 text-[12.5px] font-semibold text-[#e8ffd4] hover:border-[#a8d47b] cursor-pointer disabled:opacity-45';
const btnBase =
  'min-h-[42px] rounded-[8px] border border-[#34443a] bg-[#1d2922] px-3 py-2 text-[12.5px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer disabled:opacity-45';

export const WorldExportDialog: React.FC<WorldExportDialogProps> = ({
  isOpen,
  onClose,
  project,
  onExportNativeArchive,
  onExportNativeJson,
  onImportNativeFile,
  onExportRuntimePackage,
  onExportGlbPreview,
  onVerifyExports,
  onRunMemoryDiagnostics,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [respectLayerFlags, setRespectLayerFlags] = useState(true);
  const [includeEmbeddedGlbs, setIncludeEmbeddedGlbs] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [verifyReport, setVerifyReport] = useState<VerificationReport | null>(null);
  const [memReport, setMemReport] = useState<CacheAwareMemoryVerificationResult | null>(null);
  const [memProgress, setMemProgress] = useState<MemoryLifecycleProgress | null>(null);
  const memAbortRef = useRef<AbortController | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const memEst = estimateWorldMemory({
    width: project.settings.width,
    length: project.settings.length,
    terrainResolution: project.settings.terrainResolution,
    chunkSize: project.settings.chunkSize,
  });

  const handleRunVerify = async () => {
    setErrorMsg(null);
    setBusyAction('verify');
    try {
      const report = await onVerifyExports();
      setVerifyReport(report);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunMemoryDiagnostics = async () => {
    setErrorMsg(null);
    setBusyAction('memory');
    setMemProgress(null);
    const controller = new AbortController();
    memAbortRef.current = controller;
    try {
      const result = await onRunMemoryDiagnostics({
        signal: controller.signal,
        onProgress: (progress) => setMemProgress(progress),
      });
      setMemReport(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Memory diagnostics failed.');
    } finally {
      memAbortRef.current = null;
      setBusyAction(null);
    }
  };

  const handleRuntimeExport = async () => {
    setErrorMsg(null);
    setBusyAction('runtime');
    try {
      await onExportRuntimePackage({
        respectLayerExportFlags: respectLayerFlags,
        includeEmbeddedGlbs,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Runtime package export failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGlbPreview = async () => {
    setErrorMsg(null);
    setBusyAction('glb');
    try {
      await onExportGlbPreview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GLB preview export failed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBusyAction('import');
    try {
      await onImportNativeFile(file);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Native project import failed.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 max-md:p-2"
      role="dialog"
      aria-modal="true"
      aria-label="World Export and Native Import"
    >
      <div className="flex max-h-[92vh] w-full max-w-[740px] flex-col overflow-hidden rounded-[14px] border border-[#394b40] bg-[#0e1712] text-[#edf4e9] shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#27362c] px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold text-[#edf4e9]">
              World Export &amp; Transfer
            </h2>
            <p className="truncate font-mono-nums text-[11.5px] text-[#9eb09e]">
              {project.metadata.name} · {project.settings.width}×{project.settings.length}m ·{' '}
              {memEst.chunksX}×{memEst.chunksZ} chunks · {project.placements.length} placements
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-[8px] border border-[#34443a] bg-[#18231d] px-3 text-[12.5px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer"
          >
            Close
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 max-md:p-3">
          {errorMsg && (
            <div className="rounded-[8px] border border-[#964254] bg-[#36161e] px-3 py-2 text-[12px] text-[#f7b7c8]">
              {errorMsg}
            </div>
          )}

          {/* 1. Native Project Export & Re-Import */}
          <div className={cardStyle}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[13.5px] font-bold text-[#e8ffd4]">
                  1. Native Project Archive (`island-world-project-v8`)
                </div>
                <p className="mt-0.5 text-[11.5px] text-[#9eb09e]">
                  Lossless editable backup preserving exact IDs, seeds, islands, sculpt deltas, water, roads, barriers, biomes, placements, and float32 terrain chunks.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onExportNativeArchive}
                className={btnPrimary}
              >
                Export .iwproj.zip
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={onExportNativeJson}
                className={btnBase}
              >
                Export .iwproj.json
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className={btnBase}
              >
                {busyAction === 'import' ? 'Importing...' : 'Import Native Project'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.json,.iwproj"
                className="hidden"
                onChange={(e) => {
                  void handleFileChange(e);
                }}
              />
            </div>
          </div>

          {/* 2. Generic Runtime Package */}
          <div className={cardStyle}>
            <div>
              <div className="text-[13.5px] font-bold text-[#9de6ef]">
                2. Generic Runtime Package (`island-world-runtime-v1`)
              </div>
              <p className="mt-0.5 text-[11.5px] text-[#9eb09e]">
                Engine-neutral ZIP (`manifest.json`, `world/*.json`, `terrain/chunks/*.bin`, `assets/asset-manifest.json`) built for external game importers (Three.js, Godot, Unity, or Shattered World via `SHATTERED-WORLD-IMPORT-CONTRACT.md`).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <label className="flex min-h-[40px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#101913] px-2.5 text-[12px] cursor-pointer">
                <span>Respect Layer Export Flags</span>
                <input
                  type="checkbox"
                  checked={respectLayerFlags}
                  onChange={(e) => setRespectLayerFlags(e.target.checked)}
                  className="h-4 w-4 accent-[#6fd0c8]"
                />
              </label>
              <label className="flex min-h-[40px] items-center justify-between gap-2 rounded-[8px] border border-[#28362c] bg-[#101913] px-2.5 text-[12px] cursor-pointer">
                <span>Embed Uploaded Custom GLBs</span>
                <input
                  type="checkbox"
                  checked={includeEmbeddedGlbs}
                  onChange={(e) => setIncludeEmbeddedGlbs(e.target.checked)}
                  className="h-4 w-4 accent-[#6fd0c8]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => {
                void handleRuntimeExport();
              }}
              className="min-h-[44px] w-full rounded-[8px] border border-[#4a858d] bg-[#1b3a40] px-3 py-2 text-[13px] font-semibold text-[#c5f8ff] hover:border-[#6fd0c8] cursor-pointer disabled:opacity-45"
            >
              {busyAction === 'runtime' ? 'Building Runtime Package...' : 'Export Generic Runtime Package (.runtime.zip)'}
            </button>
          </div>

          {/* 3. GLB Scene Preview */}
          <div className={cardStyle}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#edf4e9]">
                  3. GLB Preview Export (Visual Mesh Only)
                </div>
                <p className="mt-0.5 text-[11.5px] text-[#9eb09e]">
                  Flattens visible world terrain &amp; instances into one preview `.glb` for quick 3D viewer inspection (not editable).
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  void handleGlbPreview();
                }}
                className={btnBase}
              >
                {busyAction === 'glb' ? 'Baking GLB...' : 'Export Preview .glb'}
              </button>
            </div>
          </div>

          {/* 4. Package Self-Verification */}
          <div className={cardStyle}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold text-[#edf4e9]">
                  Export &amp; Neutral Reader Verification
                </div>
                <p className="text-[11px] text-[#9eb09e]">
                  Validates lossless Native round-trip parity and reads `.runtime.zip` via the decoupled Neutral Reference Reader.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => {
                  void handleRunVerify();
                }}
                className={btnBase}
              >
                {busyAction === 'verify' ? 'Verifying...' : 'Run Export Check'}
              </button>
            </div>

            {verifyReport && (
              <div className="space-y-1.5 rounded-[8px] border border-[#27362c] bg-[#0f1712] p-2.5 text-[11.5px]">
                <div className="flex items-center justify-between font-mono-nums">
                  <span className={verifyReport.allPassed ? 'font-bold text-[#a8d47b]' : 'font-bold text-[#f28fad]'}>
                    {verifyReport.allPassed ? 'ALL EXPORT CHECKS PASSED' : 'EXPORT CHECK FAILED'}
                  </span>
                  <span className="text-[#7ea176]">{verifyReport.ranAt}</span>
                </div>
                {verifyReport.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1d2922] pt-1.5"
                  >
                    <span className={item.passed ? 'text-[#cbe9a7]' : 'text-[#f4b0bf]'}>
                      {item.passed ? 'PASS' : 'FAIL'} · {item.label}
                    </span>
                    <span className="font-mono-nums text-[11px] text-[#9eb09e]">{item.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. Cache-Aware Memory & Performance (Phase 11) */}
          <div className={cardStyle}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#edf4e9]">
                  5. Cache-Aware Memory &amp; Performance (20 cycles)
                </div>
                <p className="mt-0.5 text-[11px] text-[#9eb09e]">
                  Warm-up → 20 churn cycles (sculpt + instancer detach / swap-remove / undo + road
                  re-sync) → full teardown. Compares live geometry, material and texture references
                  and scores timings against the Phase 0-derived budgets.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => {
                    void handleRunMemoryDiagnostics();
                  }}
                  className={btnBase}
                >
                  {busyAction === 'memory' ? 'Running…' : 'Run Memory Check'}
                </button>
                {busyAction === 'memory' && (
                  <button
                    type="button"
                    onClick={() => memAbortRef.current?.abort()}
                    className="min-h-[42px] rounded-[8px] border border-[#964254] bg-[#36161e] px-3 py-2 text-[12.5px] font-semibold text-[#f7b7c8] hover:border-[#f28fad] cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {busyAction === 'memory' && memProgress && (
              <div className="rounded-[8px] border border-[#27362c] bg-[#0f1712] px-2.5 py-2 text-[11.5px] text-[#9eb09e]">
                <div className="flex items-center justify-between font-mono-nums">
                  <span className="uppercase text-[#cbe9a7]">{memProgress.phase}</span>
                  <span>
                    {memProgress.cycle}/{memProgress.cycles} · {memProgress.elapsedMs} ms
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#1d2922]">
                  <div
                    className="h-full rounded-full bg-[#6fd0c8] transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((memProgress.phase === 'teardown' ? memProgress.cycles : memProgress.cycle) /
                            memProgress.cycles) *
                            100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
                <div className="mt-1 truncate">{memProgress.message}</div>
              </div>
            )}

            {memReport && (
              <div className="space-y-2 rounded-[8px] border border-[#27362c] bg-[#0f1712] p-2.5 text-[11.5px]">
                <div className="flex items-center justify-between font-mono-nums">
                  <span
                    className={
                      memReport.report.allPassed ? 'font-bold text-[#a8d47b]' : 'font-bold text-[#f28fad]'
                    }
                  >
                    {memReport.lifecycle.aborted
                      ? 'MEMORY CHECK CANCELLED'
                      : memReport.report.allPassed
                        ? 'MEMORY & PERFORMANCE PASSED'
                        : 'MEMORY & PERFORMANCE FAILED'}
                  </span>
                  <span className="text-[#7ea176]">{memReport.report.ranAt}</span>
                </div>

                <div className="grid grid-cols-2 gap-1 font-mono-nums text-[11px] text-[#9eb09e] max-sm:grid-cols-1">
                  <span>peak geos: {memReport.lifecycle.peak.geometries}</span>
                  <span>peak textures: {memReport.lifecycle.peak.textures}</span>
                  <span>
                    geometry: {formatMetricValue('bytes', memReport.lifecycle.peak.geometryBytes)}
                  </span>
                  <span>textures: {formatMetricValue('bytes', memReport.lifecycle.peak.textureBytes)}</span>
                  <span>
                    teardown: {memReport.lifecycle.teardownFinal.geometries}/
                    {memReport.lifecycle.teardownFinal.materials}/
                    {memReport.lifecycle.teardownFinal.textures}
                  </span>
                  <span>
                    cycle drift: Δ{memReport.lifecycle.maxSettledDelta.geometries} geos · Δ
                    {memReport.lifecycle.maxSettledDelta.textures} tex
                  </span>
                </div>

                {memReport.report.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1d2922] pt-1.5"
                  >
                    <span className={item.passed ? 'text-[#cbe9a7]' : 'text-[#f4b0bf]'}>
                      {item.passed ? 'PASS' : 'FAIL'} · {item.label}
                    </span>
                    <span className="font-mono-nums text-[11px] text-[#9eb09e]">{item.summary}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
