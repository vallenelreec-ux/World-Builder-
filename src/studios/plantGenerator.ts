import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  SkelBuilder,
  UP,
  XA,
  addInstancedToParent,
  addMeshToParent,
  bendGeo,
  orient,
  type InstanceItem,
} from '../core/GeometryUtils';
import {
  BARK_COLORS,
  FLOWER_PALETTES,
  LEAF_PALETTES,
  MaterialManager,
} from '../core/MaterialManager';
import { createRng, hashSeed, type RngFn } from '../core/SeededRandom';
import type { AssetType, BuildOptions, SeasonId, TreeSpecies } from '../types/lab';
import { buildOakStudioTree } from './oakStudioGenerator';

export interface BuildStats {
  instances: number;
  objects: number;
}

interface PlantSpec {
  n: number;
  rad: number;
  G: number[];
  T: number[];
  K: number[];
  k0: number;
  lpp: number;
  ls: number;
  roots: number;
  flare: number;
  L: number[];
  lv: number[];
  a0?: [number, number];
  cl?: number;
  pal?: string[];
  bark?: string;
  cone?: number;
  nw?: number;
  palm?: number;
  fr?: number;
  lean?: number;
  bend?: number;
  noLeaves?: boolean;
  snagChance?: number;
}

const SPECIES_PRESETS: Partial<Record<TreeSpecies, Partial<PlantSpec>>> = {
  oak: {
    rad: 0.4,
    k0: 0.52,
    L: [5.4, 3.2, 2, 1.2, 0.75, 0.45],
    a0: [0.85, 0.5],
    G: [0.06, 0.16, 0.22, 0.27, 0.3, 0.3],
    K: [6, 5, 4, 3, 2],
    ls: 1.1,
    cl: 12,
  },
  pine: {
    pal: ['#2f5d3a', '#3a6b43', '#264f33', '#35653f'],
    rad: 0.26,
    L: [6.8, 1.9, 0.85, 0.5],
    lv: [3, 4, 4],
    G: [0.025, 0.1, 0.14, 0.2],
    T: [0.008, -0.05, -0.04, -0.04],
    K: [14, 4, 3],
    k0: 0.1,
    a0: [1.35, 0.2],
    cone: 1,
    lpp: 3,
    ls: 0.9,
    nw: 0.28,
  },
  birch: {
    bark: 'birch',
    pal: ['#a5d36b', '#b8de80', '#8fc45a', '#c9e69a'],
    rad: 0.2,
    L: [5.8, 2.2, 1.5, 1, 0.65, 0.4],
    a0: [0.35, 0.35],
    G: [0.025, 0.06, 0.1, 0.16, 0.2, 0.2],
    T: [0.01, 0, -0.01, -0.03, -0.04, -0.04],
    K: [8, 6, 4, 3, 2],
    k0: 0.3,
    ls: 0.7,
    lpp: 2.5,
  },
  palm: {
    palm: 1,
    fr: 11,
    rad: 0.2,
    lv: [2, 2, 2],
    L: [4.6, 2.3],
    G: [0.01, 0.03],
    T: [0, -0.07],
    K: [0, 0],
    lean: 0.28,
    bend: 0.012,
    lpp: 5,
    ls: 1.15,
    nw: 0.32,
    roots: 0,
  },
  willow: {
    pal: ['#9dbf5c', '#8fb04f', '#b5d070', '#7fa045'],
    rad: 0.34,
    L: [3.6, 2.3, 2, 1.7, 1.5, 1.3],
    a0: [0.55, 0.4],
    G: [0.05, 0.1, 0.12, 0.14, 0.14, 0.14],
    T: [0.012, 0.015, -0.03, -0.06, -0.08, -0.09],
    K: [5, 4, 3, 3, 2],
    k0: 0.5,
    ls: 0.85,
    nw: 0.5,
  },
  dead: {
    bark: 'dead',
    rad: 0.36,
    L: [4.8, 2.85, 1.85, 1.15, 0.72, 0.44],
    lv: [4, 5, 5],
    G: [0.16, 0.3, 0.4, 0.46, 0.5, 0.52],
    T: [0.008, 0.012, -0.02, -0.045, -0.06, -0.05],
    K: [6, 5, 4, 3, 2],
    k0: 0.38,
    a0: [0.75, 0.65],
    lean: 0.14,
    roots: 1,
    flare: 1.5,
    noLeaves: true,
    snagChance: 0.28,
    lpp: 0,
    ls: 1,
  },
};

export function getSeasonDensityScale(season: SeasonId): number {
  if (season === 'spring') return 0.85;
  if (season === 'autumn') return 0.7;
  return 1;
}

function buildPalm(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const S = o.size;
  const det = o.detail;
  const b0 = parent.children.length;
  const sk = new SkelBuilder();
  const sd0 = (r() * 4294967296) | 0;
  const H = (5.6 + r() * 1.6) * S;
  const lean = (r() - 0.5) * 0.9 + (r() < 0.5 ? 0.35 : -0.35);
  const az = r() * Math.PI * 2;
  const N = 14;
  const T: THREE.Vector3[] = [];
  const pal = LEAF_PALETTES[o.palette];
  const leaves: InstanceItem[] = [];
  const coconuts: InstanceItem[] = [];
  const ax = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));

  for (let i = 0; i <= N; i++) {
    const k = i / N;
    T.push(ax.clone().multiplyScalar(Math.sin(k * 1.3) * lean * H * 0.28).setY(k * H));
  }

  sk.tube(
    T,
    T.map((_, i) => {
      const k = i / N;
      return (0.2 * (1 - k * 0.4) + Math.max(0, 0.1 - k * 1.4)) * S;
    }),
    [6, 8, 10][det - 1],
  );

  const top = T[N].clone();
  const Nl = [12, 18, 26][det - 1];
  const lc = S * 1.5;
  const rc = createRng(hashSeed(sd0, 99));

  for (let f = 0; f < 13; f++) {
    const rf = createRng(hashSeed(sd0, f));
    const a = f * 2.399 + rf() * 0.4;
    const el0 = (f < 4 ? 1 : f < 9 ? 0.55 : 0.1) + (rf() - 0.5) * 0.25;
    const dr = 0.1 + 0.07 * rf() + (f < 4 ? -0.04 : 0.04);
    const Lf = (2.5 + rf() * 0.9) * S * (f < 4 ? 0.8 : 1);
    const h = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const P = [top.clone()];
    const R = [0.045 * S];
    const M = 9;
    let el = el0;
    const pos = top.clone();

    for (let i = 1; i <= M; i++) {
      el -= dr * (0.4 + (i / M) * 1.2);
      pos.addScaledVector(new THREE.Vector3(h.x * Math.cos(el), Math.sin(el), h.z * Math.cos(el)), Lf / M);
      P.push(pos.clone());
      R.push(0.045 * S * (1 - (i / M) * 0.8));
    }

    sk.tube(P, R, det === 1 ? 3 : 4);

    for (let j = 0; j < Nl; j++) {
      const k = 0.1 + (0.88 * j) / (Nl - 1);
      const q = k * M;
      const i0 = Math.min(M - 1, Math.floor(q));
      const pp = P[i0].clone().lerp(P[i0 + 1], q - i0);
      const tg = P[i0 + 1].clone().sub(P[i0]).normalize();
      const sd = new THREE.Vector3().crossVectors(tg, UP).normalize();
      const u2 = new THREE.Vector3().crossVectors(sd, tg).normalize();
      const ll = lc * (0.35 + 0.65 * Math.sin(Math.PI * (0.15 + k * 0.85)));

      for (const sg of [-1, 1]) {
        const dir = tg
          .clone()
          .multiplyScalar(0.45)
          .addScaledVector(sd, sg * 0.9)
          .addScaledVector(u2, 0.28)
          .add(new THREE.Vector3(0, -0.35, 0))
          .normalize();
        leaves.push({
          p: pp,
          q: orient(dir, u2),
          s: new THREE.Vector3(0.5 * S, ll, 1),
          color: new THREE.Color(f < 2 ? '#9a8d4e' : pal[(rf() * pal.length) | 0])
            .multiplyScalar(0.85 + rf() * 0.3)
            .offsetHSL(o.hueJitter || 0, 0, 0),
        });
      }
    }
  }

  for (let i = 0; i < 6; i++) {
    coconuts.push({
      p: top
        .clone()
        .add(new THREE.Vector3((rc() - 0.5) * 0.35 * S, -0.25 * S - rc() * 0.1 * S, (rc() - 0.5) * 0.35 * S)),
      s: new THREE.Vector3(0.13, 0.15, 0.13).multiplyScalar(S),
      color: '#5b3d1e',
    });
  }

  const trunkMat = mats.windify(
    new THREE.MeshStandardMaterial({
      map: mats.getPalmBarkTexture(),
      roughness: 1,
      side: THREE.DoubleSide,
    }),
    o.type,
  );
  addMeshToParent(sk.buildGeometry(), trunkMat, parent);

  const leafMesh = addInstancedToParent(bendGeo(0.3, 0.5, -0.16), mats.createLeafMaterial(o.type), leaves, parent);
  if (leafMesh) leafMesh.userData.sway = true;
  addInstancedToParent(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 }),
    coconuts,
    parent,
  );

  return {
    instances: leaves.length + coconuts.length,
    objects: parent.children.length - b0,
  };
}

function buildPlant(
  r: RngFn,
  o: BuildOptions,
  c: PlantSpec,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const S = o.size;
  const dn = (o.density / 55) * getSeasonDensityScale(o.season);
  const det = o.detail;
  const pal = (o.palette === 'forest' && c.pal) || LEAF_PALETTES[o.palette];
  const sk = new SkelBuilder();
  const leaves: InstanceItem[] = [];
  const D = c.L.length - 1;
  const b0 = parent.children.length;
  const lsz = S * [1.5, 1.2, 1][det - 1] * c.ls;
  const bloom = o.season === 'spring' && o.type === 'tree' && !c.palm;

  const sides = (rad: number) => (rad > 0.05 * S ? [6, 9, 12][det - 1] : [4, 5, 7][det - 1]);

  const addLeaf = (p: THREE.Vector3, t: THREE.Vector3, s: number, rl: RngFn) => {
    if (c.cl && rl() > 1 / c.cl) return;
    const d = new THREE.Vector3(rl() - 0.5, rl() - 0.5, rl() - 0.5)
      .normalize()
      .addScaledVector(t, 0.8)
      .normalize();
    d.y = Math.max(d.y, -0.4);
    d.normalize();
    leaves.push({
      p: p.clone().add(new THREE.Vector3(rl() - 0.5, rl() - 0.5, rl() - 0.5).multiplyScalar(0.06 * S)),
      q: orient(d).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rl() * Math.PI * 2)),
      s: new THREE.Vector3(c.nw || 1, 1, 1).multiplyScalar(lsz * s * (0.7 + rl() * 0.7)),
      color: new THREE.Color(
        bloom && rl() < 0.2 ? (rl() < 0.5 ? '#f3b8cc' : '#ffd9e3') : pal[Math.floor(rl() * pal.length)],
      )
        .multiplyScalar(0.8 + rl() * 0.4)
        .offsetHSL(o.hueJitter || 0, 0, 0),
    });
  };

  const tangentAt = (pts: THREE.Vector3[], i: number) =>
    pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(i - 1, 0)]).normalize();

  function grow(
    p: THREE.Vector3,
    dir: THREE.Vector3,
    len: number,
    rad: number,
    dep: number,
    sd: number,
  ): void {
    const rb = createRng(sd);
    const rl = createRng(hashSeed(sd, 1));
    const rc = createRng(hashSeed(sd, 2));

    const sg = Math.max(4, Math.round((len / S) * (dep ? 5 : 4) * 1.2));
    const pts = [p.clone()];
    const rs = [rad];
    const d = dir.clone();
    const cur = p.clone();
    const g = c.G[dep];

    for (let i = 1; i <= sg; i++) {
      const k = i / sg;
      d.x += (rb() - 0.5) * g + (dep ? 0 : c.bend || 0);
      d.z += (rb() - 0.5) * g;
      d.y += (rb() - 0.5) * g * 0.6 + c.T[dep];
      d.normalize();
      cur.addScaledVector(d, len / sg);
      pts.push(cur.clone());
      rs.push(
        Math.max(
          0.003 * S,
          rad *
            (1 - k * (c.noLeaves ? 0.84 : 0.72)) *
            (dep || !c.flare ? 1 : 1 + Math.pow(1 - k, 7) * (1.2 * Math.max(1, c.flare))),
        ),
      );
    }

    const ix: number[] = [];
    for (let i = 0; i < sg; i += [2, 1, 1][det - 1]) ix.push(i);
    ix.push(sg);
    sk.tube(
      ix.map((i) => pts[i]),
      ix.map((i) => rs[i]),
      sides(rad),
    );

    if (dep === D) {
      if (!c.noLeaves && c.lpp > 0) {
        const m = Math.max(1, Math.round(c.lpp * dn));
        for (const i of ix) {
          if (i) {
            for (let j = 0; j < m; j++) addLeaf(pts[i], tangentAt(pts, i), 1, rl);
          }
        }
        for (let i = 0; i < 3; i++) addLeaf(pts[sg], tangentAt(pts, sg), 1.1, rl);
      }
    } else {
      if (!c.noLeaves && c.lpp > 0 && dep === D - 1 && D > 1) {
        for (const i of ix) {
          if (i >= Math.floor(pts.length * 0.55)) addLeaf(pts[i], tangentAt(pts, i), 1, rl);
        }
      }
      if (c.palm && !dep && c.fr) {
        for (let i = 0; i < c.fr; i++) {
          const az = (i / c.fr) * Math.PI * 2 + rc() * 0.3;
          grow(
            pts[sg],
            new THREE.Vector3(Math.cos(az) * 0.9, 0.35 + rc() * 0.45, Math.sin(az) * 0.9).normalize(),
            c.L[1] * (0.8 + rc() * 0.4),
            rs[sg] * 0.5,
            1,
            hashSeed(sd, 200 + i),
          );
        }
        return;
      }

      const N = Math.max(2, Math.round(c.K[dep] * (0.6 + 0.4 * dn))) + ((rc() * 2) | 0);
      for (let q = 0; q < N; q++) {
        if (c.snagChance && dep >= 1 && rc() < c.snagChance) continue;
        const k = (dep ? 0.2 + (0.75 * q) / N : c.k0 + ((0.98 - c.k0) * q) / N) + (rc() - 0.5) * 0.05;
        const i = Math.min(pts.length - 2, Math.floor(k * (pts.length - 1)));
        const tn = tangentAt(pts, i + 1);
        const ang = (dep ? 0.55 : c.a0 ? c.a0[0] : 0.7) + rc() * (dep ? 0.6 : c.a0 ? c.a0[1] : 0.6);
        const az = q * 2.399 + rc() * 0.8;
        const u = new THREE.Vector3().crossVectors(tn, Math.abs(tn.y) < 0.9 ? UP : XA).normalize();
        const w = new THREE.Vector3().crossVectors(tn, u);
        const pr = u.multiplyScalar(Math.cos(az)).addScaledVector(w, Math.sin(az));
        const cd = tn.clone().multiplyScalar(Math.cos(ang)).addScaledVector(pr, Math.sin(ang)).normalize();
        if (dep < 3 && cd.y < 0) cd.y *= -0.3;
        cd.normalize();

        const lenMul = c.snagChance && rc() < c.snagChance ? 0.48 + rc() * 0.25 : 0.75 + rc() * 0.5;
        grow(
          pts[i],
          cd,
          c.L[dep + 1] *
            lenMul *
            (dep ? 1.1 - k * 0.35 : c.cone ? 1.35 - k * 1.15 : 1.25 - k * 0.5),
          rs[i] * 0.6,
          dep + 1,
          hashSeed(sd, 100 + q),
        );
      }
    }
  }

  const sd0 = (r() * 4294967296) | 0;
  for (let s = 0; s < c.n; s++) {
    const a = (s / c.n) * Math.PI * 2 + r();
    const m = c.n > 1 ? 1 : 0;
    const tl = m ? 0.2 + r() * 0.45 : (c.lean || 0) * (0.6 + r() * 0.4);
    const d0 = new THREE.Vector3(
      Math.cos(a) * Math.sin(tl) + (r() - 0.5) * 0.1,
      Math.cos(tl),
      Math.sin(a) * Math.sin(tl) + (r() - 0.5) * 0.1,
    ).normalize();
    grow(
      new THREE.Vector3(Math.cos(a) * 0.04 * S * m, -0.02 * S, Math.sin(a) * 0.04 * S * m),
      d0,
      c.L[0] * (m ? 0.75 + r() * 0.5 : 1),
      c.rad,
      0,
      hashSeed(sd0, s),
    );
  }

  if (c.roots) {
    const RN = 5 + ((r() * 3) | 0);
    for (let i = 0; i < RN; i++) {
      const a = (i / RN) * Math.PI * 2 + r() * 0.5;
      const pts: THREE.Vector3[] = [];
      const rr: number[] = [];
      for (let j = 0; j <= 8; j++) {
        const k = j / 8;
        const aa = a + Math.sin(k * 3 + a) * 0.15;
        const dd = (0.55 + k * 1.7) * S;
        pts.push(new THREE.Vector3(Math.cos(aa) * dd, (0.5 * (1 - k) * (1 - k) - 0.05 - k * 0.1) * S, Math.sin(aa) * dd));
        rr.push((0.22 * (1 - k) + 0.02) * S);
      }
      sk.tube(pts, rr, det === 1 ? 5 : 8);
    }
  }

  const barkMat = mats.windify(
    new THREE.MeshStandardMaterial({
      map: mats.getBarkTexture(c.bark),
      normalMap: mats.getBarkNormal(c.bark),
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughness: 1,
      side: THREE.DoubleSide,
      color: new THREE.Color('#ffffff').lerp(
        new THREE.Color(BARK_COLORS[Math.floor(r() * 3)]),
        c.bark ? 0 : 0.3,
      ),
    }),
    o.type,
  );
  addMeshToParent(sk.buildGeometry(), barkMat, parent);

  if (!c.noLeaves && leaves.length > 0) {
    const cl = Boolean(c.cl);
    const lmt = mats.createLeafMaterial(o.type);
    if (cl) {
      const ctr = new THREE.Vector3();
      for (const l of leaves) ctr.add(l.p);
      ctr.divideScalar(leaves.length);
      let R = 0.01;
      for (const l of leaves) R = Math.max(R, l.p.distanceTo(ctr));
      lmt.map = mats.getClusterTexture();
      mats.canopyShade(lmt, ctr, R);
    }

    const lm = addInstancedToParent(
      cl ? bendGeo(0.9, 0.9, 0.12).translate(0, -0.4, 0) : bendGeo(0.3, 0.5, 0.09),
      lmt,
      leaves,
      parent,
    );
    if (lm) lm.userData.sway = true;
  }

  return {
    instances: leaves.length,
    objects: parent.children.length - b0,
  };
}

export function buildTree(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  if (o.species === 'oak') {
    return buildOakStudioTree(r, o, mats, parent);
  }

  const base: PlantSpec = {
    n: 1,
    rad: 0.3,
    G: [0.05, 0.14, 0.2, 0.26, 0.3, 0.3],
    T: [0.012, 0.03, 0.03, 0, -0.02, -0.03],
    K: [7, 5, 4, 3, 2],
    k0: 0.5,
    lpp: 2,
    ls: 1,
    roots: 1,
    flare: 1,
    L: [5.2, 2.8, 1.8, 1.1, 0.72, 0.45],
    lv: [4, 5, 6],
    ...(SPECIES_PRESETS[o.species] || {}),
  };

  if (base.palm) return buildPalm(r, o, mats, parent);

  const n = Math.min(base.L.length, base.lv[o.detail - 1]);
  const vh = 0.82 + r() * 0.36;
  const vw = 0.88 + r() * 0.3;
  const vl = Math.abs(r() - 0.5) * 0.3;

  return buildPlant(
    r,
    o,
    {
      ...base,
      lean: (base.lean || 0) + vl,
      L: base.L.slice(0, n).map((x, i) => x * o.size * (i ? vw : vh)),
      rad: base.rad * o.size * (0.92 + vw * 0.1),
    },
    mats,
    parent,
  );
}

export function buildBush(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const kind = o.bushSpecies || 'dense';

  if (kind === 'fern') {
    const S = o.size;
    const dn = o.density / 55;
    const det = o.detail;
    const b0 = parent.children.length;
    const frondCount = Math.max(6, Math.round([8, 12, 16][det - 1] * dn));
    const segs = det === 1 ? 6 : 9;
    const sk = new SkelBuilder();
    const fronds: InstanceItem[] = [];
    const pal = LEAF_PALETTES[o.palette];

    for (let f = 0; f < frondCount; f++) {
      const a = (f / frondCount) * Math.PI * 2 + (r() - 0.5) * 0.45;
      const layer = f % 3;
      const len = (0.95 + r() * 0.55) * S * (layer === 0 ? 1.05 : layer === 1 ? 0.88 : 0.72);
      const arch = 0.55 + layer * 0.2 + r() * 0.25;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const sideX = -dz;
      const sideZ = dx;
      const pts: THREE.Vector3[] = [];
      const rads: number[] = [];

      for (let i = 0; i <= segs; i++) {
        const k = i / segs;
        const reach = Math.sin(k * 1.35) * len * 0.85;
        const height = Math.pow(k, 0.78) * len * (1.05 - arch * 0.45) - Math.pow(k, 2.2) * len * arch * 0.35;
        pts.push(new THREE.Vector3(dx * reach, Math.max(0.03 * S, height), dz * reach));
        rads.push(0.022 * S * (1 - k * 0.85));
      }
      sk.tube(pts, rads, det === 1 ? 4 : 5);

      for (let i = 2; i < segs; i++) {
        const k = i / segs;
        const pt = pts[i];
        const tan = pts[Math.min(segs, i + 1)].clone().sub(pts[i - 1]).normalize();
        const pinnaScale = Math.sin(k * Math.PI) * (0.65 + (1 - k) * 0.45) * S;
        const baseCol = new THREE.Color(pal[Math.floor(r() * pal.length)]).multiplyScalar(0.85 + r() * 0.3);

        for (const s of [-1, 1]) {
          const dir = new THREE.Vector3(
            sideX * s * 0.85 + tan.x * 0.38,
            0.22 + tan.y * 0.25,
            sideZ * s * 0.85 + tan.z * 0.38,
          ).normalize();
          fronds.push({
            p: pt.clone(),
            q: orient(dir, UP),
            s: new THREE.Vector3(0.62 * pinnaScale, 1.05 * pinnaScale, 0.62 * pinnaScale),
            color: baseCol.clone().multiplyScalar(0.92 + r() * 0.16),
          });
        }
      }
    }

    const stemMat = mats.windify(
      new THREE.MeshStandardMaterial({ color: '#4c6d36', roughness: 0.88, side: THREE.DoubleSide }),
      o.type,
    );
    addMeshToParent(sk.buildGeometry(), stemMat, parent);

    const leafMat = mats.createLeafMaterial(o.type, mats.getBroadLeafTexture());
    const lm = addInstancedToParent(bendGeo(0.26, 0.48, 0.12), leafMat, fronds, parent);
    if (lm) lm.userData.sway = true;

    return {
      instances: fronds.length,
      objects: parent.children.length - b0,
    };
  }

  if (kind === 'dry') {
    const n = [3, 4, 5][o.detail - 1];
    return buildPlant(
      r,
      { ...o, palette: o.palette === 'forest' ? 'dry' : o.palette },
      {
        n: Math.round(4 + (1.8 * o.density) / 55),
        L: [1.35, 0.88, 0.56, 0.38, 0.24].slice(0, n).map((x) => x * o.size),
        rad: 0.042 * o.size,
        G: [0.18, 0.32, 0.42, 0.46, 0.48],
        T: [0.01, -0.02, -0.05, -0.08, -0.1],
        K: [4, 3, 2, 2],
        k0: 0.22,
        lpp: 0.55,
        ls: 0.48,
        roots: 0,
        flare: 0,
        lv: [3, 4, 5],
        lean: 0.18,
      },
      mats,
      parent,
    );
  }

  if (kind === 'dead') {
    const n = [3, 4, 5][o.detail - 1];
    return buildPlant(
      r,
      { ...o, palette: 'undead' },
      {
        bark: 'dead',
        n: Math.round(5 + (2.4 * o.density) / 55),
        L: [1.3, 0.86, 0.54, 0.36, 0.22].slice(0, n).map((x) => x * o.size),
        rad: 0.044 * o.size,
        G: [0.24, 0.38, 0.48, 0.52, 0.54],
        T: [0.012, -0.015, -0.04, -0.065, -0.08],
        K: [4, 3, 2, 2],
        k0: 0.24,
        lpp: 0,
        ls: 0.45,
        roots: 0,
        flare: 0,
        lv: [3, 4, 5],
        lean: 0.22,
        noLeaves: true,
        snagChance: 0.24,
      },
      mats,
      parent,
    );
  }

  const n = [3, 4, 5][o.detail - 1];
  const b0 = parent.children.length;
  const stats = buildPlant(
    r,
    o,
    {
      n: Math.round(5 + (2 * o.density) / 55),
      L: [1.25, 0.8, 0.5, 0.34, 0.22].slice(0, n).map((x) => x * o.size),
      rad: 0.035 * o.size,
      G: [0.1, 0.2, 0.26, 0.3, 0.3],
      T: [0.02, 0.02, 0, -0.02, -0.03],
      K: [4, 3, 3, 2],
      k0: 0.2,
      lpp: 1.5,
      ls: 0.65,
      roots: 0,
      flare: 0,
      lv: [3, 4, 5],
    },
    mats,
    parent,
  );

  if (kind === 'flowering') {
    const fPal = FLOWER_PALETTES[o.palette];
    const blossoms: InstanceItem[] = [];
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();

    for (let i = b0; i < parent.children.length; i++) {
      const obj = parent.children[i];
      if (!(obj as THREE.InstancedMesh).isInstancedMesh) continue;
      const inst = obj as THREE.InstancedMesh;
      const step = Math.max(2, Math.round(inst.count / Math.max(18, Math.round(28 * (o.density / 55)))));
      for (let idx = 0; idx < inst.count; idx += step) {
        inst.getMatrixAt(idx, m4);
        m4.decompose(pos, q, sc);
        if (pos.y < 0.25 * o.size) continue;
        const fCol = new THREE.Color(fPal[Math.floor(r() * fPal.length)]);
        for (let p = 0; p < 3; p++) {
          const dir = new THREE.Vector3((r() - 0.5) * 1.4, 0.45 + r() * 0.7, (r() - 0.5) * 1.4).normalize();
          blossoms.push({
            p: pos.clone().addScaledVector(dir, 0.07 * o.size),
            q: orient(dir, UP),
            s: new THREE.Vector3(1, 1, 1).multiplyScalar((0.75 + r() * 0.35) * o.size),
            color: fCol.clone().multiplyScalar(0.9 + r() * 0.22),
          });
        }
      }
    }

    if (blossoms.length) {
      const blossomMesh = addInstancedToParent(
        bendGeo(0.14, 0.2, 0.06),
        mats.windify(
          new THREE.MeshStandardMaterial({
            map: mats.getPetalTexture(),
            alphaTest: 0.45,
            side: THREE.DoubleSide,
            roughness: 0.55,
          }),
          o.type,
        ),
        blossoms,
        parent,
      );
      if (blossomMesh) blossomMesh.userData.sway = true;
      return {
        instances: stats.instances + blossoms.length,
        objects: parent.children.length - b0,
      };
    }
  }

  return stats;
}

export function buildFlower(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const kind = o.flowerSpecies || 'daisy';
  const S = o.size;
  const dn = o.density / 55;
  const det = o.detail;
  const b0 = parent.children.length;
  const n = Math.max(2, Math.round([3, 5, 7][det - 1] * dn));
  const sk = new SkelBuilder();
  const petals: InstanceItem[] = [];
  const centers: InstanceItem[] = [];
  const leaves: InstanceItem[] = [];
  const pal =
    kind === 'dead' && o.palette === 'forest' ? FLOWER_PALETTES.undead : FLOWER_PALETTES[o.palette];

  for (let f = 0; f < n; f++) {
    const a0 = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * 0.4 * S;
    const bx = Math.cos(a0) * rr;
    const bz = Math.sin(a0) * rr;
    const heightMul =
      kind === 'lavender'
        ? 1.35
        : kind === 'sunburst'
          ? 1.18
          : kind === 'bellflower'
            ? 1.05
            : kind === 'dead'
              ? 0.92
              : 1.0;
    const H = (0.7 + r() * 0.35) * S * heightMul;
    const isDroop = kind === 'bellflower' || kind === 'dead';
    const bd = isDroop ? 0.55 + r() * 0.42 : (r() - 0.5) * (kind === 'lavender' ? 0.16 : 0.4);
    const ba = isDroop ? a0 + (r() - 0.5) * 0.55 : r() * Math.PI * 2;
    const pts: THREE.Vector3[] = [];
    const rd: number[] = [];

    for (let i = 0; i <= 6; i++) {
      const k = i / 6;
      const archDrop = kind === 'dead' ? Math.pow(k, 2.4) * 0.34 * H : kind === 'bellflower' ? Math.pow(k, 3) * 0.22 * H : 0;
      pts.push(
        new THREE.Vector3(
          bx + Math.cos(ba) * bd * k * k * S,
          Math.max(0.05 * S, k * H - archDrop),
          bz + Math.sin(ba) * bd * k * k * S,
        ),
      );
      rd.push((kind === 'sunburst' ? 0.028 : 0.022) * S * (1 - k * 0.4));
    }

    sk.tube(pts, rd, det === 1 ? 4 : 6);
    const top = pts[6];
    const tn = top.clone().sub(pts[5]).normalize();
    const u = new THREE.Vector3().crossVectors(tn, Math.abs(tn.y) < 0.9 ? UP : XA).normalize();
    const w = new THREE.Vector3().crossVectors(tn, u);
    const col = new THREE.Color(pal[Math.floor(r() * pal.length)]);

    const leafCount = kind === 'bellflower' ? 4 : kind === 'dead' ? 2 : 3;
    const leafBaseColor = kind === 'dead' ? '#585648' : '#4f8a3c';
    for (let i = 0; i < leafCount; i++) {
      const dd = new THREE.Vector3(
        Math.cos(a0 + i * 2.1),
        kind === 'lavender' ? 0.8 : kind === 'dead' ? 0.18 : 0.55,
        Math.sin(a0 + i * 2.1),
      ).normalize();
      leaves.push({
        p: pts[kind === 'lavender' ? 1 : 1 + (i % 3)].clone(),
        q: orient(dd, UP),
        s: new THREE.Vector3(
          kind === 'lavender' ? 0.5 : kind === 'dead' ? 0.68 : 1,
          kind === 'lavender' ? 1.25 : kind === 'dead' ? 0.82 : 1,
          1,
        ).multiplyScalar(S * 0.8),
        color: new THREE.Color(leafBaseColor).multiplyScalar(0.8 + r() * 0.4),
      });
    }

    if (kind === 'dead') {
      const droopDir = tn.clone().add(new THREE.Vector3(0, -1.1, 0)).normalize();
      const du = new THREE.Vector3().crossVectors(droopDir, Math.abs(droopDir.y) < 0.9 ? UP : XA).normalize();
      const dw = new THREE.Vector3().crossVectors(droopDir, du);
      const pc = [4, 5, 6][det - 1];
      for (let i = 0; i < pc; i++) {
        const a = (i / pc) * Math.PI * 2 + (r() - 0.5) * 0.45;
        const dd = droopDir
          .clone()
          .multiplyScalar(0.82 + r() * 0.22)
          .addScaledVector(du.clone().multiplyScalar(Math.cos(a)).addScaledVector(dw, Math.sin(a)), 0.42 + r() * 0.2)
          .normalize();
        petals.push({
          p: top.clone(),
          q: orient(dd, droopDir),
          s: new THREE.Vector3(0.76, 1.1 + r() * 0.25, 0.8).multiplyScalar(S),
          color: col.clone().multiplyScalar(0.78 + r() * 0.28),
        });
      }
      centers.push({
        p: top.clone().addScaledVector(droopDir, 0.06 * S),
        q: orient(droopDir),
        s: new THREE.Vector3(0.045, 0.055, 0.045).multiplyScalar(S),
        color: '#2c2528',
      });
      continue;
    }

    if (kind === 'lavender') {
      const tiers = det === 1 ? 5 : det === 2 ? 7 : 9;
      for (let tIdx = 0; tIdx < tiers; tIdx++) {
        const frac = 0.54 + (tIdx / Math.max(1, tiers - 1)) * 0.46;
        const pFloat = frac * 6;
        const i0 = Math.min(5, Math.floor(pFloat));
        const anchor = pts[i0].clone().lerp(pts[i0 + 1], pFloat - i0);
        const buds = tIdx === tiers - 1 ? 3 : 4;
        for (let b = 0; b < buds; b++) {
          const ang = (b / buds) * Math.PI * 2 + tIdx * 0.9;
          const dir = tn
            .clone()
            .multiplyScalar(0.75)
            .addScaledVector(u, Math.cos(ang) * 0.65)
            .addScaledVector(w, Math.sin(ang) * 0.65)
            .normalize();
          petals.push({
            p: anchor.clone().addScaledVector(dir, 0.025 * S),
            q: orient(dir, tn),
            s: new THREE.Vector3(0.75, 0.72, 0.75).multiplyScalar(S * (1 - (tIdx / tiers) * 0.25)),
            color: col.clone().multiplyScalar(0.86 + r() * 0.24),
          });
        }
      }
      continue;
    }

    if (kind === 'bellflower') {
      const bellDir = tn.clone().add(new THREE.Vector3(0, -0.95, 0)).normalize();
      const bu = new THREE.Vector3().crossVectors(bellDir, Math.abs(bellDir.y) < 0.9 ? UP : XA).normalize();
      const bw = new THREE.Vector3().crossVectors(bellDir, bu);
      const pc = [5, 6, 7][det - 1];
      for (let i = 0; i < pc; i++) {
        const a = (i / pc) * Math.PI * 2;
        const dd = bellDir
          .clone()
          .multiplyScalar(0.85)
          .addScaledVector(bu.clone().multiplyScalar(Math.cos(a)).addScaledVector(bw, Math.sin(a)), 0.5)
          .normalize();
        petals.push({
          p: top.clone(),
          q: orient(dd, bellDir),
          s: new THREE.Vector3(1.15, 1.2, 1.15).multiplyScalar(S),
          color: col.clone().multiplyScalar(0.9 + r() * 0.2),
        });
      }
      centers.push({
        p: top.clone().addScaledVector(bellDir, 0.1 * S),
        q: orient(bellDir),
        s: new THREE.Vector3(0.04, 0.04, 0.04).multiplyScalar(S),
        color: '#f2d96b',
      });
      continue;
    }

    const addRing = (cnt: number, tilt: number, sc: number, mul: number, off: number) => {
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * Math.PI * 2 + off + (r() - 0.5) * 0.15;
        const dd = tn
          .clone()
          .multiplyScalar(Math.sin(tilt))
          .addScaledVector(u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)), Math.cos(tilt))
          .normalize();
        petals.push({
          p: top.clone(),
          q: orient(dd, tn),
          s: new THREE.Vector3(1, 1, 1).multiplyScalar(S * sc * (0.9 + r() * 0.2)),
          color: col.clone().multiplyScalar(mul * (0.9 + r() * 0.2)),
        });
      }
    };

    if (kind === 'sunburst') {
      const pc = [8, 11, 14][det - 1];
      addRing(pc, 0.12, 1.85, 1.0, 0);
      addRing(pc, 0.45, 1.55, 1.08, 0.28);
      centers.push({
        p: top.clone().addScaledVector(tn, 0.02 * S),
        q: orient(tn),
        s: new THREE.Vector3(0.11, 0.055, 0.11).multiplyScalar(S),
        color: '#3b2412',
      });
    } else {
      const pc = [6, 8, 11][det - 1];
      addRing(pc, 0.2, 1, 1, 0);
      addRing(pc - 1, 0.65, 0.8, 1.08, 0.4);
      centers.push({
        p: top.clone().addScaledVector(tn, 0.01 * S),
        q: orient(tn),
        s: new THREE.Vector3(0.06, 0.035, 0.06).multiplyScalar(S),
        color: '#7a4a22',
      });
    }
  }

  const stemMat = mats.windify(
    new THREE.MeshStandardMaterial({
      color: kind === 'dead' ? '#4a413b' : '#4f7f3d',
      roughness: kind === 'dead' ? 0.92 : 0.8,
      side: THREE.DoubleSide,
    }),
    o.type,
  );
  addMeshToParent(sk.buildGeometry(), stemMat, parent);

  const leafMesh = addInstancedToParent(bendGeo(0.3, 0.5, 0.09), mats.createLeafMaterial(o.type), leaves, parent);
  const petalMesh = addInstancedToParent(
    bendGeo(0.16, 0.26, 0.07),
    mats.windify(
      new THREE.MeshStandardMaterial({
        map: mats.getPetalTexture(),
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.55,
      }),
      o.type,
    ),
    petals,
    parent,
  );
  addInstancedToParent(
    new THREE.SphereGeometry(1, 10, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.8 }),
    centers,
    parent,
  );

  if (leafMesh) leafMesh.userData.sway = true;
  if (petalMesh) petalMesh.userData.sway = true;

  return {
    instances: petals.length + centers.length + leaves.length,
    objects: parent.children.length - b0,
  };
}

export function buildGrass(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const kind = o.grassSpecies || 'meadow';
  const S = o.size;
  const dn = o.density / 55;
  const det = o.detail;
  const baseCount =
    kind === 'sedge'
      ? Math.round([50, 90, 140][det - 1] * dn)
      : kind === 'reed' || kind === 'dead'
        ? Math.round([65, 120, 180][det - 1] * dn)
        : Math.round([90, 170, 260][det - 1] * dn);
  const sg = det === 1 ? 3 : 5;
  const pal = LEAF_PALETTES[o.palette];
  const deadStalkCols = ['#746e5f', '#5a564d', '#8c8676', '#4a4640'];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const R0 = (kind === 'sedge' ? 0.55 : kind === 'savannah' ? 0.85 : 0.75) * S;

  const subClusters =
    kind === 'savannah'
      ? [
          { x: -0.32 * S, z: -0.22 * S },
          { x: 0.34 * S, z: -0.15 * S },
          { x: 0.02 * S, z: 0.35 * S },
        ]
      : null;

  const plumeCol = new THREE.Color('#dec88a');

  for (let b = 0; b < baseCount; b++) {
    let x0 = 0;
    let z0 = 0;
    let radNorm = 0;

    if (subClusters) {
      const sc = subClusters[b % subClusters.length];
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(r()) * 0.24 * S;
      x0 = sc.x + Math.cos(a) * rr;
      z0 = sc.z + Math.sin(a) * rr;
      radNorm = rr / (0.24 * S);
    } else {
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(r()) * R0;
      x0 = Math.cos(a) * rr;
      z0 = Math.sin(a) * rr;
      radNorm = rr / R0;
    }

    const h =
      kind === 'reed'
        ? (0.9 + r() * 1.05) * S * (1 - radNorm * 0.22)
        : kind === 'dead'
          ? (0.45 + r() * 0.85) * S * (1 - radNorm * 0.25)
          : kind === 'sedge'
            ? (0.55 + r() * 0.65) * S * (1 - radNorm * 0.25)
            : kind === 'savannah'
              ? (0.3 + r() * 0.55) * S * (1 - radNorm * 0.3)
              : (0.35 + r() * 0.9) * S * (1 - radNorm * 0.35);

    const w =
      kind === 'sedge'
        ? (0.075 + r() * 0.05) * S
        : kind === 'reed' || kind === 'dead'
          ? (0.026 + r() * 0.02) * S
          : (0.035 + r() * 0.03) * S;

    const fc = kind === 'sedge' && Math.hypot(x0, z0) > 0.05 ? Math.atan2(z0, x0) + (r() - 0.5) * 0.45 : r() * Math.PI * 2;
    const ln =
      kind === 'sedge'
        ? (0.48 + r() * 0.45) * (0.65 + radNorm * 0.6)
        : kind === 'dead'
          ? 0.22 + r() * 0.65
          : kind === 'savannah'
            ? 0.06 + r() * 0.22
            : kind === 'reed'
              ? 0.08 + r() * 0.26
              : (0.1 + r() * 0.55) * (0.5 + radNorm);

    const isSeedPlume = kind === 'reed' && b % 3 === 0 && h > 1.2 * S;
    const isBrokenTip = kind === 'dead' && b % 3 === 0;
    const c =
      kind === 'dead'
        ? new THREE.Color(deadStalkCols[Math.floor(r() * deadStalkCols.length)])
            .lerp(new THREE.Color(pal[Math.floor(r() * pal.length)]), o.palette === 'undead' ? 0.35 : 0.12)
            .multiplyScalar(0.8 + r() * 0.3)
        : new THREE.Color(pal[Math.floor(r() * pal.length)])
            .lerp(new THREE.Color('#c2aa5e'), kind === 'savannah' ? 0.48 : 0)
            .multiplyScalar(0.85 + r() * 0.3);
    const cb = c.clone().multiplyScalar(0.42);

    const base = pos.length / 3;
    const fx = Math.cos(fc);
    const fz = Math.sin(fc);

    for (let i = 0; i <= sg; i++) {
      const k = i / sg;
      const kink = isBrokenTip && k > 0.55 ? (k - 0.55) * 1.45 : 0;
      const px = x0 + fx * (ln * h * k * k + kink * h * 0.45);
      const pz = z0 + fz * (ln * h * k * k + kink * h * 0.45);
      const py = Math.max(0.02 * S, h * k * (1 - 0.15 * ln * k) - kink * h * 0.62);
      let ww = w * (1 - k * 0.92) * 0.5;
      if (isSeedPlume && k > 0.72) {
        ww = w * (0.8 + Math.sin(((k - 0.72) / 0.28) * Math.PI) * 1.15);
      }
      const cc = cb.clone().lerp(isSeedPlume && k > 0.7 ? plumeCol : c, k);
      for (const s of [-1, 1]) {
        pos.push(px - fz * ww * s, py, pz + fx * ww * s);
        col.push(cc.r, cc.g, cc.b);
      }
    }

    for (let i = 0; i < sg; i++) {
      const a0 = base + i * 2;
      idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();

  const mesh = addMeshToParent(
    g,
    mats.windify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), o.type),
    parent,
  );
  mesh.userData.sway = true;
  return { instances: baseCount, objects: 1 };
}

function makeSculptedStone(
  rx: number,
  ry: number,
  rz: number,
  detailSubdiv: number,
  seed: number,
  jaggedness: number,
  stratify = false,
): THREE.BufferGeometry {
  const r = createRng(seed);
  const base = new THREE.IcosahedronGeometry(1, detailSubdiv);
  const g = base.toNonIndexed();
  base.dispose();

  const p1 = r() * Math.PI * 2;
  const p2 = r() * Math.PI * 2;
  const p3 = r() * Math.PI * 2;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = Math.sin(v.x * 2.4 + p1) * Math.cos(v.y * 2.1 + p2) * Math.sin(v.z * 2.3 + p3);
    const n2 = Math.sin((v.x + v.z) * 4.7 + p2) * 0.45 + Math.cos((v.y - v.x) * 5.2 + p1) * 0.35;
    let disp = 1 + n1 * jaggedness + n2 * jaggedness * 0.45;
    if (stratify) {
      const shelf = Math.sin(v.y * 7.5 + p3) * 0.12;
      disp += shelf;
    }
    v.multiplyScalar(disp);
    v.x *= rx;
    v.y *= ry;
    v.z *= rz;
    if (v.y < -ry * 0.38) {
      v.y = -ry * 0.38 + (v.y + ry * 0.38) * 0.25;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  g.computeVertexNormals();
  return g;
}

function makeMonolithSlab(
  w: number,
  h: number,
  d: number,
  detailSubdiv: number,
  seed: number,
): THREE.BufferGeometry {
  const r = createRng(seed);
  const segW = 2 + detailSubdiv;
  const segH = 4 + detailSubdiv * 2;
  const segD = 2;
  const box = new THREE.BoxGeometry(w, h, d, segW, segH, segD);
  box.translate(0, h * 0.46, 0);
  const g = box.toNonIndexed();
  box.dispose();

  const p1 = r() * Math.PI * 2;
  const p2 = r() * Math.PI * 2;
  const peakSide = (r() - 0.5) * 0.22;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const yn = THREE.MathUtils.clamp(v.y / h, 0, 1);
    // Taper gently toward top and chip edges
    const taper = 1 - yn * 0.16;
    v.x *= taper;
    v.z *= 1 - yn * 0.12;
    if (yn > 0.78) {
      const edgeFrac = Math.abs(v.x) / Math.max(0.01, w * 0.5 * taper);
      v.y -= edgeFrac * edgeFrac * h * (0.14 + peakSide * Math.sign(v.x));
    }
    const chip =
      Math.sin(v.y * 6.5 + p1) * Math.cos(v.x * 7.2 + p2) * 0.045 * w +
      Math.sin(v.z * 9.1 + v.y * 5.0 + p2) * 0.025 * w;
    v.x += chip;
    v.z += chip * 0.7;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  g.computeVertexNormals();
  return g;
}

export function buildRock(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const kind = o.rockSpecies || 'boulder';
  const S = o.size;
  const dn = o.density / 55;
  const det = o.detail;
  const subdiv = det === 1 ? 1 : det === 2 ? 2 : 3;

  const isUndead = o.palette === 'undead' || o.season === 'undead';
  const isWinter = o.season === 'winter';
  const isDry = o.palette === 'dry';

  const baseStoneHex = isUndead
    ? '#57575d'
    : isDry
      ? '#9b8b72'
      : o.palette === 'autumn'
        ? '#7b7268'
        : '#767a7d';
  const topAccentHex = isWinter
    ? '#dce5ea'
    : isUndead
      ? '#4b5a4d'
      : isDry
        ? '#b5a37e'
        : o.palette === 'fantasy'
          ? '#4b7e7f'
          : '#577b43';

  const baseCol = new THREE.Color(baseStoneHex).offsetHSL(o.hueJitter || 0, 0, 0);
  const topCol = new THREE.Color(topAccentHex).offsetHSL(o.hueJitter || 0, 0, 0);
  const darkCol = baseCol.clone().multiplyScalar(0.55);

  const pieces: THREE.BufferGeometry[] = [];
  const rotMat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const posVec = new THREE.Vector3();
  const scaleOne = new THREE.Vector3(1, 1, 1);

  const pushPiece = (geo: THREE.BufferGeometry, px: number, py: number, pz: number, rx: number, ry: number, rz: number) => {
    euler.set(rx, ry, rz);
    quat.setFromEuler(euler);
    posVec.set(px, py, pz);
    rotMat.compose(posVec, quat, scaleOne);
    geo.applyMatrix4(rotMat);
    pieces.push(geo);
  };

  if (kind === 'cliff') {
    const mainH = (1.65 + r() * 0.75) * S;
    const mainR = (0.78 + r() * 0.25) * S;
    pushPiece(
      makeSculptedStone(mainR, mainH, mainR * (0.75 + r() * 0.35), subdiv, (r() * 999999) | 0, 0.3, true),
      0,
      mainH * 0.34,
      0,
      (r() - 0.5) * 0.18,
      r() * Math.PI * 2,
      (r() - 0.5) * 0.18,
    );
    const flanks = Math.max(1, Math.round((2 + r() * 2) * dn));
    for (let i = 0; i < flanks; i++) {
      const a = (i / flanks) * Math.PI * 2 + r() * 0.6;
      const dist = mainR * (0.65 + r() * 0.55);
      const fh = mainH * (0.35 + r() * 0.38);
      const fr = mainR * (0.42 + r() * 0.32);
      pushPiece(
        makeSculptedStone(fr, fh, fr * (0.75 + r() * 0.4), Math.max(1, subdiv - 1), (r() * 999999) | 0, 0.28, true),
        Math.cos(a) * dist,
        fh * 0.3,
        Math.sin(a) * dist,
        (r() - 0.5) * 0.3,
        r() * Math.PI * 2,
        (r() - 0.5) * 0.3,
      );
    }
  } else if (kind === 'cluster') {
    const count = Math.max(4, Math.round([5, 8, 11][det - 1] * dn));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + r() * 0.5;
      const rad = i === 0 ? 0 : (0.32 + Math.sqrt(r()) * 0.72) * S;
      const sr = (i === 0 ? 0.48 : 0.18 + r() * 0.28) * S;
      const sy = sr * (0.45 + r() * 0.35);
      pushPiece(
        makeSculptedStone(sr * (0.9 + r() * 0.4), sy, sr * (0.85 + r() * 0.4), Math.max(1, subdiv - (i > 2 ? 1 : 0)), (r() * 999999) | 0, 0.16, false),
        Math.cos(a) * rad,
        sy * 0.35,
        Math.sin(a) * rad,
        (r() - 0.5) * 0.2,
        r() * Math.PI * 2,
        (r() - 0.5) * 0.2,
      );
    }
  } else if (kind === 'monolith') {
    const w = (0.68 + r() * 0.24) * S;
    const h = (1.65 + r() * 0.65) * S;
    const d = (0.26 + r() * 0.12) * S;
    pushPiece(
      makeMonolithSlab(w, h, d, subdiv, (r() * 999999) | 0),
      0,
      0,
      0,
      (r() - 0.5) * 0.14,
      r() * Math.PI * 2,
      (r() - 0.5) * 0.16,
    );
    const rubble = Math.max(2, Math.round(3 * dn));
    for (let i = 0; i < rubble; i++) {
      const a = r() * Math.PI * 2;
      const dist = (0.42 + r() * 0.52) * S;
      const sr = (0.16 + r() * 0.18) * S;
      pushPiece(
        makeSculptedStone(sr * 1.2, sr * 0.65, sr, 1, (r() * 999999) | 0, 0.22, false),
        Math.cos(a) * dist,
        sr * 0.25,
        Math.sin(a) * dist,
        0,
        r() * Math.PI * 2,
        0,
      );
    }
  } else {
    // boulder
    const rx = (0.82 + r() * 0.36) * S;
    const ry = (0.58 + r() * 0.28) * S;
    const rz = (0.76 + r() * 0.34) * S;
    pushPiece(
      makeSculptedStone(rx, ry, rz, subdiv, (r() * 999999) | 0, 0.24, false),
      0,
      ry * 0.34,
      0,
      (r() - 0.5) * 0.2,
      r() * Math.PI * 2,
      (r() - 0.5) * 0.2,
    );
    const satCount = Math.max(1, Math.round(2.5 * dn));
    for (let i = 0; i < satCount; i++) {
      const a = (i / satCount) * Math.PI * 2 + r() * 0.8;
      const dist = rx * (0.78 + r() * 0.35);
      const sr = (0.24 + r() * 0.22) * S;
      pushPiece(
        makeSculptedStone(sr * 1.15, sr * 0.72, sr, 1, (r() * 999999) | 0, 0.22, false),
        Math.cos(a) * dist,
        sr * 0.26,
        Math.sin(a) * dist,
        0,
        r() * Math.PI * 2,
        0,
      );
    }
  }

  const merged = mergeGeometries(pieces, false);
  pieces.forEach((p) => p.dispose());

  if (!merged) {
    return { instances: 0, objects: 0 };
  }

  const posAttr = merged.attributes.position as THREE.BufferAttribute;
  const normAttr = merged.attributes.normal as THREE.BufferAttribute;
  const vCount = posAttr.count;
  const colors = new Float32Array(vCount * 3);
  const cTmp = new THREE.Color();
  const mossAmount = kind === 'cluster' ? 0.25 : kind === 'cliff' ? 0.45 : 0.72;

  for (let i = 0; i < vCount; i++) {
    const py = posAttr.getY(i);
    const ny = normAttr.getY(i);
    const ao = THREE.MathUtils.smoothstep(py, -0.05 * S, 0.48 * S);
    const mossMix = THREE.MathUtils.smoothstep(ny, 0.38, 0.88) * mossAmount;
    cTmp.copy(darkCol).lerp(baseCol, ao).lerp(topCol, mossMix);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();

  const stoneMat = new THREE.MeshStandardMaterial({
    map: mats.getRockTexture(),
    normalMap: mats.getRockNormal(),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: kind === 'cluster' ? 0.78 : 0.92,
    metalness: 0.04,
    vertexColors: true,
  });

  addMeshToParent(merged, stoneMat, parent);
  return { instances: pieces.length, objects: 1 };
}

export type GeneratorFn = (
  rng: RngFn,
  options: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
) => BuildStats;

export const GENERATOR_REGISTRY: Record<AssetType, GeneratorFn> = {
  tree: buildTree,
  bush: buildBush,
  flower: buildFlower,
  grass: buildGrass,
  rock: buildRock,
  glb: () => ({ instances: 0, objects: 0 }),
};
