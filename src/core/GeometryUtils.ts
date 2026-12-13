import * as THREE from 'three';

export const UP = new THREE.Vector3(0, 1, 0);
export const XA = new THREE.Vector3(1, 0, 0);

export interface InstanceItem {
  p: THREE.Vector3;
  q?: THREE.Quaternion;
  s?: THREE.Vector3;
  color?: THREE.Color | string;
}

export function bendGeo(w: number, h: number, tip: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h, 1, 3);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / h;
    p.setZ(i, y * y * tip - Math.abs(p.getX(i)) * 0.25);
  }
  g.computeVertexNormals();
  return g;
}

export function orient(d: THREE.Vector3, up?: THREE.Vector3): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
  if (!up) return q;
  const z = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const w = up.clone().addScaledVector(d, -up.dot(d));
  if (w.lengthSq() < 1e-6) return q;
  w.normalize();
  const cross = new THREE.Vector3().crossVectors(z, w);
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(d.dot(cross), z.dot(w))));
}

/**
 * Merges organic tapered branch/trunk/root tubes into a single indexed BufferGeometry.
 */
export class SkelBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private indices: number[] = [];

  tube(pts: THREE.Vector3[], rads: number[], nr: number): void {
    const n = pts.length;
    if (n < 2) return;
    const t = pts[1].clone().sub(pts[0]).normalize();
    const nn = new THREE.Vector3().crossVectors(t, Math.abs(t.y) < 0.99 ? UP : XA).normalize();
    const bb = new THREE.Vector3().crossVectors(t, nn);
    const base = this.positions.length / 3;
    const ph = Math.abs(Math.sin(pts[0].x * 12.9898 + pts[0].y * 78.233 + pts[0].z * 37.719)) * 6;
    const ur = Math.max(1, Math.round(rads[0] * 6));
    let len = 0;

    for (let i = 0; i < n; i++) {
      if (i > 0) {
        len += pts[i].distanceTo(pts[i - 1]);
        const t2 = pts[Math.min(i + 1, n - 1)].clone().sub(pts[i - 1]).normalize();
        const ax = new THREE.Vector3().crossVectors(t, t2);
        if (ax.lengthSq() > 1e-9) {
          nn.applyAxisAngle(ax.normalize(), Math.acos(THREE.MathUtils.clamp(t.dot(t2), -1, 1)));
        }
        t.copy(t2);
        bb.crossVectors(t, nn);
      }

      for (let j = 0; j <= nr; j++) {
        const a = (j / nr) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const x = nn.x * c + bb.x * s;
        const y = nn.y * c + bb.y * s;
        const z = nn.z * c + bb.z * s;
        const q = rads[i] * (1 + 0.07 * Math.sin(a * 5 + ph + i * 0.6) + 0.05 * Math.sin(a * 3 + len * 3));
        this.positions.push(pts[i].x + x * q, pts[i].y + y * q, pts[i].z + z * q);
        this.normals.push(x, y, z);
        this.uvs.push((j / nr) * ur, len * 1.2);
      }
    }

    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < nr; j++) {
        const a = base + i * (nr + 1) + j;
        const b = a + nr + 1;
        this.indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  buildGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setIndex(this.indices);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

export function addMeshToParent(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  parent: THREE.Object3D,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addInstancedToParent(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  items: InstanceItem[],
  parent: THREE.Object3D,
): THREE.InstancedMesh | null {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.copy(it.p);
    if (it.q) dummy.quaternion.copy(it.q);
    else dummy.quaternion.identity();
    if (it.s) dummy.scale.copy(it.s);
    else dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color) {
      col.set(it.color);
      mesh.setColorAt(i, col);
    }
  }

  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function computeTriCount(objects: THREE.Object3D[]): number {
  let total = 0;
  for (const o of objects) {
    if (!o.visible) continue;
    if ((o as THREE.LOD).isLOD) {
      const lod = o as THREE.LOD;
      const lv = lod.levels[lod.getCurrentLevel()];
      if (lv) total += computeTriCount([lv.object]);
      continue;
    }
    if ((o as THREE.Group).isGroup && !(o as THREE.Mesh).isMesh) {
      total += computeTriCount(o.children);
      continue;
    }
    if (!(o as THREE.Mesh).isMesh) continue;
    const mesh = o as THREE.Mesh;
    const g = mesh.geometry;
    let tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
      tris *= (mesh as THREE.InstancedMesh).count;
    }
    total += tris;
  }
  return Math.round(total);
}

export function computeBoundsDimensions(objects: THREE.Object3D[]): {
  width: number;
  height: number;
  depth: number;
} {
  const box = new THREE.Box3();
  const itemBox = new THREE.Box3();
  for (const obj of objects) {
    if (!obj.visible) continue;
    itemBox.setFromObject(obj);
    if (!itemBox.isEmpty()) {
      box.union(itemBox);
    }
  }
  if (box.isEmpty()) {
    return { width: 0, height: 0, depth: 0 };
  }
  const size = new THREE.Vector3();
  box.getSize(size);
  return {
    width: Number(size.x.toFixed(2)),
    height: Number(size.y.toFixed(2)),
    depth: Number(size.z.toFixed(2)),
  };
}

export function formatCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}
