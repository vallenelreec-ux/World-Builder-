import * as THREE from 'three';
import { createPresetPayload } from '../core/PresetStorage';
import type { AssetPreset } from '../types/lab';

export interface ProceduralObjectTemplateSpec {
  id: string;
  name: string;
  kind: 'building' | 'prop';
  defaultFootprintRadius: number;
  preset: AssetPreset;
}

function makeObjectPreset(seed: number, customGlbId: string, customGlbName: string): AssetPreset {
  return createPresetPayload({
    type: 'glb',
    species: 'oak',
    customGlbId,
    customGlbName,
    customGlbScale: 1,
    seed,
    variantSeeds: [seed],
    size: 1,
    density: 50,
    detail: 2,
    hueJitter: 0,
    palette: 'forest',
    season: 'summer',
    locks: { size: true, density: true, color: true },
  });
}

export const BUILTIN_OBJECT_TEMPLATES: readonly ProceduralObjectTemplateSpec[] = [
  {
    id: 'builtin-cabin',
    name: 'Timber Cabin',
    kind: 'building',
    defaultFootprintRadius: 3.4,
    preset: makeObjectPreset(9101, 'builtin:cabin', 'Timber Cabin'),
  },
  {
    id: 'builtin-tower',
    name: 'Stone Watchtower',
    kind: 'building',
    defaultFootprintRadius: 2.9,
    preset: makeObjectPreset(9102, 'builtin:tower', 'Stone Watchtower'),
  },
  {
    id: 'builtin-shrine',
    name: 'Waystone Shrine',
    kind: 'building',
    defaultFootprintRadius: 2.3,
    preset: makeObjectPreset(9103, 'builtin:shrine', 'Waystone Shrine'),
  },
  {
    id: 'builtin-crate',
    name: 'Supply Crates',
    kind: 'prop',
    defaultFootprintRadius: 0.7,
    preset: makeObjectPreset(9201, 'builtin:crate', 'Supply Crates'),
  },
  {
    id: 'builtin-lantern',
    name: 'Trail Lantern',
    kind: 'prop',
    defaultFootprintRadius: 0.5,
    preset: makeObjectPreset(9202, 'builtin:lantern', 'Trail Lantern'),
  },
  {
    id: 'builtin-barrel',
    name: 'Oak Barrel',
    kind: 'prop',
    defaultFootprintRadius: 0.55,
    preset: makeObjectPreset(9203, 'builtin:barrel', 'Oak Barrel'),
  },
];

export function isBuiltinObjectGlbId(customGlbId?: string): boolean {
  return typeof customGlbId === 'string' && customGlbId.startsWith('builtin:');
}

export function buildBuiltinObjectGroup(customGlbId: string): THREE.Group {
  const g = new THREE.Group();
  const key = customGlbId.replace(/^builtin:/, '');

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#7a7e82', roughness: 0.9 });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: '#55595e', roughness: 0.92 });
  const timberMat = new THREE.MeshStandardMaterial({ color: '#7a5436', roughness: 0.84 });
  const plasterMat = new THREE.MeshStandardMaterial({ color: '#dfd6c1', roughness: 0.88 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#6b382d', roughness: 0.82 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: '#394652', roughness: 0.78 });
  const ironMat = new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.55, metalness: 0.6 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#ffe399',
    emissive: '#ffaa33',
    emissiveIntensity: 0.85,
    roughness: 0.4,
  });

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rotY = 0,
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  if (key === 'cabin') {
    // Stone plinth
    addBox(4.4, 0.55, 3.6, 0, 0.275, 0, stoneMat);
    // Main walls
    addBox(3.9, 2.3, 3.1, 0, 1.7, 0, plasterMat);
    // Corner timber beams
    for (const sx of [-1.95, 1.95]) {
      for (const sz of [-1.55, 1.55]) {
        addBox(0.24, 2.35, 0.24, sx, 1.72, sz, timberMat);
      }
    }
    // Door + warm windows
    addBox(0.85, 1.55, 0.14, 0, 1.32, 1.56, timberMat);
    addBox(0.65, 0.65, 0.12, -1.15, 1.8, 1.56, glowMat);
    addBox(0.65, 0.65, 0.12, 1.15, 1.8, 1.56, glowMat);
    // Pitched roof (rotated prism via 4-sided cone)
    const roofGeo = new THREE.ConeGeometry(3.05, 1.8, 4);
    roofGeo.rotateY(Math.PI * 0.25);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(0, 3.7, 0);
    roof.scale.set(1.06, 1.0, 0.9);
    roof.castShadow = true;
    roof.receiveShadow = true;
    g.add(roof);
    // Chimney
    addBox(0.55, 1.6, 0.55, -1.15, 3.8, -0.55, darkStoneMat);
  } else if (key === 'tower') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.1, 1.1, 8), darkStoneMat);
    base.position.y = 0.55;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.72, 4.4, 8), stoneMat);
    shaft.position.y = 3.3;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    g.add(shaft);

    // Timber watch deck
    addBox(3.5, 0.35, 3.5, 0, 5.65, 0, timberMat);
    for (const sx of [-1.55, 1.55]) {
      for (const sz of [-1.55, 1.55]) {
        addBox(0.18, 1.2, 0.18, sx, 6.4, sz, timberMat);
      }
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.45, 2.1, 8), slateRoofMat);
    spire.position.y = 7.95;
    spire.castShadow = true;
    spire.receiveShadow = true;
    g.add(spire);
    addBox(0.32, 0.55, 0.32, 0, 4.2, 1.52, glowMat);
  } else if (key === 'shrine') {
    addBox(3.1, 0.35, 3.1, 0, 0.175, 0, darkStoneMat);
    addBox(2.2, 0.3, 2.2, 0, 0.5, 0, stoneMat);
    for (const sx of [-0.78, 0.78]) {
      addBox(0.36, 2.2, 0.36, sx, 1.75, 0, stoneMat);
    }
    addBox(2.3, 0.42, 0.56, 0, 3.05, 0, darkStoneMat);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), glowMat);
    crystal.position.set(0, 1.5, 0);
    g.add(crystal);
  } else if (key === 'lantern') {
    addBox(0.26, 0.35, 0.26, 0, 0.175, 0, darkStoneMat);
    addBox(0.14, 2.35, 0.14, 0, 1.35, 0, timberMat);
    addBox(0.12, 0.12, 0.65, 0, 2.42, 0.28, ironMat);
    addBox(0.28, 0.36, 0.28, 0, 2.12, 0.55, glowMat);
    addBox(0.36, 0.1, 0.36, 0, 2.34, 0.55, ironMat);
  } else if (key === 'barrel') {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.96, 12), timberMat);
    barrel.position.y = 0.48;
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    g.add(barrel);
    const hoopA = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 12), ironMat);
    hoopA.position.y = 0.24;
    const hoopB = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 12), ironMat);
    hoopB.position.y = 0.72;
    g.add(hoopA, hoopB);
  } else {
    // 'crate' default
    addBox(0.78, 0.78, 0.78, -0.22, 0.39, 0.05, timberMat, 0.15);
    addBox(0.62, 0.62, 0.62, 0.48, 0.31, -0.18, timberMat, -0.35);
    addBox(0.48, 0.48, 0.48, -0.15, 1.02, 0.02, timberMat, 0.52);
  }

  return g;
}
