import * as THREE from 'three';
import type { WindUniforms } from '../core/MaterialManager';
import type { SeasonId } from '../types/lab';
import type { RiverCarveProfile } from './RiverCarver';

const SEASON_RIVER_COLORS: Record<SeasonId, string> = {
  summer: '#2b8899',
  spring: '#3699a6',
  autumn: '#2d7282',
  winter: '#46748a',
  undead: '#29484b',
};

export class RiverMeshBuilder {
  public readonly group = new THREE.Group();
  private meshMap = new Map<string, THREE.Mesh>();
  private material: THREE.MeshStandardMaterial;

  constructor(season: SeasonId = 'summer', windUniforms?: WindUniforms) {
    this.group.name = 'WorldRivers';
    this.material = new THREE.MeshStandardMaterial({
      color: SEASON_RIVER_COLORS[season],
      roughness: 0.14,
      metalness: 0.1,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    if (windUniforms) {
      this.material.customProgramCacheKey = () => 'world-river-flow-v1';
      this.material.onBeforeCompile = (shader) => {
        shader.uniforms.uT = windUniforms.t;
        shader.uniforms.uOn = windUniforms.on;
        shader.vertexShader =
          'uniform float uT;\nuniform float uOn;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
{
  float amp = mix(0.015, 0.04, uOn);
  transformed.y += sin(uv.y * 2.4 - uT * 2.1 + uv.x * 3.14) * amp;
}`,
          );
      };
    }
  }

  setSeason(season: SeasonId): void {
    this.material.color.set(SEASON_RIVER_COLORS[season]);
  }

  getRiverMeshCount(): number {
    return this.meshMap.size;
  }

  getRiverMesh(riverId: string): THREE.Mesh | null {
    return this.meshMap.get(riverId) ?? null;
  }

  sync(profiles: readonly RiverCarveProfile[]): void {
    const activeIds = new Set(profiles.map((p) => p.riverId));

    for (const [id, mesh] of this.meshMap.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        this.meshMap.delete(id);
      }
    }

    for (const profile of profiles) {
      if (profile.samples.length < 2) {
        const old = this.meshMap.get(profile.riverId);
        if (old) {
          this.group.remove(old);
          old.geometry.dispose();
          this.meshMap.delete(profile.riverId);
        }
        continue;
      }

      const geo = this.buildProfileGeometry(profile);
      const existing = this.meshMap.get(profile.riverId);
      if (existing) {
        existing.geometry.dispose();
        existing.geometry = geo;
        existing.name = `River_${profile.riverId}`;
      } else {
        const mesh = new THREE.Mesh(geo, this.material);
        mesh.name = `River_${profile.riverId}`;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.group.add(mesh);
        this.meshMap.set(profile.riverId, mesh);
      }
    }
  }

  private buildProfileGeometry(profile: RiverCarveProfile): THREE.BufferGeometry {
    const samples = profile.samples;
    const count = samples.length;
    // Extend slightly (+10%) past effectiveHalfWidth so edges tuck under bank walls with 0 gap
    const stripHalfWidth = profile.dimensions.effectiveHalfWidth * 1.1;

    const positions = new Float32Array(count * 2 * 3);
    const normals = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);

    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const lx = s.x - s.nx * stripHalfWidth;
      const lz = s.z - s.nz * stripHalfWidth;
      const rx = s.x + s.nx * stripHalfWidth;
      const rz = s.z + s.nz * stripHalfWidth;
      const y = s.waterSurfaceY;

      const li = i * 2;
      const ri = li + 1;

      positions[li * 3] = lx;
      positions[li * 3 + 1] = y;
      positions[li * 3 + 2] = lz;

      positions[ri * 3] = rx;
      positions[ri * 3 + 1] = y;
      positions[ri * 3 + 2] = rz;

      normals[li * 3] = 0;
      normals[li * 3 + 1] = 1;
      normals[li * 3 + 2] = 0;

      normals[ri * 3] = 0;
      normals[ri * 3 + 1] = 1;
      normals[ri * 3 + 2] = 0;

      const vCoord = s.distanceAlong * Math.max(0.25, profile.flowSpeed) * 0.25;
      uvs[li * 2] = 0;
      uvs[li * 2 + 1] = vCoord;
      uvs[ri * 2] = 1;
      uvs[ri * 2 + 1] = vCoord;
    }

    const triCount = (count - 1) * 2;
    const IndexArray = count * 2 > 65535 ? Uint32Array : Uint16Array;
    const indices = new IndexArray(triCount * 3);
    let ptr = 0;
    for (let i = 0; i < count - 1; i++) {
      const l0 = i * 2;
      const r0 = l0 + 1;
      const l1 = (i + 1) * 2;
      const r1 = l1 + 1;

      indices[ptr++] = l0;
      indices[ptr++] = l1;
      indices[ptr++] = r0;

      indices[ptr++] = r0;
      indices[ptr++] = l1;
      indices[ptr++] = r1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  dispose(): void {
    for (const mesh of this.meshMap.values()) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.meshMap.clear();
    this.material.dispose();
  }
}
