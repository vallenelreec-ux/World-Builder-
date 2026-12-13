import * as THREE from 'three';

/**
 * Live inventory of GPU-backed resources currently held by the shared pools.
 * Used by the Phase 11 cache-aware memory lifecycle auditor.
 */
export interface ResourceInventory {
  geometries: number;
  materials: number;
  textures: number;
  total: number;
}

export class ResourceManager {
  private sharedTextures = new Set<THREE.Texture>();
  private sharedGeometries = new Set<THREE.BufferGeometry>();
  private sharedMaterials = new Set<THREE.Material>();

  registerSharedTexture<T extends THREE.Texture>(tex: T): T {
    this.sharedTextures.add(tex);
    return tex;
  }

  registerSharedGeometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.sharedGeometries.add(geo);
    return geo;
  }

  registerSharedMaterial<T extends THREE.Material>(mat: T): T {
    this.sharedMaterials.add(mat);
    return mat;
  }

  /**
   * Safely disposes all non-shared geometries and materials inside an Object3D tree.
   * Deduplicates via Sets so shared instances (e.g. Forest LOD templates) are disposed exactly once.
   */
  disposeObjectTree(target: THREE.Object3D): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();

    target.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.geometry && !this.sharedGeometries.has(mesh.geometry)) {
        geos.add(mesh.geometry);
      }
      if (mesh.material) {
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of list) {
          if (m && !this.sharedMaterials.has(m)) {
            mats.add(m);
          }
        }
      }
    });

    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
  }

  /**
   * Clears all children from a parent group and disposes all owned GPU geometries & materials.
   */
  clearGroup(group: THREE.Group): void {
    this.disposeObjectTree(group);
    while (group.children.length > 0) {
      group.remove(group.children[group.children.length - 1]);
    }
  }

  /**
   * Reports how many shared GPU resources the manager still owns.
   * Cheap (Map/Set size), safe to call every frame or after every lifecycle stage.
   */
  getInventory(): ResourceInventory {
    const geometries = this.sharedGeometries.size;
    const materials = this.sharedMaterials.size;
    const textures = this.sharedTextures.size;
    return { geometries, materials, textures, total: geometries + materials + textures };
  }

  /**
   * Disposes all shared textures, geometries, and materials when tearing down the lab.
   * Returns the inventory that was released so teardown can be verified against `0`.
   */
  disposeAll(): ResourceInventory {
    const released = this.getInventory();
    this.sharedGeometries.forEach((g) => g.dispose());
    this.sharedMaterials.forEach((m) => m.dispose());
    this.sharedTextures.forEach((t) => t.dispose());
    this.sharedGeometries.clear();
    this.sharedMaterials.clear();
    this.sharedTextures.clear();
    return released;
  }
}
