import * as THREE from 'three';
import { createPresetPayload } from '../core/PresetStorage';
import type { LoadedCustomGlb } from '../core/CustomGlbStorage';
import type { TerrainSampler } from '../terrain/TerrainSampler';
import type { AssetPreset } from '../types/lab';
import type { WorldPlacement, WorldProject } from '../types/world';
import { getLayerIdForPlacement, isLayerLocked } from '../world/WorldLayers';
import type { ProceduralObjectTemplateSpec } from '../engine/ProceduralObjectTemplates';

export type ObjectEditTool = 'place' | 'select' | 'move' | 'rotate' | 'scale';

export interface ObjectTransformSettings {
  tool: ObjectEditTool;
  snapGrid: boolean;
  gridStep: number;
  snapAngle: boolean;
  angleStepDeg: number;
  alignToGround: boolean;
  defaultScale: number;
  defaultYawDeg: number;
  footprintPadding: number;
}

export const DEFAULT_OBJECT_TRANSFORM_SETTINGS: ObjectTransformSettings = {
  tool: 'select',
  snapGrid: false,
  gridStep: 1.0,
  snapAngle: true,
  angleStepDeg: 15,
  alignToGround: true,
  defaultScale: 1.0,
  defaultYawDeg: 0,
  footprintPadding: 0.6,
};

function findIslandAtPoint(project: WorldProject, x: number, z: number): string | undefined {
  for (const isl of project.islands) {
    if (!isl.enabled || isl.boundary.points.length < 3) continue;
    const pts = isl.boundary.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x * isl.transform.scaleX + isl.transform.x;
      const zi = pts[i].z * isl.transform.scaleZ + isl.transform.z;
      const xj = pts[j].x * isl.transform.scaleX + isl.transform.x;
      const zj = pts[j].z * isl.transform.scaleZ + isl.transform.z;
      const hit = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
      if (hit) inside = !inside;
    }
    if (inside) return isl.id;
  }
  return project.islands[0]?.id;
}

function isEditablePlacement(p: WorldPlacement, project: WorldProject): boolean {
  if (p.locked) return false;
  if (isLayerLocked(project.layers, p.layerId)) return false;
  return true;
}

/**
 * Manages World Objects & Buildings selection, multi-select Group transform,
 * Align-to-Ground, Grid/Angle Snap, footprintRadius computation, and 3D selection gizmo.
 * Never embeds Three.js references into WorldPlacement records.
 */
export class ObjectTransformController {
  public readonly gizmoGroup = new THREE.Group();
  private primaryRing: THREE.Mesh;
  private footprintRing: THREE.Mesh;
  private multiRingsGroup = new THREE.Group();
  private axisHelper: THREE.AxesHelper;

  private selectedIds: string[] = [];
  private settings: ObjectTransformSettings = { ...DEFAULT_OBJECT_TRANSFORM_SETTINGS };

  constructor() {
    this.gizmoGroup.name = 'WorldObjectTransformGizmo';
    this.gizmoGroup.visible = false;
    this.gizmoGroup.userData.excludeFromExport = true;

    const primaryGeo = new THREE.RingGeometry(0.86, 1.0, 48);
    primaryGeo.rotateX(-Math.PI / 2);
    const primaryMat = new THREE.MeshBasicMaterial({
      color: '#f4d35e',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.primaryRing = new THREE.Mesh(primaryGeo, primaryMat);
    this.primaryRing.userData.excludeFromExport = true;

    const footprintGeo = new THREE.RingGeometry(0.95, 1.0, 48);
    footprintGeo.rotateX(-Math.PI / 2);
    const footprintMat = new THREE.MeshBasicMaterial({
      color: '#6fd0c8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.footprintRing = new THREE.Mesh(footprintGeo, footprintMat);
    this.footprintRing.userData.excludeFromExport = true;

    this.axisHelper = new THREE.AxesHelper(2.4);
    this.axisHelper.userData.excludeFromExport = true;

    this.multiRingsGroup.userData.excludeFromExport = true;
    this.gizmoGroup.add(this.primaryRing, this.footprintRing, this.axisHelper, this.multiRingsGroup);
  }

  getSettings(): ObjectTransformSettings {
    return { ...this.settings };
  }

  setSettings(next: Partial<ObjectTransformSettings>): void {
    this.settings = { ...this.settings, ...next };
  }

  getSelectedIds(): string[] {
    return [...this.selectedIds];
  }

  setSelectedIds(ids: readonly string[]): void {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (id && !seen.has(id)) {
        seen.add(id);
        unique.push(id);
      }
    }
    this.selectedIds = unique;
  }

  toggleSelection(id: string, additive: boolean): string[] {
    if (!id) {
      if (!additive) this.selectedIds = [];
      return this.getSelectedIds();
    }
    if (!additive) {
      this.selectedIds = [id];
      return this.getSelectedIds();
    }
    if (this.selectedIds.includes(id)) {
      this.selectedIds = this.selectedIds.filter((x) => x !== id);
    } else {
      this.selectedIds = [...this.selectedIds, id];
    }
    return this.getSelectedIds();
  }

  clearSelection(): void {
    this.selectedIds = [];
    this.gizmoGroup.visible = false;
  }

  snapXZ(x: number, z: number): { x: number; z: number } {
    if (!this.settings.snapGrid || this.settings.gridStep <= 0) {
      return { x: Number(x.toFixed(3)), z: Number(z.toFixed(3)) };
    }
    const step = this.settings.gridStep;
    return {
      x: Number((Math.round(x / step) * step).toFixed(3)),
      z: Number((Math.round(z / step) * step).toFixed(3)),
    };
  }

  snapYaw(yawRad: number): number {
    if (!this.settings.snapAngle || this.settings.angleStepDeg <= 0) {
      return Number(yawRad.toFixed(4));
    }
    const stepRad = (this.settings.angleStepDeg * Math.PI) / 180;
    return Number((Math.round(yawRad / stepRad) * stepRad).toFixed(4));
  }

  createPlacementFromTemplate(params: {
    spec: ProceduralObjectTemplateSpec;
    x: number;
    z: number;
    sampler: TerrainSampler;
    project: WorldProject;
    allocateId: (prefix: string) => string;
    footprintRadiusOverride?: number;
  }): WorldPlacement {
    const { spec, x, z, sampler, project, allocateId, footprintRadiusOverride } = params;
    const snapped = this.snapXZ(x, z);
    const y = Number(sampler.getHeightAt(snapped.x, snapped.z).toFixed(3));
    const yawRad = this.snapYaw((this.settings.defaultYawDeg * Math.PI) / 180);
    const scaleVal = Math.max(0.2, Math.min(4.0, this.settings.defaultScale));
    const layerId = getLayerIdForPlacement(spec.preset.type, spec.kind);
    const footprint = Number(
      (
        (footprintRadiusOverride ?? spec.defaultFootprintRadius) *
        scaleVal +
        (spec.kind === 'building' ? this.settings.footprintPadding : 0)
      ).toFixed(2),
    );

    return {
      id: allocateId(spec.kind === 'building' ? 'bld' : 'prp'),
      assetId: spec.id,
      presetId: spec.id,
      presetName: spec.name,
      preset: JSON.parse(JSON.stringify(spec.preset)) as AssetPreset,
      islandId: findIslandAtPoint(project, snapped.x, snapped.z),
      layerId,
      kind: spec.kind,
      position: { x: snapped.x, y, z: snapped.z },
      rotation: { x: 0, y: yawRad, z: 0 },
      scale: { x: scaleVal, y: scaleVal, z: scaleVal },
      variantSeed: spec.preset.seed,
      footprintRadius: footprint,
    };
  }

  createPlacementFromCustomGlb(params: {
    glb: LoadedCustomGlb;
    kind: 'building' | 'prop';
    x: number;
    z: number;
    sampler: TerrainSampler;
    project: WorldProject;
    allocateId: (prefix: string) => string;
    footprintRadiusOverride?: number;
  }): WorldPlacement {
    const { glb, kind, x, z, sampler, project, allocateId, footprintRadiusOverride } = params;
    const snapped = this.snapXZ(x, z);
    const y = Number(sampler.getHeightAt(snapped.x, snapped.z).toFixed(3));
    const yawRad = this.snapYaw((this.settings.defaultYawDeg * Math.PI) / 180);
    const scaleVal = Math.max(0.2, Math.min(4.0, this.settings.defaultScale));
    const preset = createPresetPayload({
      type: 'glb',
      species: 'oak',
      customGlbId: glb.info.id,
      customGlbName: glb.info.name,
      customGlbScale: glb.info.defaultScale,
      seed: 9001,
      variantSeeds: [9001],
      size: 1,
      density: 50,
      detail: 2,
      hueJitter: 0,
      palette: 'forest',
      season: 'summer',
      locks: { size: true, density: true, color: true },
    });

    const baseHalfSpan = Math.max(glb.info.width, glb.info.depth) * 0.5;
    const computedFootprint =
      footprintRadiusOverride ?? Math.max(kind === 'building' ? 2.2 : 0.7, baseHalfSpan * scaleVal);

    return {
      id: allocateId(kind === 'building' ? 'bld' : 'prp'),
      assetId: glb.info.id,
      presetId: glb.info.id,
      presetName: glb.info.name,
      preset,
      islandId: findIslandAtPoint(project, snapped.x, snapped.z),
      layerId: getLayerIdForPlacement('glb', kind),
      kind,
      position: { x: snapped.x, y, z: snapped.z },
      rotation: { x: 0, y: yawRad, z: 0 },
      scale: { x: scaleVal, y: scaleVal, z: scaleVal },
      variantSeed: preset.seed,
      footprintRadius: Number(computedFootprint.toFixed(2)),
    };
  }

  /**
   * Moves selected group keeping relative offsets around the pivot (first selected placement).
   */
  movePlacementsTo(params: {
    project: WorldProject;
    targetIds: readonly string[];
    targetX: number;
    targetZ: number;
    sampler: TerrainSampler;
    alignGround?: boolean;
  }): { nextPlacements: WorldPlacement[]; movedCount: number } {
    const { project, targetIds, targetX, targetZ, sampler } = params;
    const alignGround = params.alignGround ?? this.settings.alignToGround;
    const idSet = new Set(targetIds);
    const pivot = project.placements.find((p) => idSet.has(p.id) && isEditablePlacement(p, project));
    if (!pivot) {
      return { nextPlacements: [...project.placements], movedCount: 0 };
    }

    const snappedPivot = this.snapXZ(targetX, targetZ);
    const dx = snappedPivot.x - pivot.position.x;
    const dz = snappedPivot.z - pivot.position.z;
    let movedCount = 0;

    const nextPlacements = project.placements.map((p) => {
      if (!idSet.has(p.id) || !isEditablePlacement(p, project)) return p;
      const nx = Number((p.position.x + dx).toFixed(3));
      const nz = Number((p.position.z + dz).toFixed(3));
      const ny = alignGround
        ? Number(sampler.getHeightAt(nx, nz).toFixed(3))
        : p.position.y;
      movedCount++;
      return {
        ...p,
        islandId: findIslandAtPoint(project, nx, nz) ?? p.islandId,
        position: { x: nx, y: ny, z: nz },
      };
    });

    return { nextPlacements, movedCount };
  }

  transformPlacements(params: {
    project: WorldProject;
    targetIds: readonly string[];
    sampler: TerrainSampler;
    delta?: {
      x?: number;
      y?: number;
      z?: number;
      yawRad?: number;
      scaleMultiplier?: number;
    };
    absolute?: {
      x?: number;
      y?: number;
      z?: number;
      yawRad?: number;
      scale?: number;
      footprintRadius?: number;
      kind?: WorldPlacement['kind'];
      locked?: boolean;
    };
    alignToGround?: boolean;
  }): WorldPlacement[] {
    const { project, targetIds, sampler, delta, absolute, alignToGround } = params;
    const idSet = new Set(targetIds);
    const editableItems = project.placements.filter((p) => idSet.has(p.id) && isEditablePlacement(p, project));

    // Group pivot for group rotation/scaling when multiple items selected
    let pivotX = 0;
    let pivotZ = 0;
    if (editableItems.length > 0) {
      for (const item of editableItems) {
        pivotX += item.position.x;
        pivotZ += item.position.z;
      }
      pivotX /= editableItems.length;
      pivotZ /= editableItems.length;
    }

    return project.placements.map((p) => {
      if (!idSet.has(p.id)) return p;
      // Allow unlocking even if p.locked was true when explicit absolute.locked === false
      if (absolute?.locked === false && !isLayerLocked(project.layers, p.layerId)) {
        return { ...p, locked: false };
      }
      if (!isEditablePlacement(p, project)) return p;

      let nx = absolute?.x !== undefined ? absolute.x : p.position.x + (delta?.x ?? 0);
      let nz = absolute?.z !== undefined ? absolute.z : p.position.z + (delta?.z ?? 0);
      let ny = absolute?.y !== undefined ? absolute.y : p.position.y + (delta?.y ?? 0);
      let nyaw =
        absolute?.yawRad !== undefined
          ? absolute.yawRad
          : this.snapYaw(p.rotation.y + (delta?.yawRad ?? 0));

      // Orbit group offsets around multi-select center when rotating via delta
      if (editableItems.length > 1 && delta?.yawRad) {
        const ox = nx - pivotX;
        const oz = nz - pivotZ;
        const c = Math.cos(delta.yawRad);
        const s = Math.sin(delta.yawRad);
        nx = pivotX + ox * c - oz * s;
        nz = pivotZ + ox * s + oz * c;
      }

      if (this.settings.snapGrid && (delta?.x || delta?.z || absolute?.x !== undefined || absolute?.z !== undefined)) {
        const sn = this.snapXZ(nx, nz);
        nx = sn.x;
        nz = sn.z;
      }

      if (alignToGround || (this.settings.alignToGround && (delta?.x || delta?.z))) {
        ny = sampler.getHeightAt(nx, nz);
      }

      const nextScaleVal =
        absolute?.scale !== undefined
          ? Math.max(0.2, Math.min(5, absolute.scale))
          : delta?.scaleMultiplier !== undefined
            ? Math.max(0.2, Math.min(5, p.scale.x * delta.scaleMultiplier))
            : p.scale.x;

      const prevScale = Math.max(0.01, p.scale.x);
      let nextFootprint = absolute?.footprintRadius ?? p.footprintRadius;
      if (absolute?.footprintRadius === undefined && p.footprintRadius !== undefined && nextScaleVal !== prevScale) {
        nextFootprint = Number(((p.footprintRadius / prevScale) * nextScaleVal).toFixed(2));
      }

      const nextKind = absolute?.kind ?? p.kind;
      const nextLayerId = p.preset ? getLayerIdForPlacement(p.preset.type, nextKind) : p.layerId;

      return {
        ...p,
        kind: nextKind,
        layerId: nextLayerId,
        ...(absolute?.locked !== undefined ? { locked: absolute.locked } : {}),
        position: {
          x: Number(nx.toFixed(3)),
          y: Number(ny.toFixed(3)),
          z: Number(nz.toFixed(3)),
        },
        rotation: {
          ...p.rotation,
          y: Number(nyaw.toFixed(4)),
        },
        scale: {
          x: Number(nextScaleVal.toFixed(3)),
          y: Number(nextScaleVal.toFixed(3)),
          z: Number(nextScaleVal.toFixed(3)),
        },
        ...(nextFootprint !== undefined ? { footprintRadius: Number(nextFootprint.toFixed(2)) } : {}),
      };
    });
  }

  alignPlacementsToGround(
    project: WorldProject,
    targetIds: readonly string[],
    sampler: TerrainSampler,
  ): WorldPlacement[] {
    return this.transformPlacements({
      project,
      targetIds,
      sampler,
      alignToGround: true,
    });
  }

  duplicateSelected(params: {
    project: WorldProject;
    targetIds: readonly string[];
    sampler: TerrainSampler;
    allocateId: (prefix: string) => string;
    offset?: { x: number; z: number };
  }): { nextPlacements: WorldPlacement[]; createdIds: string[] } {
    const { project, targetIds, sampler, allocateId, offset = { x: 3.0, z: 2.5 } } = params;
    const idSet = new Set(targetIds);
    const created: WorldPlacement[] = [];
    const createdIds: string[] = [];

    for (const src of project.placements) {
      if (!idSet.has(src.id)) continue;
      if (isLayerLocked(project.layers, src.layerId)) continue;
      const nx = Number((src.position.x + offset.x).toFixed(3));
      const nz = Number((src.position.z + offset.z).toFixed(3));
      const ny = Number(sampler.getHeightAt(nx, nz).toFixed(3));
      const newId = allocateId(src.kind === 'building' ? 'bld' : src.kind === 'prop' ? 'prp' : 'pl');
      createdIds.push(newId);
      created.push({
        ...(JSON.parse(JSON.stringify(src)) as WorldPlacement),
        id: newId,
        locked: false,
        position: { x: nx, y: ny, z: nz },
      });
    }

    return {
      nextPlacements: [...project.placements, ...created],
      createdIds,
    };
  }

  deleteSelected(
    project: WorldProject,
    targetIds: readonly string[],
  ): { nextPlacements: WorldPlacement[]; deletedCount: number; skippedLocked: number } {
    const idSet = new Set(targetIds);
    const nextPlacements: WorldPlacement[] = [];
    let deletedCount = 0;
    let skippedLocked = 0;

    for (const p of project.placements) {
      if (!idSet.has(p.id)) {
        nextPlacements.push(p);
        continue;
      }
      if (!isEditablePlacement(p, project)) {
        skippedLocked++;
        nextPlacements.push(p);
        continue;
      }
      deletedCount++;
    }

    return { nextPlacements, deletedCount, skippedLocked };
  }

  syncGizmo(placements: readonly WorldPlacement[], activeModeWorld: boolean): void {
    while (this.multiRingsGroup.children.length > 0) {
      const ch = this.multiRingsGroup.children.pop() as THREE.Mesh;
      ch.geometry?.dispose();
      (ch.material as THREE.Material)?.dispose();
    }

    if (!activeModeWorld || this.selectedIds.length === 0) {
      this.gizmoGroup.visible = false;
      return;
    }

    const selected = placements.filter((p) => this.selectedIds.includes(p.id));
    if (selected.length === 0) {
      this.gizmoGroup.visible = false;
      return;
    }

    const primary = selected[0];
    this.gizmoGroup.visible = true;
    const baseRadius =
      primary.footprintRadius ??
      (primary.kind === 'building' ? 3.0 : primary.preset?.type === 'tree' ? 1.8 : 1.0);

    this.primaryRing.position.set(primary.position.x, primary.position.y + 0.14, primary.position.z);
    this.primaryRing.scale.setScalar(Math.max(1.0, baseRadius * 0.85));

    if (primary.footprintRadius && primary.footprintRadius > 0.2) {
      this.footprintRing.visible = true;
      this.footprintRing.position.set(primary.position.x, primary.position.y + 0.12, primary.position.z);
      this.footprintRing.scale.setScalar(primary.footprintRadius);
    } else {
      this.footprintRing.visible = false;
    }

    this.axisHelper.position.set(primary.position.x, primary.position.y + 0.18, primary.position.z);
    this.axisHelper.rotation.set(primary.rotation.x, primary.rotation.y, primary.rotation.z, 'YXZ');

    for (let i = 1; i < selected.length; i++) {
      const s = selected[i];
      const rad = s.footprintRadius ?? 1.25;
      const g = new THREE.RingGeometry(0.84, 1.0, 28);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.MeshBasicMaterial({
        color: '#a8d47b',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(g, m);
      ring.position.set(s.position.x, s.position.y + 0.14, s.position.z);
      ring.scale.setScalar(Math.max(0.85, rad));
      ring.userData.excludeFromExport = true;
      this.multiRingsGroup.add(ring);
    }
  }

  dispose(): void {
    while (this.multiRingsGroup.children.length > 0) {
      const ch = this.multiRingsGroup.children.pop() as THREE.Mesh;
      ch.geometry?.dispose();
      (ch.material as THREE.Material)?.dispose();
    }
    this.primaryRing.geometry.dispose();
    (this.primaryRing.material as THREE.Material).dispose();
    this.footprintRing.geometry.dispose();
    (this.footprintRing.material as THREE.Material).dispose();
    this.axisHelper.dispose();
  }
}
