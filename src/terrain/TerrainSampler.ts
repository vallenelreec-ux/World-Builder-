import type { HeightField } from './HeightField';

export interface TerrainNormal {
  x: number;
  y: number;
  z: number;
}

export interface TerrainSampler {
  readonly seaLevel: number;
  getHeightAt(x: number, z: number): number;
  getSlopeAt(x: number, z: number): number;
  getNormalAt(x: number, z: number): TerrainNormal;
  isBuildableAt(x: number, z: number): boolean;
  isUnderwaterAt(x: number, z: number): boolean;
}

export class HeightFieldTerrainSampler implements TerrainSampler {
  private heightField: HeightField;

  constructor(heightField: HeightField) {
    this.heightField = heightField;
  }

  get seaLevel(): number {
    return this.heightField.seaLevel;
  }

  getHeightAt(x: number, z: number): number {
    return this.heightField.getHeightAt(x, z);
  }

  getSlopeAt(x: number, z: number): number {
    const eps = Math.max(0.25, Math.min(1.0, this.heightField.cellSize));
    const hL = this.heightField.getHeightAt(x - eps, z);
    const hR = this.heightField.getHeightAt(x + eps, z);
    const hD = this.heightField.getHeightAt(x, z - eps);
    const hU = this.heightField.getHeightAt(x, z + eps);
    const dx = (hR - hL) / (2 * eps);
    const dz = (hU - hD) / (2 * eps);
    return Math.hypot(dx, dz);
  }

  getNormalAt(x: number, z: number): TerrainNormal {
    const eps = Math.max(0.25, Math.min(1.0, this.heightField.cellSize));
    const hL = this.heightField.getHeightAt(x - eps, z);
    const hR = this.heightField.getHeightAt(x + eps, z);
    const hD = this.heightField.getHeightAt(x, z - eps);
    const hU = this.heightField.getHeightAt(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  isBuildableAt(x: number, z: number): boolean {
    return this.heightField.getHeightAt(x, z) >= this.heightField.seaLevel + 0.08;
  }

  isUnderwaterAt(x: number, z: number): boolean {
    return this.heightField.getHeightAt(x, z) < this.heightField.seaLevel;
  }
}

export class ProceduralTerrainSampler implements TerrainSampler {
  public readonly seaLevel: number;
  private fn: (x: number, z: number) => number;
  private sampleStep: number;

  constructor(heightFn: (x: number, z: number) => number, seaLevel = 0, sampleStep = 0.65) {
    this.fn = heightFn;
    this.seaLevel = seaLevel;
    this.sampleStep = Math.max(0.15, sampleStep);
  }

  getHeightAt(x: number, z: number): number {
    return this.fn(x, z);
  }

  getSlopeAt(x: number, z: number): number {
    const eps = this.sampleStep;
    const hL = this.fn(x - eps, z);
    const hR = this.fn(x + eps, z);
    const hD = this.fn(x, z - eps);
    const hU = this.fn(x, z + eps);
    return Math.hypot((hR - hL) / (2 * eps), (hU - hD) / (2 * eps));
  }

  getNormalAt(x: number, z: number): TerrainNormal {
    const eps = this.sampleStep;
    const hL = this.fn(x - eps, z);
    const hR = this.fn(x + eps, z);
    const hD = this.fn(x, z - eps);
    const hU = this.fn(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  }

  isBuildableAt(x: number, z: number): boolean {
    return this.fn(x, z) >= this.seaLevel + 0.08;
  }

  isUnderwaterAt(x: number, z: number): boolean {
    return this.fn(x, z) < this.seaLevel;
  }
}
