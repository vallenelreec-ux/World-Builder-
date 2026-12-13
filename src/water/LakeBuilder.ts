import * as THREE from 'three';
import type { WindUniforms } from '../core/MaterialManager';
import type { SeasonId } from '../types/lab';
import type { LakeDefinition } from '../types/world';

const SEASON_LAKE_COLORS: Record<SeasonId, { mountain: string; coastal: string }> = {
  summer: { mountain: '#226f82', coastal: '#2d8b99' },
  spring: { mountain: '#2b7d8e', coastal: '#3899a6' },
  autumn: { mountain: '#256070', coastal: '#2d7282' },
  winter: { mountain: '#396278', coastal: '#4a778d' },
  undead: { mountain: '#223a3d', coastal: '#2b474a' },
};

export class LakeBuilder {
  public readonly group = new THREE.Group();
  private meshMap = new Map<string, THREE.Mesh>();
  private mountainMat: THREE.MeshStandardMaterial;
  private coastalMat: THREE.MeshStandardMaterial;

  constructor(season: SeasonId = 'summer', windUniforms?: WindUniforms) {
    this.group.name = 'WorldLakes';
    const colors = SEASON_LAKE_COLORS[season];
    this.mountainMat = this.makeMaterial(colors.mountain, 0.91, windUniforms);
    this.coastalMat = this.makeMaterial(colors.coastal, 0.85, windUniforms);
  }

  private makeMaterial(
    colorHex: string,
    opacity: number,
    windUniforms?: WindUniforms,
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.14,
      metalness: 0.08,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
    });
    if (windUniforms) {
      mat.customProgramCacheKey = () => 'world-lake-water-v1';
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uT = windUniforms.t;
        shader.uniforms.uOn = windUniforms.on;
        shader.vertexShader =
          'uniform float uT;\nuniform float uOn;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
{
  float amp = mix(0.01, 0.03, uOn);
  transformed.y += sin(transformed.x * 0.24 + uT * 1.1) * amp
                 + cos(transformed.z * 0.21 + uT * 0.85) * amp;
}`,
          );
      };
    }
    return mat;
  }

  setSeason(season: SeasonId): void {
    const colors = SEASON_LAKE_COLORS[season];
    this.mountainMat.color.set(colors.mountain);
    this.coastalMat.color.set(colors.coastal);
  }

  getLakeMeshCount(): number {
    return this.meshMap.size;
  }

  getLakeMesh(lakeId: string): THREE.Mesh | null {
    return this.meshMap.get(lakeId) ?? null;
  }

  sync(lakes: readonly LakeDefinition[]): void {
    const activeIds = new Set(lakes.map((l) => l.id));

    for (const [id, mesh] of this.meshMap.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(mesh);
        mesh.geometry.dispose();
        this.meshMap.delete(id);
      }
    }

    for (const lake of lakes) {
      if (lake.boundary.length < 3) {
        const old = this.meshMap.get(lake.id);
        if (old) {
          this.group.remove(old);
          old.geometry.dispose();
          this.meshMap.delete(lake.id);
        }
        continue;
      }

      const geo = this.buildLakeGeometry(lake);
      const targetMat = lake.kind === 'coastal' ? this.coastalMat : this.mountainMat;
      const existing = this.meshMap.get(lake.id);
      if (existing) {
        existing.geometry.dispose();
        existing.geometry = geo;
        existing.material = targetMat;
        existing.name = `Lake_${lake.id}`;
      } else {
        const mesh = new THREE.Mesh(geo, targetMat);
        mesh.name = `Lake_${lake.id}`;
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.group.add(mesh);
        this.meshMap.set(lake.id, mesh);
      }
    }
  }

  private buildLakeGeometry(lake: LakeDefinition): THREE.BufferGeometry {
    // Expand boundary slightly outward (+0.35m around centroid) so edge tucks cleanly into lake bank
    let cx = 0;
    let cz = 0;
    for (const pt of lake.boundary) {
      cx += pt.x;
      cz += pt.z;
    }
    cx /= lake.boundary.length;
    cz /= lake.boundary.length;

    const contour2D = lake.boundary.map((pt) => {
      const dx = pt.x - cx;
      const dz = pt.z - cz;
      const len = Math.hypot(dx, dz) || 1;
      return new THREE.Vector2(pt.x + (dx / len) * 0.35, pt.z + (dz / len) * 0.35);
    });

    const faces = THREE.ShapeUtils.triangulateShape(contour2D, []);
    const vertCount = contour2D.length;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);

    for (let i = 0; i < vertCount; i++) {
      const p = contour2D[i];
      positions[i * 3] = p.x;
      positions[i * 3 + 1] = lake.waterLevel;
      positions[i * 3 + 2] = p.y;

      normals[i * 3] = 0;
      normals[i * 3 + 1] = 1;
      normals[i * 3 + 2] = 0;

      uvs[i * 2] = (p.x - cx) * 0.08 + 0.5;
      uvs[i * 2 + 1] = (p.y - cz) * 0.08 + 0.5;
    }

    const indices = new Uint16Array(faces.length * 3);
    let ptr = 0;
    for (const tri of faces) {
      // Ensure top-facing (+Y) winding on XZ plane (triangulateShape produces CCW on XY, which maps to -Y on XZ)
      indices[ptr++] = tri[0];
      indices[ptr++] = tri[2];
      indices[ptr++] = tri[1];
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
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
    this.mountainMat.dispose();
    this.coastalMat.dispose();
  }
}
