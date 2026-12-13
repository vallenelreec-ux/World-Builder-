import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IslandPathPoint } from '../../types/lab';
import type { CoastStyleId, IslandDefinition, WorldSettings } from '../../types/world';
import {
  simplifyFreehandPath,
  transformIslandBoundaryToWorld,
  validateIslandBoundary,
  worldToIslandLocal,
} from '../../world/IslandBoundaryValidator';
import { generateRandomIslandBoundary } from '../../terrain/IslandMaskBuilder';
import { WORLD_LAYER_IDS } from '../../world/WorldLayers';

export type Editor2DTool = 'pan' | 'move' | 'vertices' | 'draw-poly' | 'draw-freehand';

interface IslandShapeEditor2DProps {
  isOpen: boolean;
  onClose: () => void;
  settings: WorldSettings;
  islands: IslandDefinition[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAllocateId: (prefix: string) => string;
  onAddIsland: (island: IslandDefinition) => void;
  onUpdateIsland: (islandId: string, next: IslandDefinition, label?: string) => void;
  onDeleteIsland: (islandId: string) => void;
}

const COAST_STYLES: ReadonlyArray<{ id: CoastStyleId; label: string }> = [
  { id: 'sand', label: 'Sand Beach' },
  { id: 'mixed', label: 'Mixed Coast' },
  { id: 'rock', label: 'Rocky Shore' },
  { id: 'cliff', label: 'Cliff Edge' },
];

export const IslandShapeEditor2D: React.FC<IslandShapeEditor2DProps> = ({
  isOpen,
  onClose,
  settings,
  islands,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAllocateId,
  onAddIsland,
  onUpdateIsland,
  onDeleteIsland,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Editor2DTool>('move');
  const [selectedId, setSelectedId] = useState<string>(islands[0]?.id ?? '');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; z: number }>({ x: 0, z: 0 });
  const [validationError, setValidationError] = useState<string | null>(null);

  // Local non-destructive previews & drafts
  const [draftIsland, setDraftIsland] = useState<IslandDefinition | null>(null);
  const [randomPreview, setRandomPreview] = useState<{
    islandId: string;
    seed: number;
    points: IslandPathPoint[];
  } | null>(null);
  const [polyDraft, setPolyDraft] = useState<IslandPathPoint[]>([]);
  const [freehandDraft, setFreehandDraft] = useState<IslandPathPoint[]>([]);

  const dragRef = useRef<{
    kind: 'pan' | 'move' | 'vertex' | 'freehand';
    startScreenX: number;
    startScreenY: number;
    startPanX: number;
    startPanZ: number;
    startWorldX: number;
    startWorldZ: number;
    vertexIdx?: number;
    workingIsland?: IslandDefinition;
  } | null>(null);

  const effectiveSelectedId = islands.some((i) => i.id === selectedId)
    ? selectedId
    : islands[0]?.id ?? '';

  const selectedIsland = useMemo(() => {
    const base = islands.find((i) => i.id === effectiveSelectedId) ?? null;
    if (!base) return null;
    if (draftIsland && draftIsland.id === base.id) return draftIsland;
    if (randomPreview && randomPreview.islandId === base.id) {
      return {
        ...base,
        seed: randomPreview.seed,
        boundary: { ...base.boundary, points: randomPreview.points },
      };
    }
    return base;
  }, [islands, effectiveSelectedId, draftIsland, randomPreview]);

  const renderedIslands = useMemo(
    () =>
      islands.map((isl) => {
        if (draftIsland && draftIsland.id === isl.id) return draftIsland;
        if (randomPreview && randomPreview.islandId === isl.id) {
          return {
            ...isl,
            seed: randomPreview.seed,
            boundary: { ...isl.boundary, points: randomPreview.points },
          };
        }
        return isl;
      }),
    [islands, draftIsland, randomPreview],
  );

  const getScaleAndOrigin = useCallback(
    (w: number, h: number) => {
      const baseScale = Math.min((w * 0.86) / settings.width, (h * 0.86) / settings.length);
      const pxPerMeter = Math.max(0.12, baseScale * zoom);
      const cx = w * 0.5 - pan.x * pxPerMeter;
      const cz = h * 0.5 - pan.z * pxPerMeter;
      return { pxPerMeter, cx, cz };
    },
    [settings.width, settings.length, zoom, pan],
  );

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): { x: number; z: number } => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, z: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const { pxPerMeter, cx, cz } = getScaleAndOrigin(rect.width, rect.height);
      return {
        x: (sx - cx) / pxPerMeter,
        z: (sy - cz) / pxPerMeter,
      };
    },
    [getScaleAndOrigin],
  );

  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, Math.round(rect.width));
    const cssH = Math.max(200, Math.round(rect.height));
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Deep ocean background
    ctx.fillStyle = '#0c1820';
    ctx.fillRect(0, 0, cssW, cssH);

    const { pxPerMeter, cx, cz } = getScaleAndOrigin(cssW, cssH);
    const halfW = settings.width * 0.5;
    const halfL = settings.length * 0.5;
    const leftPx = cx - halfW * pxPerMeter;
    const topPx = cz - halfL * pxPerMeter;
    const worldPxW = settings.width * pxPerMeter;
    const worldPxH = settings.length * pxPerMeter;

    // Ocean playable domain box
    ctx.fillStyle = '#112531';
    ctx.fillRect(leftPx, topPx, worldPxW, worldPxH);

    // Chunk grid overlay
    ctx.strokeStyle = 'rgba(130, 180, 200, 0.12)';
    ctx.lineWidth = 1;
    for (let wx = -halfW; wx <= halfW; wx += settings.chunkSize) {
      const gx = cx + wx * pxPerMeter;
      ctx.beginPath();
      ctx.moveTo(gx, topPx);
      ctx.lineTo(gx, topPx + worldPxH);
      ctx.stroke();
    }
    for (let wz = -halfL; wz <= halfL; wz += settings.chunkSize) {
      const gz = cz + wz * pxPerMeter;
      ctx.beginPath();
      ctx.moveTo(leftPx, gz);
      ctx.lineTo(leftPx + worldPxW, gz);
      ctx.stroke();
    }

    // World outer border
    ctx.strokeStyle = '#3f635b';
    ctx.lineWidth = 2;
    ctx.strokeRect(leftPx, topPx, worldPxW, worldPxH);

    // Render each island
    for (const isl of renderedIslands) {
      const worldPts = transformIslandBoundaryToWorld(isl);
      if (worldPts.length < 3) continue;
      const isSel = isl.id === effectiveSelectedId;
      const isPreview = randomPreview?.islandId === isl.id;
      const val = validateIslandBoundary(isl, settings, { otherIslands: renderedIslands });

      // Shore & Beach rings
      ctx.save();
      ctx.beginPath();
      worldPts.forEach((p, idx) => {
        const px = cx + p.x * pxPerMeter;
        const pz = cz + p.z * pxPerMeter;
        if (idx === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.closePath();

      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(4, isl.coast.shoreWidth * pxPerMeter * 1.4);
      ctx.strokeStyle = 'rgba(56, 152, 168, 0.25)';
      ctx.stroke();

      ctx.lineWidth = Math.max(2, isl.coast.beachWidth * pxPerMeter);
      ctx.strokeStyle = 'rgba(214, 193, 134, 0.35)';
      ctx.stroke();

      ctx.fillStyle = !val.valid
        ? 'rgba(180, 68, 72, 0.42)'
        : isl.enabled
          ? isSel
            ? 'rgba(126, 179, 92, 0.56)'
            : 'rgba(84, 132, 74, 0.45)'
          : 'rgba(95, 106, 98, 0.3)';
      ctx.fill();

      ctx.setLineDash(isPreview ? [6, 5] : []);
      ctx.lineWidth = isSel ? 2.5 : 1.5;
      ctx.strokeStyle = !val.valid ? '#f28fad' : isPreview ? '#f2d488' : isSel ? '#c6f398' : '#769a6a';
      ctx.stroke();
      ctx.restore();

      // Label
      const centerX = cx + isl.transform.x * pxPerMeter;
      const centerZ = cz + isl.transform.z * pxPerMeter;
      ctx.fillStyle = '#edf4e9';
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isl.name, centerX, centerZ + 4);

      // Large vertex handles when editing vertices on selected island
      if (isSel && (tool === 'vertices' || isPreview)) {
        for (let i = 0; i < worldPts.length; i++) {
          const vp = worldPts[i];
          const hx = cx + vp.x * pxPerMeter;
          const hz = cz + vp.z * pxPerMeter;
          ctx.beginPath();
          ctx.arc(hx, hz, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#a8d47b';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#101913';
          ctx.stroke();
        }
      }
    }

    // Polygon draft overlay
    if (polyDraft.length > 0) {
      ctx.save();
      ctx.beginPath();
      polyDraft.forEach((p, idx) => {
        const px = cx + p.x * pxPerMeter;
        const pz = cz + p.z * pxPerMeter;
        if (idx === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.strokeStyle = '#a8d47b';
      ctx.lineWidth = 2;
      ctx.stroke();
      for (const p of polyDraft) {
        ctx.beginPath();
        ctx.arc(cx + p.x * pxPerMeter, cz + p.z * pxPerMeter, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#e8ffd4';
        ctx.fill();
      }
      ctx.restore();
    }

    // Freehand stroke overlay
    if (freehandDraft.length > 1) {
      ctx.save();
      ctx.beginPath();
      freehandDraft.forEach((p, idx) => {
        const px = cx + p.x * pxPerMeter;
        const pz = cz + p.z * pxPerMeter;
        if (idx === 0) ctx.moveTo(px, pz);
        else ctx.lineTo(px, pz);
      });
      ctx.strokeStyle = '#f2d488';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [
    isOpen,
    settings,
    renderedIslands,
    effectiveSelectedId,
    randomPreview,
    tool,
    polyDraft,
    freehandDraft,
    getScaleAndOrigin,
  ]);

  if (!isOpen) return null;

  const selectedValidation = selectedIsland
    ? validateIslandBoundary(selectedIsland, settings, { otherIslands: islands })
    : null;

  const commitNewPolygonPoints = (worldPoints: IslandPathPoint[], type: 'polygon' | 'freehand', baseName: string) => {
    if (worldPoints.length < 3) {
      setValidationError('Draw at least 3 points to form an island.');
      return;
    }
    const cx = worldPoints.reduce((acc, p) => acc + p.x, 0) / worldPoints.length;
    const cz = worldPoints.reduce((acc, p) => acc + p.z, 0) / worldPoints.length;
    const localPoints = worldPoints.map((p) => ({
      x: Number((p.x - cx).toFixed(3)),
      z: Number((p.z - cz).toFixed(3)),
    }));
    const candidate: IslandDefinition = {
      id: onAllocateId('isl'),
      name: `${baseName} #${islands.length + 1}`,
      layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
      boundary: { type, points: localPoints },
      transform: { x: Number(cx.toFixed(3)), z: Number(cz.toFixed(3)), rotation: 0, scaleX: 1, scaleZ: 1 },
      seed: Math.floor(1000 + Math.random() * 89999),
      coast: { beachWidth: 4.5, shoreWidth: 7.5, coastSlope: 0.42, coastStyle: 'sand' },
      enabled: true,
    };
    const check = validateIslandBoundary(candidate, settings, { otherIslands: islands });
    if (!check.valid) {
      setValidationError(check.reasons.join(' '));
      return;
    }
    setValidationError(null);
    onAddIsland(candidate);
    setSelectedId(candidate.id);
    setTool('move');
  };

  const handleAddPresetShape = (shape: 'circle' | 'ellipse' | 'polygon') => {
    const rx = Math.max(14, Math.min(settings.width, settings.length) * 0.16);
    const rz = shape === 'ellipse' ? rx * 0.68 : rx;
    const pts = generateRandomIslandBoundary(
      Math.floor(1000 + Math.random() * 89999),
      rx,
      rz,
      shape,
    );
    // Offset slightly if center already occupied
    const offset = islands.length === 0 ? 0 : ((islands.length % 2 === 0 ? 1 : -1) * rx * 1.4);
    const clampedX = Math.max(-settings.width * 0.5 + rx + 4, Math.min(settings.width * 0.5 - rx - 4, offset));
    const candidate: IslandDefinition = {
      id: onAllocateId('isl'),
      name: `${shape.charAt(0).toUpperCase() + shape.slice(1)} Island #${islands.length + 1}`,
      layerId: WORLD_LAYER_IDS.ISLAND_BOUNDARIES,
      boundary: { type: shape, points: pts },
      transform: { x: Number(clampedX.toFixed(2)), z: 0, rotation: 0, scaleX: 1, scaleZ: 1 },
      seed: Math.floor(1000 + Math.random() * 89999),
      coast: { beachWidth: 4.5, shoreWidth: 7.5, coastSlope: 0.42, coastStyle: 'sand' },
      enabled: true,
    };
    const check = validateIslandBoundary(candidate, settings);
    if (!check.valid) {
      setValidationError(check.reasons[0]);
      return;
    }
    setValidationError(null);
    onAddIsland(candidate);
    setSelectedId(candidate.id);
  };

  const handlePreviewRandomShape = () => {
    if (!selectedIsland) return;
    const nextSeed = Math.floor(1000 + Math.random() * 89999);
    const xs = selectedIsland.boundary.points.map((p) => Math.abs(p.x));
    const zs = selectedIsland.boundary.points.map((p) => Math.abs(p.z));
    const rx = Math.max(14, xs.length ? Math.max(...xs) : 28);
    const rz = Math.max(14, zs.length ? Math.max(...zs) : 28);
    const nextPts = generateRandomIslandBoundary(nextSeed, rx, rz, 'polygon');
    setRandomPreview({
      islandId: selectedIsland.id,
      seed: nextSeed,
      points: nextPts,
    });
    setValidationError(null);
  };

  const handleApplyRandomPreview = () => {
    if (!randomPreview) return;
    const target = islands.find((i) => i.id === randomPreview.islandId);
    if (!target) {
      setRandomPreview(null);
      return;
    }
    const candidate: IslandDefinition = {
      ...target,
      seed: randomPreview.seed,
      boundary: { type: 'polygon', points: randomPreview.points },
    };
    const check = validateIslandBoundary(candidate, settings);
    if (!check.valid) {
      setValidationError(check.reasons.join(' '));
      return;
    }
    onUpdateIsland(target.id, candidate, `Random shape #${randomPreview.seed}`);
    setRandomPreview(null);
    setValidationError(null);
  };

  const handleCancelRandomPreview = () => {
    setRandomPreview(null);
    setValidationError(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const worldPt = screenToWorld(e.clientX, e.clientY);

    if (tool === 'draw-poly') {
      setPolyDraft((prev) => [...prev, { x: Number(worldPt.x.toFixed(2)), z: Number(worldPt.z.toFixed(2)) }]);
      return;
    }

    if (tool === 'draw-freehand') {
      setFreehandDraft([worldPt]);
      dragRef.current = {
        kind: 'freehand',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startPanX: pan.x,
        startPanZ: pan.z,
        startWorldX: worldPt.x,
        startWorldZ: worldPt.z,
      };
      return;
    }

    if (tool === 'pan') {
      // Allow tapping an island center to select it
      for (const isl of islands) {
        if (Math.hypot(worldPt.x - isl.transform.x, worldPt.z - isl.transform.z) <= 14) {
          setSelectedId(isl.id);
          break;
        }
      }
      dragRef.current = {
        kind: 'pan',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startPanX: pan.x,
        startPanZ: pan.z,
        startWorldX: worldPt.x,
        startWorldZ: worldPt.z,
      };
      return;
    }

    if (tool === 'vertices' && selectedIsland) {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const { pxPerMeter } = rect
        ? getScaleAndOrigin(rect.width, rect.height)
        : { pxPerMeter: 1 };
      const worldPts = transformIslandBoundaryToWorld(selectedIsland);
      const hitRadiusWorld = 18 / Math.max(0.15, pxPerMeter); // >= 36px touch diameter
      let bestIdx = -1;
      let bestDist = Infinity;
      worldPts.forEach((vp, idx) => {
        const d = Math.hypot(vp.x - worldPt.x, vp.z - worldPt.z);
        if (d <= hitRadiusWorld && d < bestDist) {
          bestDist = d;
          bestIdx = idx;
        }
      });
      if (bestIdx >= 0) {
        dragRef.current = {
          kind: 'vertex',
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startPanX: pan.x,
          startPanZ: pan.z,
          startWorldX: worldPt.x,
          startWorldZ: worldPt.z,
          vertexIdx: bestIdx,
          workingIsland: JSON.parse(JSON.stringify(selectedIsland)) as IslandDefinition,
        };
        return;
      }
    }

    // Move or tap-select nearest island
    let clickedIsland = selectedIsland;
    for (const isl of islands) {
      const d = Math.hypot(worldPt.x - isl.transform.x, worldPt.z - isl.transform.z);
      if (d <= 22) {
        clickedIsland = isl;
        setSelectedId(isl.id);
        break;
      }
    }
    if (tool === 'move' && clickedIsland) {
      dragRef.current = {
        kind: 'move',
        startScreenX: e.clientX,
        startScreenY: e.clientY,
        startPanX: pan.x,
        startPanZ: pan.z,
        startWorldX: worldPt.x,
        startWorldZ: worldPt.z,
        workingIsland: JSON.parse(JSON.stringify(clickedIsland)) as IslandDefinition,
      };
      return;
    }

    dragRef.current = {
      kind: 'pan',
      startScreenX: e.clientX,
      startScreenY: e.clientY,
      startPanX: pan.x,
      startPanZ: pan.z,
      startWorldX: worldPt.x,
      startWorldZ: worldPt.z,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const worldPt = screenToWorld(e.clientX, e.clientY);

    if (drag.kind === 'pan') {
      const canvas = canvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const { pxPerMeter } = rect
        ? getScaleAndOrigin(rect.width, rect.height)
        : { pxPerMeter: 1 };
      setPan({
        x: drag.startPanX - (e.clientX - drag.startScreenX) / pxPerMeter,
        z: drag.startPanZ - (e.clientY - drag.startScreenY) / pxPerMeter,
      });
      return;
    }

    if (drag.kind === 'freehand') {
      setFreehandDraft((prev) => [...prev, worldPt]);
      return;
    }

    if (drag.kind === 'move' && drag.workingIsland) {
      const dx = worldPt.x - drag.startWorldX;
      const dz = worldPt.z - drag.startWorldZ;
      const next: IslandDefinition = {
        ...drag.workingIsland,
        transform: {
          ...drag.workingIsland.transform,
          x: Number((drag.workingIsland.transform.x + dx).toFixed(2)),
          z: Number((drag.workingIsland.transform.z + dz).toFixed(2)),
        },
      };
      drag.workingIsland = next;
      drag.startWorldX = worldPt.x;
      drag.startWorldZ = worldPt.z;
      setDraftIsland(next);
      return;
    }

    if (drag.kind === 'vertex' && drag.workingIsland && drag.vertexIdx !== undefined) {
      const local = worldToIslandLocal(worldPt.x, worldPt.z, drag.workingIsland.transform);
      const nextPts = drag.workingIsland.boundary.points.map((p, idx) =>
        idx === drag.vertexIdx ? local : p,
      );
      const next: IslandDefinition = {
        ...drag.workingIsland,
        boundary: { ...drag.workingIsland.boundary, type: 'polygon', points: nextPts },
      };
      drag.workingIsland = next;
      setDraftIsland(next);
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;

    if (drag.kind === 'freehand') {
      const simplified = simplifyFreehandPath(freehandDraft, 1.8, 1.5);
      setFreehandDraft([]);
      commitNewPolygonPoints(simplified, 'freehand', 'Freehand Island');
      return;
    }

    if ((drag.kind === 'move' || drag.kind === 'vertex') && draftIsland) {
      const check = validateIslandBoundary(draftIsland, settings, { otherIslands: islands });
      if (!check.valid) {
        setValidationError(check.reasons.join(' '));
        setDraftIsland(null);
        return;
      }
      setValidationError(null);
      onUpdateIsland(
        draftIsland.id,
        draftIsland,
        drag.kind === 'move' ? `Move ${draftIsland.name}` : `Edit vertices of ${draftIsland.name}`,
      );
      setDraftIsland(null);
    }
  };

  const updateSelectedCoastOrTransform = (patch: Partial<IslandDefinition>) => {
    if (!selectedIsland) return;
    const candidate: IslandDefinition = { ...selectedIsland, ...patch };
    const check = validateIslandBoundary(candidate, settings, { otherIslands: islands });
    if (!check.valid) {
      setValidationError(check.reasons.join(' '));
      return;
    }
    setValidationError(null);
    onUpdateIsland(selectedIsland.id, candidate, `Update ${selectedIsland.name}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="2D Island Shape Editor"
      className="fixed inset-0 z-50 flex flex-col bg-[#0e1712] text-[#edf4e9]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#34443a] bg-[#18231d] px-4 py-2.5 max-md:flex-wrap">
        <div className="min-w-0">
          <h2 className="m-0 truncate text-[16px] font-bold text-[#edf4e9]">
            2D Island Shape Editor
          </h2>
          <div className="font-mono-nums text-[11.5px] text-[#a7b7a7]">
            {settings.width}×{settings.length}m · {islands.length} island(s) · {settings.chunkSize}m chunk grid
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="min-h-[40px] rounded-[8px] border border-[#34443a] bg-[#202d25] px-3 text-[12px] font-medium text-[#edf4e9] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="min-h-[40px] rounded-[8px] border border-[#34443a] bg-[#202d25] px-3 text-[12px] font-medium text-[#edf4e9] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-[8px] border border-[#a8d47b] bg-[#a8d47b] px-4 text-[12.5px] font-bold text-[#142012] cursor-pointer whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_320px] max-lg:grid-cols-1 max-lg:grid-rows-[minmax(0,1fr)_auto]">
        <div className="relative min-h-0 min-w-0">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.max(0.4, Math.min(6, Number((z * (e.deltaY > 0 ? 0.9 : 1.1)).toFixed(2)))));
            }}
            className="block h-full w-full touch-none cursor-crosshair"
          />

          <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
            {(
              [
                ['pan', 'Pan'],
                ['move', 'Move Island'],
                ['vertices', 'Edit Vertices'],
                ['draw-poly', 'Draw Polygon'],
                ['draw-freehand', 'Freehand'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTool(id);
                  if (id !== 'draw-poly') setPolyDraft([]);
                }}
                className={`min-h-[40px] rounded-[8px] border px-3 text-[12px] font-semibold cursor-pointer whitespace-nowrap ${
                  tool === id
                    ? 'border-[#a8d47b] bg-[#2c3c2c] text-[#e8ffd4]'
                    : 'border-[#34443a] bg-[#101913]/90 text-[#edf4e9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, Number((z * 0.85).toFixed(2))))}
              className="min-h-[40px] min-w-[40px] rounded-[8px] border border-[#34443a] bg-[#101913]/90 px-2.5 text-[13px] font-bold text-[#edf4e9] cursor-pointer"
            >
              -
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, z: 0 });
              }}
              className="min-h-[40px] rounded-[8px] border border-[#34443a] bg-[#101913]/90 px-3 font-mono-nums text-[12px] text-[#edf4e9] cursor-pointer whitespace-nowrap"
            >
              {Math.round(zoom * 100)}% · Fit
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(6, Number((z * 1.15).toFixed(2))))}
              className="min-h-[40px] min-w-[40px] rounded-[8px] border border-[#34443a] bg-[#101913]/90 px-2.5 text-[13px] font-bold text-[#edf4e9] cursor-pointer"
            >
              +
            </button>
          </div>

          {tool === 'draw-poly' && polyDraft.length > 0 && (
            <div className="absolute bottom-3 right-3 flex items-center gap-2 rounded-[9px] border border-[#34443a] bg-[#101913]/95 p-2">
              <span className="font-mono-nums text-[12px] text-[#d9e5d5]">
                {polyDraft.length} pts
              </span>
              <button
                type="button"
                onClick={() => {
                  commitNewPolygonPoints(polyDraft, 'polygon', 'Polygon Island');
                  setPolyDraft([]);
                }}
                className="min-h-[38px] rounded-[7px] bg-[#a8d47b] px-3 text-[12px] font-bold text-[#142012] cursor-pointer whitespace-nowrap"
              >
                Finish Polygon
              </button>
              <button
                type="button"
                onClick={() => setPolyDraft([])}
                className="min-h-[38px] rounded-[7px] border border-[#34443a] bg-[#202d25] px-2.5 text-[12px] text-[#edf4e9] cursor-pointer whitespace-nowrap"
              >
                Clear
              </button>
            </div>
          )}

          {validationError && (
            <div className="absolute top-16 left-3 max-w-md rounded-[8px] border border-[#8e4454] bg-[#291318]/95 px-3 py-2 text-[12px] text-[#f6b8c4]">
              {validationError}
            </div>
          )}
        </div>

        <aside className="overflow-y-auto border-l border-[#34443a] bg-[#18231d] p-4 space-y-4 max-lg:max-h-[42dvh] max-lg:border-l-0 max-lg:border-t">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
                Islands ({islands.length})
              </h3>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => handleAddPresetShape('circle')}
                  className="min-h-[36px] rounded-[7px] border border-[#34443a] bg-[#202d25] px-2.5 text-[11.5px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
                >
                  + Circle
                </button>
                <button
                  type="button"
                  onClick={() => handleAddPresetShape('polygon')}
                  className="min-h-[36px] rounded-[7px] border border-[#34443a] bg-[#202d25] px-2.5 text-[11.5px] font-medium text-[#edf4e9] hover:border-[#a8d47b] cursor-pointer whitespace-nowrap"
                >
                  + Polygon
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {islands.map((isl) => {
                const active = isl.id === effectiveSelectedId;
                return (
                  <div
                    key={isl.id}
                    className={`flex items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 ${
                      active ? 'border-[#a8d47b] bg-[#243424]' : 'border-[#34443a] bg-[#101913]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(isl.id);
                        setRandomPreview(null);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="truncate text-[12.5px] font-semibold text-[#edf4e9]">
                        {isl.name}
                      </div>
                      <div className="font-mono-nums text-[11px] text-[#a7b7a7]">
                        ({isl.transform.x.toFixed(0)}, {isl.transform.z.toFixed(0)}) · {isl.boundary.points.length} pts
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteIsland(isl.id)}
                      className="min-h-[36px] shrink-0 rounded-[6px] border border-[#34443a] bg-[#202d25] px-2 text-[11px] text-[#a7b7a7] hover:text-[#f28fad] cursor-pointer"
                    >
                      Del
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {selectedIsland && (
            <div className="space-y-3 border-t border-[#34443a] pt-3 text-[12px]">
              <h3 className="text-[12px] font-semibold tracking-wide text-[#a7b7a7]">
                Selected Island Controls
              </h3>

              <div className="rounded-[9px] border border-[#34443a] bg-[#101913] p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#d9e5d5]">Random Shape (Non-Destructive)</span>
                </div>
                {randomPreview && randomPreview.islandId === selectedIsland.id ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleApplyRandomPreview}
                      className="min-h-[40px] rounded-[7px] bg-[#a8d47b] px-2.5 text-[12px] font-bold text-[#142012] cursor-pointer"
                    >
                      Apply Shape
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelRandomPreview}
                      className="min-h-[40px] rounded-[7px] border border-[#34443a] bg-[#202d25] px-2.5 text-[12px] font-medium text-[#edf4e9] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handlePreviewRandomShape}
                    className="min-h-[40px] w-full rounded-[7px] border border-[#4a634b] bg-[#213022] px-3 text-[12px] font-semibold text-[#cbe9a7] hover:border-[#a8d47b] cursor-pointer"
                  >
                    Preview Random Shape
                  </button>
                )}
              </div>

              <div>
                <label className="mb-1 flex justify-between text-[#d9e5d5]">
                  <span>Rotation</span>
                  <span className="font-mono-nums text-[#a8d47b]">
                    {Math.round((selectedIsland.transform.rotation * 180) / Math.PI)}°
                  </span>
                </label>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={Math.round((selectedIsland.transform.rotation * 180) / Math.PI)}
                  onChange={(e) =>
                    updateSelectedCoastOrTransform({
                      transform: {
                        ...selectedIsland.transform,
                        rotation: Number(((Number(e.target.value) * Math.PI) / 180).toFixed(4)),
                      },
                    })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <label className="mb-1 flex justify-between text-[#d9e5d5]">
                  <span>Scale</span>
                  <span className="font-mono-nums text-[#a8d47b]">
                    {selectedIsland.transform.scaleX.toFixed(2)}×
                  </span>
                </label>
                <input
                  type="range"
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  value={selectedIsland.transform.scaleX}
                  onChange={(e) => {
                    const s = Number(e.target.value);
                    updateSelectedCoastOrTransform({
                      transform: { ...selectedIsland.transform, scaleX: s, scaleZ: s },
                    });
                  }}
                  className="w-full"
                />
              </div>

              <div>
                <label className="mb-1 block text-[#d9e5d5]">Coast Style</label>
                <select
                  value={selectedIsland.coast.coastStyle}
                  onChange={(e) =>
                    updateSelectedCoastOrTransform({
                      coast: { ...selectedIsland.coast, coastStyle: e.target.value as CoastStyleId },
                    })
                  }
                  className="min-h-[40px] w-full rounded-[8px] border border-[#34443a] bg-[#101913] px-2.5 text-[12.5px] text-[#edf4e9]"
                >
                  {COAST_STYLES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              {selectedValidation && (
                <div className="rounded-[8px] border border-[#34443a] bg-[#101913] p-2.5 font-mono-nums text-[11px] text-[#a7b7a7]">
                  Area: {selectedValidation.area.toLocaleString()} m² ·{' '}
                  {selectedValidation.valid ? 'Boundary valid' : selectedValidation.reasons[0]}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
