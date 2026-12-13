import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCleanExportMaterial } from '../core/MaterialManager';
import { zipStore } from '../core/ZipArchive';

export { zipStore };

export interface BakedExport {
  group: THREE.Group;
  cleanup: () => void;
}

export function bakeGroupForExport(
  root: THREE.Group,
  exportName: string,
  selectedVariantIndex = -1,
  totalVariants = 1,
): BakedExport {
  const onlySelected = selectedVariantIndex >= 0 && totalVariants > 1;
  const group = new THREE.Group();
  group.name = exportName;

  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMatrix = new THREE.Matrix4();
  const m4 = new THREE.Matrix4();
  const instMatrix = new THREE.Matrix4();
  const col = new THREE.Color();

  const processNode = (node: THREE.Object3D, topLevelObj: THREE.Object3D): void => {
    if (!node.visible) return;
    if (node.userData.excludeFromExport) return;

    if ((node as THREE.LOD).isLOD) {
      const lod = node as THREE.LOD;
      const highest = lod.levels[0]?.object;
      if (highest) processNode(highest, topLevelObj);
      return;
    }

    if ((node as THREE.InstancedMesh).isInstancedMesh) {
      const inst = node as THREE.InstancedMesh;
      const expanded: THREE.BufferGeometry[] = [];
      relMatrix.multiplyMatrices(rootInverse, inst.matrixWorld);

      for (let i = 0; i < inst.count; i++) {
        const ge = inst.geometry.clone();
        inst.getMatrixAt(i, m4);
        if (onlySelected) {
          ge.applyMatrix4(m4);
        } else {
          instMatrix.multiplyMatrices(relMatrix, m4);
          ge.applyMatrix4(instMatrix);
        }
        if (inst.instanceColor) inst.getColorAt(i, col);
        else col.set('#ffffff');

        const vertCount = ge.attributes.position.count;
        const colors = new Float32Array(vertCount * 3);
        for (let k = 0; k < vertCount; k++) {
          colors[k * 3] = col.r;
          colors[k * 3 + 1] = col.g;
          colors[k * 3 + 2] = col.b;
        }
        ge.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        expanded.push(ge);
      }

      if (!expanded.length) return;
      const merged = mergeGeometries(expanded);
      expanded.forEach((ge) => ge.dispose());
      if (!merged) return;

      const cleanMat = createCleanExportMaterial(inst.material as THREE.MeshStandardMaterial, true);
      tempGeos.push(merged);
      tempMats.push(cleanMat);

      const mesh = new THREE.Mesh(merged, cleanMat);
      group.add(mesh);
      return;
    }

    if ((node as THREE.Mesh).isMesh) {
      const srcMesh = node as THREE.Mesh;
      const makeSafeMat = (m: THREE.Material): THREE.Material => {
        const std = m as THREE.MeshStandardMaterial;
        const clean =
          std && (std.isMeshStandardMaterial || (std as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial)
            ? createCleanExportMaterial(std, false)
            : m.clone();
        tempMats.push(clean);
        return clean;
      };
      const exportMat = Array.isArray(srcMesh.material)
        ? srcMesh.material.map(makeSafeMat)
        : makeSafeMat(srcMesh.material);

      if (onlySelected) {
        const mesh = new THREE.Mesh(srcMesh.geometry, exportMat);
        group.add(mesh);
      } else {
        relMatrix.multiplyMatrices(rootInverse, srcMesh.matrixWorld);
        const clonedGeo = srcMesh.geometry.clone();
        clonedGeo.applyMatrix4(relMatrix);
        tempGeos.push(clonedGeo);
        const mesh = new THREE.Mesh(clonedGeo, exportMat);
        group.add(mesh);
      }
      return;
    }

    for (const child of node.children) {
      processNode(child, topLevelObj);
    }
  };

  for (const obj of root.children) {
    if (!obj.visible) continue;
    if (onlySelected && obj.userData.v !== selectedVariantIndex) continue;
    processNode(obj, obj);
  }

  return {
    group,
    cleanup: () => {
      tempGeos.forEach((g) => g.dispose());
      tempMats.forEach((m) => m.dispose());
    },
  };
}

export async function exportGroupToGlbBuffer(
  root: THREE.Group,
  exportName: string,
  selectedVariantIndex = -1,
  totalVariants = 1,
): Promise<ArrayBuffer> {
  const baked = bakeGroupForExport(root, exportName, selectedVariantIndex, totalVariants);
  if (!baked.group.children.length) {
    baked.cleanup();
    throw new Error('No visible geometry to export.');
  }

  try {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(baked.group, { binary: true });
    if (!(result instanceof ArrayBuffer)) {
      throw new Error('GLTFExporter did not return binary GLB data.');
    }
    return result;
  } finally {
    baked.cleanup();
  }
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  saveBlob(blob, filename);
}
