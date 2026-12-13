import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createRng } from '../core/SeededRandom';
import type {
  BarrierStyleId,
  IslandBarrier,
  IslandPathPoint,
  IslandRoad,
  RoadStyleId,
} from '../types/lab';

export interface RoadStyleOption {
  id: RoadStyleId;
  label: string;
  swatch: string;
}

export interface BarrierStyleOption {
  id: BarrierStyleId;
  label: string;
  swatch: string;
}

export const ROAD_STYLE_OPTIONS: RoadStyleOption[] = [
  { id: 'dirt', label: 'Dirt Trail', swatch: '#8b6f4e' },
  { id: 'cobble', label: 'Cobblestone', swatch: '#8d8c84' },
  { id: 'stone', label: 'Flagstone', swatch: '#9ea1a4' },
  { id: 'gravel', label: 'Gravel Path', swatch: '#b2a896' },
  { id: 'boardwalk', label: 'Boardwalk', swatch: '#9c7349' },
];

export const BARRIER_STYLE_OPTIONS: BarrierStyleOption[] = [
  { id: 'wood_fence', label: 'Wood Fence', swatch: '#876342' },
  { id: 'stone_wall', label: 'Stone Wall', swatch: '#85878a' },
  { id: 'palisade', label: 'Palisade', swatch: '#6d4e33' },
  { id: 'rope_post', label: 'Rope Bollards', swatch: '#b59a6a' },
  { id: 'hedge', label: 'Garden Hedge', swatch: '#4a7a3c' },
  { id: 'iron_rail', label: 'Iron Railing', swatch: '#3d454c' },
];

type HeightSampler = (x: number, z: number) => number;

interface CachedEntry {
  key: string;
  group: THREE.Group;
}

function buildRoadCanvasPair(style: RoadStyleId): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 256;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const r = createRng(style.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 917));

  if (style === 'dirt') {
    g.fillStyle = '#8b6d4c';
    g.fillRect(0, 0, W, H);
    // Soft darkened wheel/footpath ruts along u ~0.28 and 0.72
    const grad = g.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, 'rgba(65,54,36,0.45)');
    grad.addColorStop(0.14, 'rgba(130,104,74,0.0)');
    grad.addColorStop(0.28, 'rgba(84,62,42,0.34)');
    grad.addColorStop(0.5, 'rgba(156,126,90,0.22)');
    grad.addColorStop(0.72, 'rgba(84,62,42,0.34)');
    grad.addColorStop(0.86, 'rgba(130,104,74,0.0)');
    grad.addColorStop(1, 'rgba(65,54,36,0.45)');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 2400; i++) {
      const px = r() * W;
      const py = r() * H;
      const shade = Math.round(92 + r() * 68);
      g.fillStyle = `rgba(${shade + 16},${shade},${Math.max(24, shade - 22)},${0.2 + r() * 0.25})`;
      g.fillRect(px, py, 1.5 + r() * 3.5, 1.5 + r() * 4.5);
    }
  } else if (style === 'cobble') {
    g.fillStyle = '#4b4c45';
    g.fillRect(0, 0, W, H);
    const cols = 6;
    const rows = 12;
    const cw = W / cols;
    const ch = H / rows;
    for (let row = 0; row < rows; row++) {
      const off = (row % 2) * (cw * 0.5);
      for (let col = -1; col <= cols; col++) {
        const cx = col * cw + off + (r() - 0.5) * 3;
        const cy = row * ch + ch * 0.5 + (r() - 0.5) * 3;
        const pw = cw * (0.76 + r() * 0.14);
        const ph = ch * (0.76 + r() * 0.14);
        const s = Math.round(135 + (r() - 0.5) * 44);
        g.fillStyle = `rgb(${s + 4},${s + 2},${s - 4})`;
        g.beginPath();
        g.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, 6);
        g.fill();
        g.fillStyle = 'rgba(235,232,222,0.22)';
        g.beginPath();
        g.roundRect(cx - pw * 0.34, cy - ph * 0.34, pw * 0.68, ph * 0.66, 4);
        g.fill();
      }
    }
  } else if (style === 'stone') {
    g.fillStyle = '#53575b';
    g.fillRect(0, 0, W, H);
    const rows = 8;
    const ch = H / rows;
    for (let row = 0; row < rows; row++) {
      const cols = row % 2 === 0 ? 3 : 2;
      const cw = (W - 18) / cols;
      for (let col = 0; col < cols; col++) {
        const px = 9 + col * cw + 3;
        const py = row * ch + 3;
        const s = Math.round(152 + (r() - 0.5) * 32);
        g.fillStyle = `rgb(${s},${s + 2},${s + 4})`;
        g.beginPath();
        g.roundRect(px, py, cw - 6, ch - 6, 4);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(px + 4, py + 4, cw - 14, (ch - 14) * 0.45);
      }
    }
  } else if (style === 'gravel') {
    g.fillStyle = '#a89f8d';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 4800; i++) {
      const px = r() * W;
      const py = r() * H;
      const s = Math.round(118 + r() * 98);
      g.fillStyle = `rgba(${s + 4},${s},${s - 8},${0.35 + r() * 0.4})`;
      g.beginPath();
      g.arc(px, py, 1 + r() * 2.4, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    // Boardwalk planks across U
    g.fillStyle = '#3b2b1d';
    g.fillRect(0, 0, W, H);
    const planks = 14;
    const ph = H / planks;
    for (let p = 0; p < planks; p++) {
      const py = p * ph + 2;
      const s = Math.round(138 + (r() - 0.5) * 34);
      g.fillStyle = `rgb(${s + 16},${Math.round(s * 0.82)},${Math.round(s * 0.55)})`;
      g.fillRect(6, py, W - 12, ph - 4);
      g.fillStyle = 'rgba(48,32,18,0.22)';
      for (let k = 0; k < 7; k++) {
        g.fillRect(8, py + r() * (ph - 6), W - 16, 1.1);
      }
      // Nail heads
      g.fillStyle = 'rgba(36,34,36,0.7)';
      g.fillRect(18, py + ph * 0.3, 3, 3);
      g.fillRect(18, py + ph * 0.7, 3, 3);
      g.fillRect(W - 21, py + ph * 0.3, 3, 3);
      g.fillRect(W - 21, py + ph * 0.7, 3, 3);
    }
  }

  // Wrap-around Sobel normal map
  const src = g.getImageData(0, 0, W, H).data;
  const lum = (x: number, y: number) => {
    const wx = ((x % W) + W) % W;
    const wy = ((y % H) + H) % H;
    const i = (wy * W + wx) * 4;
    return (src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11) / 255;
  };
  const nc = document.createElement('canvas');
  nc.width = W;
  nc.height = H;
  const ng = nc.getContext('2d')!;
  const out = ng.createImageData(W, H);
  const strength = style === 'boardwalk' || style === 'cobble' ? 3.2 : 2.2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * W + x) * 4;
      out.data[i] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  ng.putImageData(out, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(nc);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  return { map, normalMap };
}

function makeSplineCurve(points: IslandPathPoint[], closed = false): THREE.CatmullRomCurve3 | null {
  if (points.length < 2) return null;
  const vecs = points.map((p) => new THREE.Vector3(p.x, 0, p.z));
  return new THREE.CatmullRomCurve3(vecs, closed, 'centripetal', 0.45);
}

function disposeGroupMeshes(group: THREE.Group): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
    }
    const line = obj as THREE.Line;
    if (line.isLine) {
      line.geometry.dispose();
    }
  });
}

function safeMerge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!geos.length) return null;
  const normalized = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(normalized, false);
  geos.forEach((g) => g.dispose());
  normalized.forEach((g) => g.dispose());
  return merged;
}

function buildBoxOriented(
  w: number,
  h: number,
  d: number,
  center: THREE.Vector3,
  quat: THREE.Quaternion,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4().compose(center, quat, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

function buildBeamBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  thicknessX: number,
  thicknessY: number,
  extraY = 0,
): THREE.BufferGeometry {
  const p0 = new THREE.Vector3(a.x, a.y + extraY, a.z);
  const p1 = new THREE.Vector3(b.x, b.y + extraY, b.z);
  const diff = new THREE.Vector3().subVectors(p1, p0);
  const len = Math.max(0.05, diff.length());
  const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
  const dir = diff.normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  return buildBoxOriented(thicknessX, thicknessY, len + 0.04, mid, quat);
}

export class IslandInfrastructure {
  public readonly group = new THREE.Group();
  public readonly roadsGroup = new THREE.Group();
  public readonly barriersGroup = new THREE.Group();
  public readonly draftGroup = new THREE.Group();

  private roadCache = new Map<string, CachedEntry>();
  private barrierCache = new Map<string, CachedEntry>();
  private roadTextures = new Map<RoadStyleId, { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }>();
  private roadMaterials = new Map<RoadStyleId, THREE.MeshStandardMaterial>();
  private curbMaterials: Record<'stone' | 'wood' | 'dark', THREE.MeshStandardMaterial>;
  private barrierMaterials: Record<
    'wood' | 'woodDark' | 'stone' | 'stoneCap' | 'rope' | 'hedge' | 'iron',
    THREE.MeshStandardMaterial
  >;
  private draftMarkerGeo: THREE.SphereGeometry;
  private draftLineMat: THREE.LineBasicMaterial;
  private draftRoadMat: THREE.MeshBasicMaterial;
  private draftBarrierMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'IslandInfrastructure';
    this.roadsGroup.name = 'IslandRoads';
    this.barriersGroup.name = 'IslandBarriers';
    this.draftGroup.name = 'IslandDraftPreview';
    this.draftGroup.userData.excludeFromExport = true;
    this.group.add(this.roadsGroup, this.barriersGroup, this.draftGroup);

    this.curbMaterials = {
      stone: new THREE.MeshStandardMaterial({ color: '#797c7e', roughness: 0.9, metalness: 0.02 }),
      wood: new THREE.MeshStandardMaterial({ color: '#6b4d31', roughness: 0.88, metalness: 0.02 }),
      dark: new THREE.MeshStandardMaterial({ color: '#4c4943', roughness: 0.92, metalness: 0.02 }),
    };

    this.barrierMaterials = {
      wood: new THREE.MeshStandardMaterial({ color: '#7c5a3a', roughness: 0.88, metalness: 0.02 }),
      woodDark: new THREE.MeshStandardMaterial({ color: '#583f28', roughness: 0.9, metalness: 0.02 }),
      stone: new THREE.MeshStandardMaterial({ color: '#7d8084', roughness: 0.92, metalness: 0.02 }),
      stoneCap: new THREE.MeshStandardMaterial({ color: '#96999d', roughness: 0.84, metalness: 0.04 }),
      rope: new THREE.MeshStandardMaterial({ color: '#bfa572', roughness: 0.94, metalness: 0.0 }),
      hedge: new THREE.MeshStandardMaterial({ color: '#467438', roughness: 0.88, metalness: 0.0 }),
      iron: new THREE.MeshStandardMaterial({ color: '#384047', roughness: 0.36, metalness: 0.72 }),
    };

    this.draftMarkerGeo = new THREE.SphereGeometry(0.24, 12, 10);
    this.draftLineMat = new THREE.LineBasicMaterial({ color: '#f4d35e' });
    this.draftRoadMat = new THREE.MeshBasicMaterial({ color: '#a8d47b' });
    this.draftBarrierMat = new THREE.MeshBasicMaterial({ color: '#6fd0c8' });
  }

  private getRoadMaterial(style: RoadStyleId): THREE.MeshStandardMaterial {
    const existing = this.roadMaterials.get(style);
    if (existing) return existing;
    const tex = buildRoadCanvasPair(style);
    this.roadTextures.set(style, tex);
    const mat = new THREE.MeshStandardMaterial({
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughness: style === 'boardwalk' ? 0.82 : style === 'stone' ? 0.78 : 0.9,
      metalness: 0.0,
    });
    this.roadMaterials.set(style, mat);
    return mat;
  }

  private buildRoadGroup(road: IslandRoad, heightFn: HeightSampler): THREE.Group {
    const group = new THREE.Group();
    group.userData.roadId = road.id;
    const curve = makeSplineCurve(road.points, false);
    if (!curve) return group;

    const totalLen = Math.max(1, curve.getLength());
    const segCount = Math.min(260, Math.max(8, Math.ceil(totalLen / 0.45)));
    const halfW = road.width * 0.5;
    const skirtW = road.style === 'boardwalk' ? 0.08 : Math.min(0.45, road.width * 0.16);
    const isBoardwalk = road.style === 'boardwalk';

    // 5 vertices per row: [leftSkirt, leftEdge, center, rightEdge, rightSkirt]
    const cols = 5;
    const positions = new Float32Array((segCount + 1) * cols * 3);
    const uvs = new Float32Array((segCount + 1) * cols * 2);
    const indices: number[] = [];

    const edgeLeftPts: THREE.Vector3[] = [];
    const edgeRightPts: THREE.Vector3[] = [];
    const centerPts: THREE.Vector3[] = [];

    let accumDist = 0;
    let prevPt: THREE.Vector3 | null = null;

    for (let i = 0; i <= segCount; i++) {
      const t = i / segCount;
      const pt = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      tan.y = 0;
      if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
      else tan.normalize();

      if (prevPt) {
        accumDist += Math.hypot(pt.x - prevPt.x, pt.z - prevPt.z);
      }
      prevPt = pt;

      const rightX = -tan.z;
      const rightZ = tan.x;

      const lx = pt.x - rightX * halfW;
      const lz = pt.z - rightZ * halfW;
      const rx = pt.x + rightX * halfW;
      const rz = pt.z + rightZ * halfW;

      const lSkX = pt.x - rightX * (halfW + skirtW);
      const lSkZ = pt.z - rightZ * (halfW + skirtW);
      const rSkX = pt.x + rightX * (halfW + skirtW);
      const rSkZ = pt.z + rightZ * (halfW + skirtW);

      const hL = heightFn(lx, lz);
      const hC = heightFn(pt.x, pt.z);
      const hR = heightFn(rx, rz);
      const hLSk = heightFn(lSkX, lSkZ);
      const hRSk = heightFn(rSkX, rSkZ);

      const baseLift = isBoardwalk ? 0.28 : 0.075;
      const deckY = isBoardwalk
        ? Math.max(0.32, Math.max(hL, hC, hR) + baseLift)
        : Math.max(hL, hC, hR) + baseLift;

      const edgeY = isBoardwalk ? deckY - 0.02 : deckY - 0.015;
      const skirtL = isBoardwalk ? deckY - 0.14 : hLSk - 0.16;
      const skirtR = isBoardwalk ? deckY - 0.14 : hRSk - 0.16;

      const rowPts: Array<[number, number, number, number]> = [
        [lSkX, skirtL, lSkZ, 0],
        [lx, edgeY, lz, 0.08],
        [pt.x, deckY, pt.z, 0.5],
        [rx, edgeY, rz, 0.92],
        [rSkX, skirtR, rSkZ, 1],
      ];

      edgeLeftPts.push(new THREE.Vector3(lx, edgeY, lz));
      edgeRightPts.push(new THREE.Vector3(rx, edgeY, rz));
      centerPts.push(new THREE.Vector3(pt.x, deckY, pt.z));

      const vCoord = accumDist / Math.max(1.8, road.width * 1.15);
      for (let c = 0; c < cols; c++) {
        const idx = i * cols + c;
        positions[idx * 3] = rowPts[c][0];
        positions[idx * 3 + 1] = rowPts[c][1];
        positions[idx * 3 + 2] = rowPts[c][2];
        uvs[idx * 2] = rowPts[c][3];
        uvs[idx * 2 + 1] = vCoord;
      }

      if (i < segCount) {
        const aRow = i * cols;
        const bRow = (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          const a = aRow + c;
          const b = aRow + c + 1;
          const cIdx = bRow + c;
          const d = bRow + c + 1;
          indices.push(a, cIdx, b, b, cIdx, d);
        }
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();

    const roadMesh = new THREE.Mesh(roadGeo, this.getRoadMaterial(road.style));
    roadMesh.receiveShadow = true;
    roadMesh.castShadow = isBoardwalk;
    roadMesh.userData.roadId = road.id;
    group.add(roadMesh);

    // Optional stone/wood curbs OR boardwalk timber posts + rails
    if (road.curbs || isBoardwalk) {
      const curbGeos: THREE.BufferGeometry[] = [];
      const stride = Math.max(1, Math.round(segCount / Math.min(segCount, Math.ceil(totalLen / 1.1))));
      for (let i = 0; i < segCount; i += stride) {
        const nextI = Math.min(segCount, i + stride);
        const curbW = isBoardwalk ? 0.14 : 0.18;
        const curbH = isBoardwalk ? 0.16 : 0.14;
        const lift = curbH * 0.42;
        curbGeos.push(buildBeamBetween(edgeLeftPts[i], edgeLeftPts[nextI], curbW, curbH, lift));
        curbGeos.push(buildBeamBetween(edgeRightPts[i], edgeRightPts[nextI], curbW, curbH, lift));

        if (isBoardwalk) {
          // Support pilings anchored down into terrain/seabed
          const pL = edgeLeftPts[i];
          const pR = edgeRightPts[i];
          for (const sidePt of [pL, pR]) {
            const groundY = heightFn(sidePt.x, sidePt.z) - 0.35;
            const postH = Math.max(0.4, sidePt.y - groundY + 0.12);
            const post = new THREE.CylinderGeometry(0.08, 0.095, postH, 7);
            post.translate(sidePt.x, groundY + postH * 0.5, sidePt.z);
            curbGeos.push(post);
          }
        }
      }

      const mergedCurbs = safeMerge(curbGeos);
      if (mergedCurbs) {
        const curbMat =
          road.style === 'boardwalk' || road.style === 'dirt'
            ? this.curbMaterials.wood
            : road.style === 'gravel'
              ? this.curbMaterials.dark
              : this.curbMaterials.stone;
        const curbMesh = new THREE.Mesh(mergedCurbs, curbMat);
        curbMesh.castShadow = true;
        curbMesh.receiveShadow = true;
        curbMesh.userData.roadId = road.id;
        group.add(curbMesh);
      }
    }

    return group;
  }

  private buildBarrierGroup(barrier: IslandBarrier, heightFn: HeightSampler): THREE.Group {
    const group = new THREE.Group();
    group.userData.barrierId = barrier.id;
    const curve = makeSplineCurve(barrier.points, barrier.closed);
    if (!curve) return group;

    const totalLen = Math.max(0.6, curve.getLength());
    const baySpacing = Math.max(1.0, barrier.spacing);
    const numBays = Math.min(180, Math.max(2, Math.round(totalLen / baySpacing)));
    const H = barrier.height;

    const postPts: Array<{ pos: THREE.Vector3; tan: THREE.Vector3 }> = [];
    const postCount = barrier.closed ? numBays : numBays + 1;
    for (let i = 0; i < postCount; i++) {
      const t = barrier.closed ? i / numBays : i / numBays;
      const pt = curve.getPointAt(Math.min(1, t));
      const tan = curve.getTangentAt(Math.min(1, t));
      tan.y = 0;
      if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
      else tan.normalize();
      const y = heightFn(pt.x, pt.z);
      postPts.push({ pos: new THREE.Vector3(pt.x, y, pt.z), tan });
    }

    const primaryGeos: THREE.BufferGeometry[] = [];
    const accentGeos: THREE.BufferGeometry[] = [];
    const r = createRng(barrier.id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 17));
    const up = new THREE.Vector3(0, 1, 0);
    const quatFromTan = (tan: THREE.Vector3) =>
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);

    if (barrier.style === 'wood_fence') {
      for (const p of postPts) {
        const post = new THREE.BoxGeometry(0.16, H + 0.26, 0.16);
        post.translate(p.pos.x, p.pos.y + H * 0.5 - 0.08, p.pos.z);
        primaryGeos.push(post);

        const cap = new THREE.BoxGeometry(0.2, 0.07, 0.2);
        cap.translate(p.pos.x, p.pos.y + H + 0.04, p.pos.z);
        accentGeos.push(cap);
      }
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        accentGeos.push(buildBeamBetween(a, b, 0.07, 0.1, H * 0.42));
        accentGeos.push(buildBeamBetween(a, b, 0.07, 0.1, H * 0.78));
      }
    } else if (barrier.style === 'stone_wall') {
      const wallThick = Math.max(0.42, H * 0.44);
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        primaryGeos.push(buildBeamBetween(a, b, wallThick, H + 0.22, H * 0.5 - 0.12));
        accentGeos.push(buildBeamBetween(a, b, wallThick + 0.1, 0.12, H + 0.02));
      }
      for (const p of postPts) {
        const pillar = buildBoxOriented(
          wallThick + 0.14,
          H + 0.34,
          wallThick + 0.14,
          new THREE.Vector3(p.pos.x, p.pos.y + H * 0.5 - 0.08, p.pos.z),
          quatFromTan(p.tan),
        );
        primaryGeos.push(pillar);
        const cap = buildBoxOriented(
          wallThick + 0.22,
          0.14,
          wallThick + 0.22,
          new THREE.Vector3(p.pos.x, p.pos.y + H + 0.12, p.pos.z),
          quatFromTan(p.tan),
        );
        accentGeos.push(cap);
      }
    } else if (barrier.style === 'palisade') {
      const palH = Math.max(1.3, H * 1.45);
      const totalStakes = Math.min(340, Math.max(4, Math.ceil(totalLen / 0.34)));
      for (let i = 0; i <= totalStakes; i++) {
        if (barrier.closed && i === totalStakes) continue;
        const t = i / totalStakes;
        const pt = curve.getPointAt(t);
        const y = heightFn(pt.x, pt.z);
        const hVar = palH * (0.93 + r() * 0.14);
        const rad = 0.12 + r() * 0.025;
        const shaftH = hVar * 0.8;
        const tipH = hVar * 0.24;

        const trunk = new THREE.CylinderGeometry(rad * 0.9, rad, shaftH + 0.25, 7);
        trunk.translate(pt.x, y + shaftH * 0.5 - 0.12, pt.z);
        primaryGeos.push(trunk);

        const spike = new THREE.ConeGeometry(rad * 0.9, tipH, 7);
        spike.translate(pt.x, y + shaftH + tipH * 0.5 - 0.02, pt.z);
        accentGeos.push(spike);
      }
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        accentGeos.push(buildBeamBetween(a, b, 0.32, 0.12, palH * 0.52));
        accentGeos.push(buildBeamBetween(a, b, 0.32, 0.12, palH * 0.24));
      }
    } else if (barrier.style === 'rope_post') {
      for (const p of postPts) {
        const bollard = new THREE.CylinderGeometry(0.11, 0.14, H + 0.24, 10);
        bollard.translate(p.pos.x, p.pos.y + H * 0.5 - 0.1, p.pos.z);
        primaryGeos.push(bollard);

        const cap = new THREE.SphereGeometry(0.13, 10, 8);
        cap.translate(p.pos.x, p.pos.y + H + 0.04, p.pos.z);
        primaryGeos.push(cap);
      }
      const sag = Math.min(0.32, baySpacing * 0.11);
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        const sub = 6;
        for (let s = 0; s < sub; s++) {
          const u0 = s / sub;
          const u1 = (s + 1) / sub;
          const sag0 = 4 * u0 * (1 - u0) * sag;
          const sag1 = 4 * u1 * (1 - u1) * sag;
          const p0 = new THREE.Vector3().lerpVectors(a, b, u0);
          const p1 = new THREE.Vector3().lerpVectors(a, b, u1);
          p0.y += H * 0.84 - sag0;
          p1.y += H * 0.84 - sag1;
          accentGeos.push(buildBeamBetween(p0, p1, 0.055, 0.055, 0));
        }
      }
    } else if (barrier.style === 'hedge') {
      const hThick = Math.max(0.55, H * 0.65);
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        // Woody base curb
        accentGeos.push(buildBeamBetween(a, b, hThick * 0.82, 0.24, 0.04));
        // Dense leafy upper block
        primaryGeos.push(buildBeamBetween(a, b, hThick, H + 0.1, H * 0.54));
      }
      // Rounded top bush puffs along hedge spine
      const puffs = Math.min(200, Math.max(4, Math.ceil(totalLen / 0.65)));
      for (let i = 0; i <= puffs; i++) {
        if (barrier.closed && i === puffs) continue;
        const pt = curve.getPointAt(i / puffs);
        const y = heightFn(pt.x, pt.z);
        const puff = new THREE.DodecahedronGeometry(hThick * (0.48 + r() * 0.14), 1);
        puff.scale(1, 0.68, 1);
        puff.translate(pt.x, y + H * 0.96, pt.z);
        primaryGeos.push(puff);
      }
    } else {
      // Iron railing on low stone plinth
      for (let i = 0; i < numBays; i++) {
        const a = postPts[i].pos;
        const b = postPts[(i + 1) % postPts.length].pos;
        accentGeos.push(buildBeamBetween(a, b, 0.22, 0.24, 0.04));
        primaryGeos.push(buildBeamBetween(a, b, 0.06, 0.06, H * 0.24));
        primaryGeos.push(buildBeamBetween(a, b, 0.06, 0.07, H * 0.92));

        const pickets = Math.max(2, Math.floor(a.distanceTo(b) / 0.28));
        for (let k = 1; k < pickets; k++) {
          const p = new THREE.Vector3().lerpVectors(a, b, k / pickets);
          const bar = new THREE.CylinderGeometry(0.022, 0.024, H * 0.82, 6);
          bar.translate(p.x, p.y + H * 0.56, p.z);
          primaryGeos.push(bar);
          const spear = new THREE.ConeGeometry(0.04, 0.11, 5);
          spear.translate(p.x, p.y + H + 0.02, p.z);
          primaryGeos.push(spear);
        }
      }
      for (const p of postPts) {
        const stanchion = new THREE.BoxGeometry(0.11, H + 0.26, 0.11);
        stanchion.translate(p.pos.x, p.pos.y + H * 0.52, p.pos.z);
        primaryGeos.push(stanchion);
        const finial = new THREE.OctahedronGeometry(0.085, 0);
        finial.translate(p.pos.x, p.pos.y + H + 0.18, p.pos.z);
        primaryGeos.push(finial);
      }
    }

    const [pMat, aMat] = (() => {
      if (barrier.style === 'wood_fence') return [this.barrierMaterials.woodDark, this.barrierMaterials.wood];
      if (barrier.style === 'stone_wall') return [this.barrierMaterials.stone, this.barrierMaterials.stoneCap];
      if (barrier.style === 'palisade') return [this.barrierMaterials.wood, this.barrierMaterials.woodDark];
      if (barrier.style === 'rope_post') return [this.barrierMaterials.woodDark, this.barrierMaterials.rope];
      if (barrier.style === 'hedge') return [this.barrierMaterials.hedge, this.barrierMaterials.woodDark];
      return [this.barrierMaterials.iron, this.barrierMaterials.stoneCap];
    })();

    const mergedPrimary = safeMerge(primaryGeos);
    if (mergedPrimary) {
      const m = new THREE.Mesh(mergedPrimary, pMat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.barrierId = barrier.id;
      group.add(m);
    }

    const mergedAccent = safeMerge(accentGeos);
    if (mergedAccent) {
      const m = new THREE.Mesh(mergedAccent, aMat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData.barrierId = barrier.id;
      group.add(m);
    }

    void up;
    return group;
  }

  sync(
    roads: IslandRoad[],
    barriers: IslandBarrier[],
    heightFn: HeightSampler,
    terrainKey: string,
  ): void {
    const roadIds = new Set(roads.map((r) => r.id));
    for (const [id, entry] of this.roadCache.entries()) {
      if (!roadIds.has(id)) {
        this.roadsGroup.remove(entry.group);
        disposeGroupMeshes(entry.group);
        this.roadCache.delete(id);
      }
    }

    for (const road of roads) {
      const key = `${terrainKey}|${road.style}|${road.width.toFixed(2)}|${road.curbs ? 1 : 0}|${JSON.stringify(road.points)}`;
      const existing = this.roadCache.get(road.id);
      if (existing && existing.key === key) continue;
      if (existing) {
        this.roadsGroup.remove(existing.group);
        disposeGroupMeshes(existing.group);
      }
      const g = this.buildRoadGroup(road, heightFn);
      this.roadsGroup.add(g);
      this.roadCache.set(road.id, { key, group: g });
    }

    const barrierIds = new Set(barriers.map((b) => b.id));
    for (const [id, entry] of this.barrierCache.entries()) {
      if (!barrierIds.has(id)) {
        this.barriersGroup.remove(entry.group);
        disposeGroupMeshes(entry.group);
        this.barrierCache.delete(id);
      }
    }

    for (const bar of barriers) {
      const key = `${terrainKey}|${bar.style}|${bar.height.toFixed(2)}|${bar.spacing.toFixed(2)}|${bar.closed ? 1 : 0}|${JSON.stringify(bar.points)}`;
      const existing = this.barrierCache.get(bar.id);
      if (existing && existing.key === key) continue;
      if (existing) {
        this.barriersGroup.remove(existing.group);
        disposeGroupMeshes(existing.group);
      }
      const g = this.buildBarrierGroup(bar, heightFn);
      this.barriersGroup.add(g);
      this.barrierCache.set(bar.id, { key, group: g });
    }
  }

  updateDraftPreview(
    draft: {
      mode: 'road' | 'barrier' | null;
      points: IslandPathPoint[];
      roadStyle: RoadStyleId;
      roadWidth: number;
      roadCurbs: boolean;
      barrierStyle: BarrierStyleId;
      barrierHeight: number;
      barrierSpacing: number;
      barrierClosed: boolean;
    },
    heightFn: HeightSampler,
  ): void {
    while (this.draftGroup.children.length > 0) {
      const child = this.draftGroup.children[this.draftGroup.children.length - 1];
      this.draftGroup.remove(child);
      if (child instanceof THREE.Group) {
        disposeGroupMeshes(child);
      } else if ((child as THREE.Line).isLine) {
        (child as THREE.Line).geometry.dispose();
      }
    }

    if (!draft.mode || draft.points.length === 0) return;

    const ptMat = draft.mode === 'road' ? this.draftRoadMat : this.draftBarrierMat;
    const linePts: THREE.Vector3[] = [];
    for (const pt of draft.points) {
      const y = heightFn(pt.x, pt.z) + 0.25;
      linePts.push(new THREE.Vector3(pt.x, y, pt.z));
      const m = new THREE.Mesh(this.draftMarkerGeo, ptMat);
      m.position.set(pt.x, y, pt.z);
      this.draftGroup.add(m);
    }

    if (linePts.length >= 2) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      const line = new THREE.Line(lineGeo, this.draftLineMat);
      this.draftGroup.add(line);

      if (draft.mode === 'road') {
        const previewRoad = this.buildRoadGroup(
          {
            id: '__draft_road__',
            name: 'Draft Road',
            style: draft.roadStyle,
            width: draft.roadWidth,
            curbs: draft.roadCurbs,
            points: draft.points,
          },
          heightFn,
        );
        this.draftGroup.add(previewRoad);
      } else {
        const previewBarrier = this.buildBarrierGroup(
          {
            id: '__draft_barrier__',
            name: 'Draft Barrier',
            style: draft.barrierStyle,
            height: draft.barrierHeight,
            spacing: draft.barrierSpacing,
            closed: draft.barrierClosed,
            points: draft.points,
          },
          heightFn,
        );
        this.draftGroup.add(previewBarrier);
      }
    }
  }

  getStats(): { roadCount: number; barrierCount: number } {
    return {
      roadCount: this.roadCache.size,
      barrierCount: this.barrierCache.size,
    };
  }

  dispose(): void {
    for (const entry of this.roadCache.values()) {
      disposeGroupMeshes(entry.group);
    }
    this.roadCache.clear();
    for (const entry of this.barrierCache.values()) {
      disposeGroupMeshes(entry.group);
    }
    this.barrierCache.clear();
    this.updateDraftPreview(
      {
        mode: null,
        points: [],
        roadStyle: 'cobble',
        roadWidth: 2.6,
        roadCurbs: true,
        barrierStyle: 'wood_fence',
        barrierHeight: 1.25,
        barrierSpacing: 2.2,
        barrierClosed: false,
      },
      () => 0,
    );

    for (const tex of this.roadTextures.values()) {
      tex.map.dispose();
      tex.normalMap.dispose();
    }
    this.roadTextures.clear();
    for (const mat of this.roadMaterials.values()) {
      mat.dispose();
    }
    this.roadMaterials.clear();
    Object.values(this.curbMaterials).forEach((m) => m.dispose());
    Object.values(this.barrierMaterials).forEach((m) => m.dispose());
    this.draftMarkerGeo.dispose();
    this.draftLineMat.dispose();
    this.draftRoadMat.dispose();
    this.draftBarrierMat.dispose();
  }
}
