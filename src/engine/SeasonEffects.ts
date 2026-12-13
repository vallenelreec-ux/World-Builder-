import * as THREE from 'three';
import { bendGeo } from '../core/GeometryUtils';
import { LEAF_PALETTES, MaterialManager } from '../core/MaterialManager';
import { createRng } from '../core/SeededRandom';
import type { AssetType, SeasonId } from '../types/lab';

export const SEASON_ATMOSPHERE: Record<SeasonId, { bg: string; ground: string }> = {
  spring: { bg: '#bfdcc8', ground: '#7fa56b' },
  summer: { bg: '#b8d4c0', ground: '#73866a' },
  autumn: { bg: '#dccaa6', ground: '#8a7a52' },
  winter: { bg: '#d5e0e8', ground: '#eef3f6' },
  undead: { bg: '#4a5258', ground: '#40443d' },
};

interface FallingLeaf {
  x: number;
  y: number;
  z: number;
  v: number;
  ph: number;
  sp: number;
  s: number;
}

export class SeasonEffects {
  private fallingLeaves: THREE.InstancedMesh;
  private snowPoints: THREE.Points;
  private leaves: FallingLeaf[];
  private dummy = new THREE.Object3D();
  private lastTime = 0;
  private snowTop = 10;
  private particleMode: 'snow' | 'ash' = 'snow';
  private currentType: AssetType = 'tree';
  private currentSize = 1;
  private currentScale = 1;

  constructor(scene: THREE.Scene, mats: MaterialManager) {
    const r = createRng(99173);
    const leafGeo = bendGeo(0.3, 0.5, 0.09);
    const leafMat = new THREE.MeshStandardMaterial({
      map: mats.getLeafTexture(),
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.8,
    });
    this.fallingLeaves = new THREE.InstancedMesh(leafGeo, leafMat, 140);
    this.fallingLeaves.frustumCulled = false;
    this.fallingLeaves.visible = false;
    scene.add(this.fallingLeaves);

    this.leaves = Array.from({ length: 140 }, () => ({
      x: 0,
      y: 0,
      z: 0,
      v: 0,
      ph: r() * 6,
      sp: 1 + r() * 2,
      s: 0.5 + r() * 0.6,
    }));

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(2100), 3));
    const snowMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.07,
      map: mats.getSnowTexture(),
      alphaTest: 0.3,
      transparent: true,
      depthWrite: false,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    scene.add(this.snowPoints);
  }

  private getExtents(): { top: number; rad: number } {
    const base =
      this.currentType === 'tree'
        ? [9, 5]
        : this.currentType === 'bush' || this.currentType === 'rock'
          ? [2.2, 1.8]
          : [1.4, 1.1];
    return {
      top: base[0] * this.currentSize,
      rad: base[1] * this.currentSize * this.currentScale,
    };
  }

  private resetLeaf(p: FallingLeaf, top: number, rad: number, init: boolean, r: () => number): void {
    const a = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * rad;
    p.x = Math.cos(a) * rr;
    p.z = Math.sin(a) * rr;
    p.y = init ? r() * top : top;
    p.v = 0.25 + r() * 0.35;
  }

  configure(params: {
    season: SeasonId;
    type: AssetType;
    size: number;
    spreadScale: number;
    scene: THREE.Scene;
    groundMat: THREE.MeshStandardMaterial;
  }): void {
    this.currentType = params.type;
    this.currentSize = params.size;
    this.currentScale = Math.max(1, params.spreadScale);

    const atm = SEASON_ATMOSPHERE[params.season];
    (params.scene.background as THREE.Color).set(atm.bg);
    if (params.scene.fog) params.scene.fog.color.set(atm.bg);
    if (!params.groundMat.map) {
      params.groundMat.color.set(atm.ground);
    }

    this.fallingLeaves.visible = params.season === 'autumn' && (params.type === 'tree' || params.type === 'bush');
    this.particleMode = params.season === 'undead' ? 'ash' : 'snow';
    this.snowPoints.visible = params.season === 'winter' || params.season === 'undead';
    const snowMat = this.snowPoints.material as THREE.PointsMaterial;
    if (this.particleMode === 'ash') {
      snowMat.color.set('#b7ccc3');
      snowMat.size = 0.055;
      snowMat.opacity = 0.72;
    } else {
      snowMat.color.set('#ffffff');
      snowMat.size = 0.07;
      snowMat.opacity = 1;
    }

    const e = this.getExtents();
    const r = createRng(44119);
    const col = new THREE.Color();

    this.leaves.forEach((p, i) => {
      this.resetLeaf(p, e.top, e.rad, true, r);
      this.fallingLeaves.setColorAt(i, col.set(LEAF_PALETTES.autumn[i % 5]).multiplyScalar(0.8 + r() * 0.4));
    });
    if (this.fallingLeaves.instanceColor) this.fallingLeaves.instanceColor.needsUpdate = true;

    const attr = this.snowPoints.geometry.attributes.position as THREE.BufferAttribute;
    const k = e.rad * 1.5;
    for (let i = 0; i < attr.count; i++) {
      attr.setXYZ(i, (r() - 0.5) * k * 2, r() * (e.top + 1), (r() - 0.5) * k * 2);
    }
    attr.needsUpdate = true;
    this.snowTop = e.top + 1;
  }

  step(t: number, windEnabled: boolean): void {
    const dt = Math.min(0.05, Math.max(0, t - this.lastTime));
    this.lastTime = t;
    const wk = windEnabled ? 1 : 0.3;

    if (this.fallingLeaves.visible) {
      const e = this.getExtents();
      const r = createRng(((t * 1000) | 0) + 17);
      for (let i = 0; i < this.leaves.length; i++) {
        const p = this.leaves[i];
        p.y -= p.v * dt;
        p.x += Math.sin(t * p.sp + p.ph) * 0.25 * dt * wk;
        p.z += Math.cos(t * p.sp * 0.8 + p.ph) * 0.2 * dt * wk;
        if (p.y < 0) this.resetLeaf(p, e.top, e.rad, false, r);
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(t * p.sp + p.ph, t * 0.7 * p.sp, t * 0.5 + p.ph);
        this.dummy.scale.setScalar(p.s * 0.7 * this.currentSize);
        this.dummy.updateMatrix();
        this.fallingLeaves.setMatrixAt(i, this.dummy.matrix);
      }
      this.fallingLeaves.instanceMatrix.needsUpdate = true;
    }

    if (this.snowPoints.visible) {
      const attr = this.snowPoints.geometry.attributes.position as THREE.BufferAttribute;
      if (this.particleMode === 'ash') {
        for (let i = 0; i < attr.count; i++) {
          let y = attr.getY(i) + (0.16 + (i % 5) * 0.05) * dt;
          if (y > this.snowTop) y = 0.05;
          attr.setXYZ(
            i,
            attr.getX(i) + Math.sin(t * 0.6 + i) * 0.12 * dt * wk,
            y,
            attr.getZ(i) + Math.cos(t * 0.5 + i * 0.7) * 0.08 * dt * wk,
          );
        }
      } else {
        for (let i = 0; i < attr.count; i++) {
          let y = attr.getY(i) - (0.4 + (i % 5) * 0.12) * dt;
          if (y < 0) y = this.snowTop;
          attr.setXYZ(i, attr.getX(i) + Math.sin(t * 0.8 + i) * 0.15 * dt * wk, y, attr.getZ(i));
        }
      }
      attr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.fallingLeaves.geometry.dispose();
    (this.fallingLeaves.material as THREE.Material).dispose();
    this.snowPoints.geometry.dispose();
    (this.snowPoints.material as THREE.Material).dispose();
  }
}
