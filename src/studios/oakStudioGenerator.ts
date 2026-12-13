import * as THREE from 'three';
import {
  UP,
  XA,
  addInstancedToParent,
  addMeshToParent,
  bendGeo,
  orient,
  type InstanceItem,
} from '../core/GeometryUtils';
import { LEAF_PALETTES, MaterialManager } from '../core/MaterialManager';
import { createRng, hashSeed, type RngFn } from '../core/SeededRandom';
import type { BuildOptions } from '../types/lab';
import {
  DEFAULT_OAK_STUDIO_CONFIG,
  type CanopyShape,
  type TreeStudioConfig,
} from '../types/treeStudio';
import { getSeasonDensityScale, type BuildStats } from './plantGenerator';

interface WoodSample {
  point: THREE.Vector3;
  radius: number;
  damage?: number;
  tipHeartwood?: number;
}

class OakWoodBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  addTube(
    samples: WoodSample[],
    radialSegments: number,
    options: {
      twist: number;
      fissureDepth: number;
      barkIrregularity: number;
      baseColor: THREE.Color;
      mossAmount: number;
      baseGradient: number;
      woodDamage: number;
      knots: Array<{ pos: THREE.Vector3; radius: number; strength: number }>;
      isTrunkOrRoot: boolean;
      maxHeight: number;
    },
  ): void {
    const n = samples.length;
    if (n < 2) return;

    const t = samples[1].point.clone().sub(samples[0].point).normalize();
    const nn = new THREE.Vector3().crossVectors(t, Math.abs(t.y) < 0.99 ? UP : XA).normalize();
    const bb = new THREE.Vector3().crossVectors(t, nn);
    const baseVertex = this.positions.length / 3;
    const phase =
      Math.abs(
        Math.sin(samples[0].point.x * 12.9898 + samples[0].point.y * 78.233 + samples[0].point.z * 37.719),
      ) * 6.28;
    const uRepeat = Math.max(1, Math.round(samples[0].radius * 6));
    let arcLen = 0;

    const mossColor = new THREE.Color('#4d6b38');
    const darkBaseColor = options.baseColor.clone().multiplyScalar(0.55);
    const heartwoodColor = new THREE.Color('#c2a57a');
    const scarColor = new THREE.Color('#3b2c1f');
    const cTmp = new THREE.Color();

    for (let i = 0; i < n; i++) {
      const smp = samples[i];
      const k = i / (n - 1);

      if (i > 0) {
        arcLen += smp.point.distanceTo(samples[i - 1].point);
        const t2 = samples[Math.min(i + 1, n - 1)].point
          .clone()
          .sub(samples[i - 1].point)
          .normalize();
        const ax = new THREE.Vector3().crossVectors(t, t2);
        if (ax.lengthSq() > 1e-9) {
          nn.applyAxisAngle(ax.normalize(), Math.acos(THREE.MathUtils.clamp(t.dot(t2), -1, 1)));
        }
        t.copy(t2);
        bb.crossVectors(t, nn);
      }

      for (let j = 0; j <= radialSegments; j++) {
        const u = j / radialSegments;
        const angle = u * Math.PI * 2;
        const twistOffset = options.isTrunkOrRoot ? arcLen * options.twist * 0.45 : arcLen * options.twist * 0.12;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const nx = nn.x * ca + bb.x * sa;
        const ny = nn.y * ca + bb.y * sa;
        const nz = nn.z * ca + bb.z * sa;

        const fissureWave =
          Math.sin((angle + twistOffset) * 5 + phase + i * 0.45) * 0.055 * options.fissureDepth +
          Math.sin((angle - twistOffset * 0.6) * 9 + arcLen * 2.5) * 0.03 * options.barkIrregularity;

        const worldGuessX = smp.point.x + nx * smp.radius;
        const worldGuessY = smp.point.y + ny * smp.radius;
        const worldGuessZ = smp.point.z + nz * smp.radius;

        let knotBulge = 0;
        for (const kn of options.knots) {
          const dist = Math.hypot(
            worldGuessX - kn.pos.x,
            worldGuessY - kn.pos.y,
            worldGuessZ - kn.pos.z,
          );
          if (dist < kn.radius * 2.1) {
            const w = 1 - dist / (kn.radius * 2.1);
            knotBulge += w * w * kn.strength * smp.radius * 0.55;
          }
        }

        const damageIndent = (smp.damage || 0) * (0.28 + 0.25 * Math.sin(angle * 4 + arcLen * 5));
        const finalRad = Math.max(
          0.0025,
          smp.radius * (1 + fissureWave) + knotBulge - smp.radius * damageIndent * 0.55,
        );

        const px = smp.point.x + nx * finalRad;
        const py = smp.point.y + ny * finalRad;
        const pz = smp.point.z + nz * finalRad;
        this.positions.push(px, py, pz);
        this.normals.push(nx, ny, nz);
        this.uvs.push(u * uRepeat, arcLen * 1.25);

        // Vertex color shading: base color + fissure crevice depth + base gradient + moss + damage/heartwood
        cTmp.copy(options.baseColor);
        const barkLight = THREE.MathUtils.clamp(0.92 + fissureWave * 1.4, 0.65, 1.15);
        cTmp.multiplyScalar(barkLight);

        if (options.baseGradient > 0) {
          const hNorm = THREE.MathUtils.clamp(py / Math.max(1.2, options.maxHeight * 0.42), 0, 1);
          const gradBlend = (1 - hNorm) * (1 - hNorm) * options.baseGradient * 0.72;
          cTmp.lerp(darkBaseColor, gradBlend);
        }

        if (options.mossAmount > 0) {
          const upBias = THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1);
          const lowBias = THREE.MathUtils.clamp(1 - py / Math.max(1.5, options.maxHeight * 0.65), 0.1, 1);
          const patchNoise = 0.5 + 0.5 * Math.sin(px * 3.1 + py * 2.2 + pz * 2.7);
          const mossMix = THREE.MathUtils.clamp(
            options.mossAmount * upBias * lowBias * patchNoise * 0.85,
            0,
            0.78,
          );
          cTmp.lerp(mossColor, mossMix);
        }

        const dmg = Math.max(smp.damage || 0, options.woodDamage * 0.35 * Math.max(0, Math.sin(py * 2.9 + angle * 2)));
        if (dmg > 0.05) {
          cTmp.lerp(scarColor, THREE.MathUtils.clamp(dmg * 0.5, 0, 0.6));
        }

        if (smp.tipHeartwood && k > 0.82) {
          const hwMix = ((k - 0.82) / 0.18) * smp.tipHeartwood;
          cTmp.lerp(heartwoodColor, THREE.MathUtils.clamp(hwMix, 0, 0.92));
        }

        this.colors.push(cTmp.r, cTmp.g, cTmp.b);
      }
    }

    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < radialSegments; j++) {
        const a = baseVertex + i * (radialSegments + 1) + j;
        const b = a + radialSegments + 1;
        this.indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  buildGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

interface CanopyProfileMods {
  widthMul: number;
  heightMul: number;
  droopBias: number;
  spreadBias: number;
  leafDensityMul: number;
  irregularMul: number;
}

function getCanopyProfile(shape: CanopyShape): CanopyProfileMods {
  switch (shape) {
    case 'wide':
      return { widthMul: 1.28, heightMul: 0.88, droopBias: 0.04, spreadBias: 0.22, leafDensityMul: 1.0, irregularMul: 1.0 };
    case 'tall':
      return { widthMul: 0.82, heightMul: 1.3, droopBias: -0.1, spreadBias: -0.18, leafDensityMul: 1.0, irregularMul: 0.95 };
    case 'irregular':
      return { widthMul: 1.1, heightMul: 1.04, droopBias: 0.06, spreadBias: 0.14, leafDensityMul: 0.92, irregularMul: 1.65 };
    case 'dense':
      return { widthMul: 1.02, heightMul: 1.0, droopBias: 0.02, spreadBias: 0.04, leafDensityMul: 1.38, irregularMul: 0.85 };
    case 'sparse':
      return { widthMul: 1.05, heightMul: 1.0, droopBias: 0.03, spreadBias: 0.08, leafDensityMul: 0.62, irregularMul: 1.15 };
    case 'drooping':
      return { widthMul: 1.14, heightMul: 0.94, droopBias: 0.28, spreadBias: 0.15, leafDensityMul: 1.05, irregularMul: 1.1 };
    case 'rounded':
    default:
      return { widthMul: 1.0, heightMul: 1.0, droopBias: 0.0, spreadBias: 0.0, leafDensityMul: 1.0, irregularMul: 1.0 };
  }
}

export function buildOakStudioTree(
  r: RngFn,
  o: BuildOptions,
  mats: MaterialManager,
  parent: THREE.Object3D,
): BuildStats {
  const cfg: TreeStudioConfig = o.treeStudio || DEFAULT_OAK_STUDIO_CONFIG;
  const S = o.size;
  const det = o.detail; // 1=LOD2, 2=LOD1, 3=LOD0
  const detScale = [0.42, 0.72, 1.0][det - 1];
  const dn = (o.density / 55) * getSeasonDensityScale(o.season);
  const b0 = parent.children.length;

  const masterSeed = Math.floor(r() * 4294967296);
  const rTrunk = createRng(hashSeed(masterSeed, 11));
  const rRoots = createRng(hashSeed(masterSeed, 23));
  const rCanopy = createRng(hashSeed(masterSeed, 37));
  const rDetails = createRng(hashSeed(masterSeed, 53));

  const profile = getCanopyProfile(cfg.canopy.shape);
  const pal = LEAF_PALETTES[o.palette];
  const bloom = o.season === 'spring';

  const wood = new OakWoodBuilder();
  const barkBaseColor = new THREE.Color(cfg.bark.color);

  // 1. Trunk construction
  const trunkHeight = cfg.trunk.height * S * (0.9 + rTrunk() * 0.2) * (0.7 + 0.3 * cfg.canopy.height * profile.heightMul);
  const trunkRadius = cfg.trunk.radius * S;
  const trunkSegs = [6, 10, 14][det - 1];
  const trunkRadial = [6, 9, 13][det - 1];

  const bendAz = rTrunk() * Math.PI * 2;
  const bendDirX = Math.cos(bendAz);
  const bendDirZ = Math.sin(bendAz);

  const trunkSamples: WoodSample[] = [];
  const trunkCur = new THREE.Vector3(0, -0.06 * S, 0);
  const trunkDir = new THREE.Vector3(0, 1, 0);

  // Generate localized knots & damage centers along trunk
  const knots: Array<{ pos: THREE.Vector3; radius: number; strength: number }> = [];
  const scarSpots: Array<{ t: number; width: number; intensity: number }> = [];

  for (let i = 0; i < cfg.trunk.damage * 4; i++) {
    scarSpots.push({
      t: 0.15 + rTrunk() * 0.72,
      width: 0.08 + rTrunk() * 0.1,
      intensity: 0.4 + cfg.trunk.damage * 0.6,
    });
  }

  for (let i = 0; i <= trunkSegs; i++) {
    const k = i / trunkSegs;
    const wiggle = cfg.trunk.irregularity * 0.14;
    if (i > 0) {
      trunkDir.x += bendDirX * cfg.trunk.bend * 0.14 + (rTrunk() - 0.5) * wiggle;
      trunkDir.z += bendDirZ * cfg.trunk.bend * 0.14 + (rTrunk() - 0.5) * wiggle;
      trunkDir.y = Math.max(0.55, trunkDir.y);
      trunkDir.normalize();
      trunkCur.addScaledVector(trunkDir, trunkHeight / trunkSegs);
    }

    const taperFactor = 1 - k * cfg.trunk.taper;
    const flareFactor = 1 + Math.pow(Math.max(0, 1 - k * 2.8), 2.4) * cfg.trunk.baseFlare * 0.58;
    const rad = Math.max(0.03 * S, trunkRadius * taperFactor * flareFactor);

    let dmg = 0;
    for (const sc of scarSpots) {
      const dist = Math.abs(k - sc.t);
      if (dist < sc.width) {
        dmg = Math.max(dmg, (1 - dist / sc.width) * sc.intensity);
      }
    }

    trunkSamples.push({
      point: trunkCur.clone(),
      radius: rad,
      damage: dmg,
    });
  }

  for (let kIdx = 0; kIdx < cfg.trunk.knots; kIdx++) {
    const kt = 0.14 + rTrunk() * 0.72;
    const sIdx = Math.min(trunkSamples.length - 1, Math.floor(kt * (trunkSamples.length - 1)));
    const sPt = trunkSamples[sIdx];
    const kAngle = rTrunk() * Math.PI * 2;
    const offset = new THREE.Vector3(Math.cos(kAngle), 0, Math.sin(kAngle)).multiplyScalar(sPt.radius * 0.82);
    knots.push({
      pos: sPt.point.clone().add(offset),
      radius: sPt.radius * (0.45 + rTrunk() * 0.4),
      strength: 0.7 + rTrunk() * 0.7,
    });
  }

  const woodSharedOpts = {
    twist: cfg.trunk.twist,
    fissureDepth: cfg.bark.fissureDepth,
    barkIrregularity: cfg.bark.irregularity,
    baseColor: barkBaseColor,
    mossAmount: cfg.bark.moss,
    baseGradient: cfg.bark.baseGradient,
    woodDamage: cfg.bark.woodDamage,
    knots,
    maxHeight: trunkHeight,
  };

  wood.addTube(trunkSamples, trunkRadial, {
    ...woodSharedOpts,
    isTrunkOrRoot: true,
  });

  // 2. Buttress & secondary roots
  const rootEndpoints: THREE.Vector3[] = [];

  if (cfg.roots.enabled) {
    const primaryRoots = Math.max(2, Math.round(cfg.roots.primaryCount * (det === 1 ? 0.65 : 1)));
    const rootSteps = det === 1 ? 5 : 8;
    const rootSides = det === 1 ? 5 : 7;

    for (let i = 0; i < primaryRoots; i++) {
      const baseAngle = (i / primaryRoots) * Math.PI * 2 + (rRoots() - 0.5) * (0.5 / primaryRoots) * 3;
      const rootLen = cfg.roots.length * cfg.roots.spread * S * (0.8 + rRoots() * 0.42);
      const startH = (0.28 + cfg.roots.surfaceExposure * 0.48) * S;
      const samples: WoodSample[] = [];
      let curAngle = baseAngle;

      for (let j = 0; j <= rootSteps; j++) {
        const k = j / rootSteps;
        curAngle += (rRoots() - 0.5) * 0.14;
        const reach = (trunkRadius * 0.48 + k * rootLen);
        const arch = Math.pow(1 - k, 1.8) * startH;
        const plunge = -0.06 * S - k * (0.14 - cfg.roots.surfaceExposure * 0.09) * S;
        const pos = new THREE.Vector3(
          Math.cos(curAngle) * reach,
          arch + plunge,
          Math.sin(curAngle) * reach,
        );
        const rad = Math.max(0.015 * S, cfg.roots.thickness * S * (1 - k * 0.88));
        samples.push({ point: pos, radius: rad });
      }

      wood.addTube(samples, rootSides, { ...woodSharedOpts, isTrunkOrRoot: true });
      rootEndpoints.push(samples[Math.floor(samples.length * 0.65)].point.clone());

      // Secondary fork roots
      const secCount = det === 1 ? 0 : cfg.roots.secondaryCount;
      for (let sIdx = 0; sIdx < secCount; sIdx++) {
        const anchorIdx = Math.min(samples.length - 2, 2 + Math.floor(rRoots() * (samples.length - 3)));
        const anchor = samples[anchorIdx];
        const forkSign = sIdx % 2 === 0 ? 1 : -1;
        const forkAngle = baseAngle + forkSign * (0.42 + rRoots() * 0.4);
        const forkLen = rootLen * (0.42 + rRoots() * 0.26);
        const secSamples: WoodSample[] = [];
        for (let m = 0; m <= 5; m++) {
          const mk = m / 5;
          const pos = anchor.point
            .clone()
            .add(
              new THREE.Vector3(
                Math.cos(forkAngle) * forkLen * mk,
                -mk * 0.1 * S + Math.sin(mk * Math.PI) * 0.04 * S * cfg.roots.surfaceExposure,
                Math.sin(forkAngle) * forkLen * mk,
              ),
            );
          secSamples.push({
            point: pos,
            radius: Math.max(0.008 * S, anchor.radius * 0.72 * (1 - mk * 0.86)),
          });
        }
        wood.addTube(secSamples, 5, { ...woodSharedOpts, isTrunkOrRoot: true });
      }
    }
  }

  // Extra fine surface root tendrils
  if (cfg.details.extraRoots && det > 1) {
    const extraCount = 8;
    for (let i = 0; i < extraCount; i++) {
      const a = (i / extraCount) * Math.PI * 2 + rDetails() * 0.6;
      const dist0 = trunkRadius * 0.9;
      const len = (1.1 + rDetails() * 1.4) * S * cfg.roots.spread * 0.7;
      const tSamples: WoodSample[] = [];
      for (let j = 0; j <= 6; j++) {
        const k = j / 6;
        const aa = a + Math.sin(k * 5 + i) * 0.25;
        const d = dist0 + len * k;
        tSamples.push({
          point: new THREE.Vector3(Math.cos(aa) * d, Math.max(-0.04 * S, 0.05 * S * (1 - k * 1.3)), Math.sin(aa) * d),
          radius: Math.max(0.005 * S, 0.04 * S * (1 - k * 0.85)),
        });
      }
      wood.addTube(tSamples, 4, { ...woodSharedOpts, isTrunkOrRoot: true });
    }
  }

  // 3. Canopy spatial void pockets (for canopy.gaps)
  const gapCenters: Array<{ pos: THREE.Vector3; radius: number }> = [];
  if (cfg.canopy.gaps > 0.03) {
    const gapCount = Math.round(2 + cfg.canopy.gaps * 6);
    const crownMidY = trunkHeight * (0.62 + cfg.canopy.height * 0.35);
    for (let i = 0; i < gapCount; i++) {
      const ga = rCanopy() * Math.PI * 2;
      const gr = (0.8 + rCanopy() * 2.1) * S * cfg.canopy.width * profile.widthMul;
      const gy = crownMidY + (rCanopy() - 0.45) * 2.4 * S * cfg.canopy.height * profile.heightMul;
      gapCenters.push({
        pos: new THREE.Vector3(Math.cos(ga) * gr, gy, Math.sin(ga) * gr),
        radius: (0.45 + cfg.canopy.gaps * 1.15) * S,
      });
    }
  }

  const inCanopyGap = (pt: THREE.Vector3): boolean => {
    for (const gp of gapCenters) {
      if (pt.distanceTo(gp.pos) < gp.radius) return true;
    }
    return false;
  };

  // 4. Multi-level branching + foliage placement
  const leaves: InstanceItem[] = [];
  const maxDepth = Math.max(2, Math.min(det === 1 ? 3 : 5, cfg.branches.levels));
  const useClusterScale = cfg.leaves.shape === 'cluster' ? 1.55 : cfg.leaves.shape === 'broad' ? 1.28 : 1.12;
  const leafBaseScale = S * cfg.leaves.size * useClusterScale * [1.35, 1.12, 1.0][det - 1];
  const colorVar = cfg.leaves.colorVariation;

  const pushLeafCluster = (pos: THREE.Vector3, tangent: THREE.Vector3, scaleMul: number, rl: RngFn) => {
    if (inCanopyGap(pos)) return;
    const spreadVec = new THREE.Vector3(rl() - 0.5, rl() - 0.5, rl() - 0.5).multiplyScalar(
      0.34 * cfg.leaves.clusterSpread * S,
    );
    const leafPos = pos.clone().add(spreadVec);

    const dir = new THREE.Vector3(rl() - 0.5, rl() - 0.42, rl() - 0.5)
      .normalize()
      .addScaledVector(tangent, 0.72)
      .normalize();
    dir.y = Math.max(dir.y, -0.45);
    dir.normalize();

    const baseHex =
      bloom && rl() < 0.18
        ? rl() < 0.5
          ? '#f3b8cc'
          : '#ffd9e3'
        : pal[Math.floor(rl() * pal.length)];

    const shade = 1 - colorVar * 0.32 + rl() * colorVar * 0.64;
    const hueShift = (o.hueJitter || 0) + (rl() - 0.5) * colorVar * 0.055;
    const col = new THREE.Color(baseHex).multiplyScalar(shade).offsetHSL(hueShift, 0, 0);

    leaves.push({
      p: leafPos,
      q: orient(dir).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rl() * Math.PI * 2)),
      s: new THREE.Vector3(1, 1, 1).multiplyScalar(leafBaseScale * scaleMul * (0.76 + rl() * 0.48)),
      color: col,
    });
  };

  const sampleTrunkAt = (k: number): { pos: THREE.Vector3; rad: number; dir: THREE.Vector3 } => {
    const fIdx = THREE.MathUtils.clamp(k, 0, 1) * (trunkSamples.length - 1);
    const i0 = Math.min(trunkSamples.length - 2, Math.floor(fIdx));
    const frac = fIdx - i0;
    const pos = trunkSamples[i0].point.clone().lerp(trunkSamples[i0 + 1].point, frac);
    const rad = THREE.MathUtils.lerp(trunkSamples[i0].radius, trunkSamples[i0 + 1].radius, frac);
    const dir = trunkSamples[i0 + 1].point.clone().sub(trunkSamples[i0].point).normalize();
    return { pos, rad, dir };
  };

  const growBranch = (
    startPos: THREE.Vector3,
    startDir: THREE.Vector3,
    length: number,
    radius: number,
    depth: number,
    seed: number,
  ): void => {
    const rb = createRng(seed);
    const rl = createRng(hashSeed(seed, 101));
    const rc = createRng(hashSeed(seed, 203));

    const isBroken = depth >= 1 && depth < maxDepth && rb() < cfg.branches.brokenChance;
    const actualLength = isBroken ? length * (0.28 + rb() * 0.25) : length;
    const segs = isBroken ? 4 : Math.max(3, Math.round((actualLength / S) * (det === 1 ? 2.5 : 4.2)));
    const sides = radius > 0.06 * S ? [5, 7, 10][det - 1] : [3, 4, 6][det - 1];

    const samples: WoodSample[] = [{ point: startPos.clone(), radius, tipHeartwood: isBroken ? 1 : 0 }];
    const cur = startPos.clone();
    const dir = startDir.clone().normalize();
    const irr = (cfg.branches.irregularity + cfg.canopy.irregularity * 0.45) * profile.irregularMul * 0.26;
    const droopTotal = cfg.branches.droop + profile.droopBias;

    for (let i = 1; i <= segs; i++) {
      const k = i / segs;
      dir.x += (rb() - 0.5) * irr;
      dir.z += (rb() - 0.5) * irr;
      dir.y += (rb() - 0.5) * irr * 0.6 - droopTotal * 0.08 * (0.5 + k) + (depth === 1 ? 0.025 : 0);
      // Horizontal canopy width vs height stretch
      dir.x *= 0.96 + 0.04 * cfg.canopy.width * profile.widthMul;
      dir.z *= 0.96 + 0.04 * cfg.canopy.width * profile.widthMul;
      dir.y *= 0.96 + 0.04 * cfg.canopy.height * profile.heightMul;
      dir.normalize();

      cur.addScaledVector(dir, actualLength / segs);
      const radTaper = isBroken ? 1 - k * 0.35 : 1 - k * 0.68;
      samples.push({
        point: cur.clone(),
        radius: Math.max(0.004 * S, radius * radTaper),
        tipHeartwood: isBroken ? 1 : 0,
      });
    }

    wood.addTube(samples, sides, { ...woodSharedOpts, isTrunkOrRoot: false });

    if (isBroken) return;

    const leafFill =
      dn *
      cfg.canopy.density *
      cfg.leaves.density *
      profile.leafDensityMul *
      detScale;

    if (depth >= maxDepth) {
      const clusterCount = Math.max(1, Math.round(2.4 * leafFill));
      for (let i = 1; i < samples.length; i++) {
        const tang = samples[i].point.clone().sub(samples[i - 1].point).normalize();
        for (let c = 0; c < clusterCount; c++) {
          pushLeafCluster(samples[i].point, tang, 0.92, rl);
        }
      }
      const endTang = samples[samples.length - 1].point
        .clone()
        .sub(samples[samples.length - 2].point)
        .normalize();
      for (let c = 0; c < Math.max(2, Math.round(2.8 * leafFill)); c++) {
        pushLeafCluster(samples[samples.length - 1].point, endTang, 1.08, rl);
      }
      return;
    }

    if (depth === maxDepth - 1) {
      const midStart = Math.floor(samples.length * 0.45);
      const tang = samples[samples.length - 1].point.clone().sub(samples[0].point).normalize();
      for (let i = midStart; i < samples.length; i++) {
        if (rl() < Math.min(0.95, 0.45 * leafFill)) {
          pushLeafCluster(samples[i].point, tang, 0.85, rl);
        }
      }
    }

    const baseChildren = depth === 1 ? 4.4 : depth === 2 ? 3.4 : 2.5;
    const childCount = Math.max(
      2,
      Math.round(baseChildren * cfg.branches.branchDensity * (0.7 + 0.3 * detScale)) + (rc() < 0.4 ? 1 : 0),
    );
    const childBaseLen =
      actualLength *
      (0.58 + 0.14 * cfg.branches.lengthScale) *
      (depth === 1 ? 0.72 : 0.66);

    for (let q = 0; q < childCount; q++) {
      const k = 0.25 + (0.72 * q) / Math.max(1, childCount - 1) + (rc() - 0.5) * 0.08;
      const idx = Math.min(samples.length - 2, Math.max(1, Math.floor(k * (samples.length - 1))));
      const tang = samples[idx + 1].point.clone().sub(samples[Math.max(0, idx - 1)].point).normalize();
      const spread = THREE.MathUtils.clamp(
        cfg.branches.spreadAngle + profile.spreadBias * 0.5 + (rc() - 0.5) * 0.35,
        0.25,
        1.42,
      );
      const az = q * 2.39996 + rc() * 0.85;
      const u = new THREE.Vector3().crossVectors(tang, Math.abs(tang.y) < 0.9 ? UP : XA).normalize();
      const w = new THREE.Vector3().crossVectors(tang, u);
      const pr = u.multiplyScalar(Math.cos(az)).addScaledVector(w, Math.sin(az));
      const cDir = tang.clone().multiplyScalar(Math.cos(spread)).addScaledVector(pr, Math.sin(spread)).normalize();
      if (depth <= 2 && cDir.y < -0.15) cDir.y = -0.15;
      cDir.normalize();

      growBranch(
        samples[idx].point,
        cDir,
        childBaseLen * (0.78 + rc() * 0.44),
        samples[idx].radius * cfg.branches.thicknessRatio,
        depth + 1,
        hashSeed(seed, 300 + q),
      );
    }
  };

  // Primary boughs emerging from upper trunk crownStart -> 1.0
  const primaryCount = Math.max(3, Math.round(cfg.branches.primaryCount * (det === 1 ? 0.75 : 1)));
  const primaryLenBase = 2.85 * S * cfg.branches.lengthScale * cfg.canopy.width * profile.widthMul;

  for (let b = 0; b < primaryCount; b++) {
    const k = THREE.MathUtils.clamp(
      cfg.branches.crownStart + ((0.98 - cfg.branches.crownStart) * b) / Math.max(1, primaryCount - 1) + (rCanopy() - 0.5) * 0.06,
      0.22,
      0.99,
    );
    const anchor = sampleTrunkAt(k);
    const az = b * 2.39996 + rCanopy() * 0.65;
    const spread = THREE.MathUtils.clamp(
      cfg.branches.spreadAngle + profile.spreadBias + (1 - k) * 0.25 + (rCanopy() - 0.5) * 0.22,
      0.32,
      1.35,
    );

    const u = new THREE.Vector3().crossVectors(anchor.dir, Math.abs(anchor.dir.y) < 0.9 ? UP : XA).normalize();
    const w = new THREE.Vector3().crossVectors(anchor.dir, u);
    const radial = u.multiplyScalar(Math.cos(az)).addScaledVector(w, Math.sin(az));
    const bDir = anchor.dir
      .clone()
      .multiplyScalar(Math.cos(spread))
      .addScaledVector(radial, Math.sin(spread))
      .normalize();

    const lenScaleByHeight = 1.18 - k * 0.44;
    growBranch(
      anchor.pos,
      bDir,
      primaryLenBase * lenScaleByHeight * (0.85 + rCanopy() * 0.32),
      anchor.rad * cfg.branches.thicknessRatio,
      1,
      hashSeed(masterSeed, 500 + b),
    );
  }

  // Crown apex bough so the top never terminates abruptly
  const apex = sampleTrunkAt(1);
  growBranch(
    apex.pos,
    apex.dir.clone().add(new THREE.Vector3((rCanopy() - 0.5) * 0.18, 0.35, (rCanopy() - 0.5) * 0.18)).normalize(),
    primaryLenBase * 0.68 * cfg.canopy.height * profile.heightMul,
    apex.rad * (cfg.branches.thicknessRatio + 0.08),
    1,
    hashSeed(masterSeed, 777),
  );

  // Fallen branches on the ground (optional detail)
  if (cfg.details.fallenBranches && det > 1) {
    const twigCount = 3 + Math.floor(rDetails() * 3);
    for (let i = 0; i < twigCount; i++) {
      const a = rDetails() * Math.PI * 2;
      const dist = (1.0 + rDetails() * 1.9) * S;
      const dirA = rDetails() * Math.PI * 2;
      const len = (0.55 + rDetails() * 0.8) * S;
      const p0 = new THREE.Vector3(Math.cos(a) * dist, 0.03 * S, Math.sin(a) * dist);
      const tSamples: WoodSample[] = [];
      for (let j = 0; j <= 4; j++) {
        const k = j / 4;
        tSamples.push({
          point: p0
            .clone()
            .add(new THREE.Vector3(Math.cos(dirA + k * 0.3) * len * k, Math.sin(k * Math.PI) * 0.025 * S, Math.sin(dirA + k * 0.3) * len * k)),
          radius: 0.038 * S * (1 - k * 0.65),
          tipHeartwood: 0.4,
        });
      }
      wood.addTube(tSamples, 4, { ...woodSharedOpts, isTrunkOrRoot: false });
    }
  }

  // 5. Bark Mesh
  const barkMat = mats.windify(
    new THREE.MeshStandardMaterial({
      map: mats.getBarkTexture('oak'),
      normalMap: mats.getBarkNormal('oak'),
      normalScale: new THREE.Vector2(
        0.75 + cfg.bark.fissureDepth * 0.65,
        0.75 + cfg.bark.fissureDepth * 0.65,
      ),
      roughness: cfg.bark.roughness,
      vertexColors: true,
      side: THREE.DoubleSide,
    }),
    o.type,
  );
  addMeshToParent(wood.buildGeometry(), barkMat, parent);

  // 6. Leaves Instanced Mesh
  const leafTexture =
    cfg.leaves.shape === 'oak_lobed'
      ? mats.getOakLobedLeafTexture()
      : cfg.leaves.shape === 'broad'
        ? mats.getBroadLeafTexture()
        : mats.getClusterTexture();

  const leafMat = mats.createLeafMaterial(o.type, leafTexture);
  if (leaves.length) {
    const ctr = new THREE.Vector3();
    for (const l of leaves) ctr.add(l.p);
    ctr.divideScalar(leaves.length);
    let maxR = 0.01;
    for (const l of leaves) maxR = Math.max(maxR, l.p.distanceTo(ctr));
    mats.canopyShade(leafMat, ctr, maxR, cfg.leaves.innerShadow);
  }

  const leafGeo =
    cfg.leaves.shape === 'cluster'
      ? bendGeo(0.92, 0.92, 0.12).translate(0, -0.4, 0)
      : bendGeo(0.84, 0.94, 0.14).translate(0, -0.36, 0);

  const leafMesh = addInstancedToParent(leafGeo, leafMat, leaves, parent);
  if (leafMesh) leafMesh.userData.sway = true;

  let extraInstances = 0;

  // 7. Optional Environmental Details (skipped at LOD2 = detail 1)
  if (det > 1) {
    if (cfg.details.fallenLeaves && o.season !== 'winter') {
      const fallen: InstanceItem[] = [];
      const flCount = Math.round((16 + o.density * 0.28) * (det === 3 ? 1 : 0.6));
      for (let i = 0; i < flCount; i++) {
        const a = rDetails() * Math.PI * 2;
        const rad = (0.7 + Math.sqrt(rDetails()) * 2.5) * S * cfg.canopy.width;
        const fx = Math.cos(a) * rad;
        const fz = Math.sin(a) * rad;
        const rotY = rDetails() * Math.PI * 2;
        const qFlat = new THREE.Quaternion()
          .setFromAxisAngle(UP, rotY)
          .multiply(new THREE.Quaternion().setFromAxisAngle(XA, Math.PI * 0.46 + (rDetails() - 0.5) * 0.12));
        const col = new THREE.Color(pal[Math.floor(rDetails() * pal.length)])
          .multiplyScalar(0.65 + rDetails() * 0.3)
          .offsetHSL((o.hueJitter || 0) - 0.03, -0.1, -0.05);
        fallen.push({
          p: new THREE.Vector3(fx, 0.025 * S, fz),
          q: qFlat,
          s: new THREE.Vector3(0.45, 0.48, 0.45).multiplyScalar(S * cfg.leaves.size),
          color: col,
        });
      }
      const flMat = new THREE.MeshStandardMaterial({
        map: leafTexture,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.9,
      });
      addInstancedToParent(bendGeo(0.65, 0.72, 0.08), flMat, fallen, parent);
      extraInstances += fallen.length;
    }

    if (cfg.details.mushrooms) {
      const caps: InstanceItem[] = [];
      const stems: InstanceItem[] = [];
      const clusters = 4 + Math.floor(rDetails() * 4);
      for (let c = 0; c < clusters; c++) {
        const anchor =
          rootEndpoints.length && c % 2 === 0
            ? rootEndpoints[c % rootEndpoints.length]
            : new THREE.Vector3(
                Math.cos(rDetails() * Math.PI * 2) * (trunkRadius * 1.15),
                0.02 * S,
                Math.sin(rDetails() * Math.PI * 2) * (trunkRadius * 1.15),
              );
        const count = 2 + Math.floor(rDetails() * 3);
        for (let m = 0; m < count; m++) {
          const sc = (0.04 + rDetails() * 0.045) * S;
          const ox = (rDetails() - 0.5) * 0.18 * S;
          const oz = (rDetails() - 0.5) * 0.18 * S;
          const pos = new THREE.Vector3(anchor.x + ox, Math.max(0.01, anchor.y * 0.4), anchor.z + oz);
          const tilt = orient(
            new THREE.Vector3((rDetails() - 0.5) * 0.35, 1, (rDetails() - 0.5) * 0.35).normalize(),
          );
          stems.push({
            p: pos.clone().add(new THREE.Vector3(0, sc * 0.5, 0)),
            q: tilt,
            s: new THREE.Vector3(sc * 0.35, sc * 1.1, sc * 0.35),
            color: '#e6dcc8',
          });
          caps.push({
            p: pos.clone().add(new THREE.Vector3(0, sc * 1.1, 0)),
            q: tilt,
            s: new THREE.Vector3(sc * 1.25, sc * 0.55, sc * 1.25),
            color: m % 2 === 0 ? '#c47b47' : '#d89b62',
          });
        }
      }
      const capGeo = new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
      const stemGeo = new THREE.CylinderGeometry(0.65, 0.9, 1, 6);
      const fungiMat = new THREE.MeshStandardMaterial({ roughness: 0.72 });
      const capMesh = addInstancedToParent(capGeo, fungiMat, caps, parent);
      const stemMesh = addInstancedToParent(stemGeo, fungiMat, stems, parent);
      if (capMesh) capMesh.userData.keepInWinter = true;
      if (stemMesh) stemMesh.userData.keepInWinter = true;
      extraInstances += caps.length + stems.length;
    }

    if (cfg.details.groundPlants) {
      const tufts: InstanceItem[] = [];
      const clumpCount = 5 + Math.floor(rDetails() * 4);
      for (let c = 0; c < clumpCount; c++) {
        const a = rDetails() * Math.PI * 2;
        const rad = (0.65 + rDetails() * 1.45) * S;
        const cx = Math.cos(a) * rad;
        const cz = Math.sin(a) * rad;
        const blades = 5;
        for (let b = 0; b < blades; b++) {
          const ba = a + (b / blades) * Math.PI * 2 + rDetails() * 0.3;
          const dir = new THREE.Vector3(Math.cos(ba) * 0.65, 0.78, Math.sin(ba) * 0.65).normalize();
          tufts.push({
            p: new THREE.Vector3(cx, 0, cz),
            q: orient(dir, UP),
            s: new THREE.Vector3(0.24, 0.52 + rDetails() * 0.25, 0.24).multiplyScalar(S),
            color: new THREE.Color('#4c7c38').multiplyScalar(0.8 + rDetails() * 0.35),
          });
        }
      }
      const tuftMesh = addInstancedToParent(bendGeo(0.32, 0.62, 0.16), mats.createLeafMaterial('bush'), tufts, parent);
      if (tuftMesh) tuftMesh.userData.sway = true;
      extraInstances += tufts.length;
    }

    if (cfg.details.smallRocks) {
      const rocks: InstanceItem[] = [];
      const rockCount = 5 + Math.floor(rDetails() * 5);
      for (let i = 0; i < rockCount; i++) {
        const a = rDetails() * Math.PI * 2;
        const rad = (0.7 + rDetails() * 1.9) * S;
        const sx = (0.09 + rDetails() * 0.18) * S;
        const sy = sx * (0.45 + rDetails() * 0.35);
        const sz = sx * (0.75 + rDetails() * 0.45);
        rocks.push({
          p: new THREE.Vector3(Math.cos(a) * rad, sy * 0.42, Math.sin(a) * rad),
          q: new THREE.Quaternion().setFromEuler(
            new THREE.Euler(rDetails() * 0.5, rDetails() * Math.PI * 2, rDetails() * 0.5),
          ),
          s: new THREE.Vector3(sx, sy, sz),
          color: new THREE.Color('#7c7d76').multiplyScalar(0.75 + rDetails() * 0.35),
        });
      }
      const rockGeo = new THREE.DodecahedronGeometry(1, 0);
      const rockMesh = addInstancedToParent(
        rockGeo,
        new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.02 }),
        rocks,
        parent,
      );
      if (rockMesh) rockMesh.userData.keepInWinter = true;
      extraInstances += rocks.length;
    }
  }

  return {
    instances: leaves.length + extraInstances,
    objects: parent.children.length - b0,
  };
}
