import * as THREE from 'three';
import { createRng } from './SeededRandom';
import type { GroundTextureId, GroundTextureSettings, SeasonId } from '../types/lab';

export type ResolvedGroundSurface = Exclude<GroundTextureId, 'auto'>;

export interface GroundSurfaceOption {
  id: GroundTextureId;
  label: string;
  shortLabel: string;
  swatch: string;
}

export const GROUND_SURFACE_OPTIONS: GroundSurfaceOption[] = [
  { id: 'auto', label: 'Auto Biome', shortLabel: 'Auto', swatch: '#7fa56b' },
  { id: 'grass', label: 'Lush Grass', shortLabel: 'Grass', swatch: '#5f8d48' },
  { id: 'soil', label: 'Forest Soil', shortLabel: 'Soil', swatch: '#6d543c' },
  { id: 'sand', label: 'Coastal Sand', shortLabel: 'Sand', swatch: '#dcc692' },
  { id: 'rock', label: 'Slate Rock', shortLabel: 'Rock', swatch: '#73767a' },
  { id: 'cobble', label: 'Cobblestone', shortLabel: 'Cobble', swatch: '#8b8a82' },
  { id: 'snow', label: 'Packed Snow', shortLabel: 'Snow', swatch: '#e7eef4' },
  { id: 'ash', label: 'Volcanic Ash', shortLabel: 'Ash', swatch: '#47464a' },
  { id: 'lava', label: 'Molten Lava', shortLabel: 'Lava', swatch: '#e85d22' },
  { id: 'obsidian', label: 'Volcanic Obsidian', shortLabel: 'Obsidian', swatch: '#2b2833' },
  { id: 'ice', label: 'Glacial Ice', shortLabel: 'Ice', swatch: '#9fd6ee' },
  { id: 'moss', label: 'Alpine Moss', shortLabel: 'Moss', swatch: '#4f7c42' },
];

export interface WaterBankColorPalette {
  wetMud: string;
  riverbedStone: string;
  dampBank: string;
}

export const WATER_BANK_PALETTES: Record<SeasonId, WaterBankColorPalette> = {
  summer: { wetMud: '#4e3f2f', riverbedStone: '#5a5a52', dampBank: '#5f6b47' },
  spring: { wetMud: '#544533', riverbedStone: '#616258', dampBank: '#6c7c4e' },
  autumn: { wetMud: '#483829', riverbedStone: '#53514b', dampBank: '#63563a' },
  winter: { wetMud: '#4a4c4b', riverbedStone: '#5c646c', dampBank: '#8a9496' },
  undead: { wetMud: '#282623', riverbedStone: '#38383d', dampBank: '#353a32' },
};

export function getWaterBankColors(season: SeasonId): WaterBankColorPalette {
  return WATER_BANK_PALETTES[season];
}

export function resolveGroundSurface(surface: GroundTextureId, season: SeasonId): ResolvedGroundSurface {
  if (surface !== 'auto') return surface;
  if (season === 'winter') return 'snow';
  if (season === 'undead') return 'ash';
  if (season === 'autumn') return 'soil';
  return 'grass';
}

interface SurfaceCanvasSet {
  colorCanvas: HTMLCanvasElement;
  detailCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
}

const TEX_SIZE = 512;
const canvasCache = new Map<ResolvedGroundSurface, SurfaceCanvasSet>();

function wrapCoord(v: number, size: number): number {
  const m = v % size;
  return m < 0 ? m + size : m;
}

function tileDraw(
  size: number,
  x: number,
  y: number,
  pad: number,
  drawAt: (ox: number, oy: number) => void,
): void {
  const xs = [0];
  const ys = [0];
  if (x < pad) xs.push(size);
  else if (x > size - pad) xs.push(-size);
  if (y < pad) ys.push(size);
  else if (y > size - pad) ys.push(-size);

  for (const dx of xs) {
    for (const dy of ys) {
      drawAt(x + dx, y + dy);
    }
  }
}

function makeCanvas(w = TEX_SIZE, h = TEX_SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function buildNormalAndRoughness(
  colorCanvas: HTMLCanvasElement,
  surface: ResolvedGroundSurface,
): { detailCanvas: HTMLCanvasElement; normalCanvas: HTMLCanvasElement; roughnessCanvas: HTMLCanvasElement } {
  const w = colorCanvas.width;
  const h = colorCanvas.height;
  const srcCtx = colorCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  // Height proxy derived from color luminance + surface-specific inversion rules
  const height = new Float32Array(w * h);
  let lumSum = 0;
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const lum = (src[p] * 0.299 + src[p + 1] * 0.587 + src[p + 2] * 0.114) / 255;
    height[i] = lum;
    lumSum += lum;
  }
  const meanLum = Math.max(0.15, lumSum / (w * h));

  const [detailCanvas, dCtx] = makeCanvas(w, h);
  const detailImg = dCtx.createImageData(w, h);

  const [normalCanvas, nCtx] = makeCanvas(w, h);
  const normImg = nCtx.createImageData(w, h);

  const [roughnessCanvas, rCtx] = makeCanvas(w, h);
  const roughImg = rCtx.createImageData(w, h);

  const normalStrength =
    surface === 'cobble'
      ? 4.2
      : surface === 'rock'
        ? 3.8
        : surface === 'soil'
          ? 3.0
          : surface === 'grass'
            ? 2.4
            : surface === 'ash' || surface === 'obsidian'
              ? 3.4
              : surface === 'lava'
                ? 3.6
                : surface === 'ice'
                  ? 1.7
                  : surface === 'moss'
                    ? 2.6
                    : surface === 'sand'
                      ? 1.9
                      : 1.5;

  const hAt = (x: number, y: number): number => {
    const wx = wrapCoord(x, w);
    const wy = wrapCoord(y, h);
    return height[wy * w + wx];
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const lum = height[idx];

      // Normalized high-value detail albedo (keeps vertex colors crisp & bright while preserving micro-relief contrast)
      const rel = lum / meanLum;
      const detailL = Math.max(150, Math.min(255, Math.round(224 + (rel - 1) * 95)));
      // Keep subtle local color character while staying light for vertexColors multiplication
      const tintMix = 0.28;
      const rCh = Math.min(255, Math.round(detailL * (1 - tintMix) + (src[p] / Math.max(0.35, meanLum * 1.15)) * tintMix));
      const gCh = Math.min(255, Math.round(detailL * (1 - tintMix) + (src[p + 1] / Math.max(0.35, meanLum * 1.15)) * tintMix));
      const bCh = Math.min(255, Math.round(detailL * (1 - tintMix) + (src[p + 2] / Math.max(0.35, meanLum * 1.15)) * tintMix));
      detailImg.data[p] = rCh;
      detailImg.data[p + 1] = gCh;
      detailImg.data[p + 2] = bCh;
      detailImg.data[p + 3] = 255;

      // Wrap-around Sobel gradient for seamless normal map
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const gx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength * 0.5;
      const gy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength * 0.5;
      const len = Math.hypot(gx, gy, 1);

      normImg.data[p] = Math.round(((-gx / len) * 0.5 + 0.5) * 255);
      normImg.data[p + 1] = Math.round(((gy / len) * 0.5 + 0.5) * 255);
      normImg.data[p + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      normImg.data[p + 3] = 255;

      // Surface-specific roughness map
      let roughVal = 0.88;
      if (surface === 'cobble') {
        roughVal = lum > 0.42 ? 0.62 - (lum - 0.42) * 0.25 : 0.94;
      } else if (surface === 'snow') {
        roughVal = 0.52 + (1 - lum) * 0.35;
      } else if (surface === 'sand') {
        roughVal = 0.72 + (1 - lum) * 0.22;
      } else if (surface === 'rock') {
        roughVal = 0.68 + (1 - lum) * 0.28;
      } else if (surface === 'soil') {
        roughVal = 0.82 + (1 - lum) * 0.16;
      } else if (surface === 'ash' || surface === 'obsidian') {
        roughVal = 0.78 + (1 - lum) * 0.16;
      } else if (surface === 'lava') {
        roughVal = lum > 0.55 ? 0.35 : 0.88;
      } else if (surface === 'ice') {
        roughVal = 0.24 + (1 - lum) * 0.28;
      } else if (surface === 'moss') {
        roughVal = 0.84 + (1 - lum) * 0.14;
      } else {
        roughVal = 0.78 + (1 - lum) * 0.2;
      }
      const rByte = Math.max(95, Math.min(255, Math.round(roughVal * 255)));
      roughImg.data[p] = rByte;
      roughImg.data[p + 1] = rByte;
      roughImg.data[p + 2] = rByte;
      roughImg.data[p + 3] = 255;
    }
  }

  dCtx.putImageData(detailImg, 0, 0);
  nCtx.putImageData(normImg, 0, 0);
  rCtx.putImageData(roughImg, 0, 0);
  return { detailCanvas, normalCanvas, roughnessCanvas };
}

function paintGrass(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(71011);
  ctx.fillStyle = '#5f8744';
  ctx.fillRect(0, 0, S, S);

  // Soft mossy soil patches
  for (let i = 0; i < 240; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 14 + r() * 34;
    const c = r() > 0.45 ? 'rgba(116,158,72,0.18)' : 'rgba(66,94,43,0.20)';
    tileDraw(S, x, y, rad + 4, (ox, oy) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Dense multi-tone grass blades & clover tufts
  for (let i = 0; i < 4200; i++) {
    const x = r() * S;
    const y = r() * S;
    const len = 5 + r() * 11;
    const ang = -Math.PI * 0.5 + (r() - 0.5) * 1.1;
    const shade = r();
    const color =
      shade < 0.25
        ? 'rgba(54,82,36,0.58)'
        : shade < 0.72
          ? 'rgba(104,148,64,0.56)'
          : 'rgba(148,186,88,0.48)';
    tileDraw(S, x, y, len + 4, (ox, oy) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1 + r() * 1.4;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.quadraticCurveTo(
        ox + Math.cos(ang) * len * 0.55 + (r() - 0.5) * 3,
        oy + Math.sin(ang) * len * 0.55,
        ox + Math.cos(ang) * len,
        oy + Math.sin(ang) * len,
      );
      ctx.stroke();
    });
  }

  // Tiny wildflowers & clover speckles
  for (let i = 0; i < 190; i++) {
    const x = r() * S;
    const y = r() * S;
    const col = r() > 0.35 ? 'rgba(182,216,120,0.45)' : 'rgba(244,230,152,0.55)';
    tileDraw(S, x, y, 6, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ox, oy, 1.4 + r() * 1.8, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function paintSoil(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(72019);
  ctx.fillStyle = '#6c523b';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 360; i++) {
    const x = r() * S;
    const y = r() * S;
    const rx = 10 + r() * 32;
    const ry = 8 + r() * 22;
    const rot = r() * Math.PI;
    const dark = r() > 0.5;
    const col = dark ? 'rgba(68,48,32,0.22)' : 'rgba(134,102,72,0.20)';
    tileDraw(S, x, y, Math.max(rx, ry) + 4, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Humus clumps, pebbles & fallen pine needles/twigs
  for (let i = 0; i < 2400; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 1.2 + r() * 3.5;
    const v = Math.round(74 + r() * 76);
    const col = `rgba(${v + 18},${v + 2},${Math.max(20, v - 14)},${0.35 + r() * 0.35})`;
    tileDraw(S, x, y, rad + 2, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  for (let i = 0; i < 320; i++) {
    const x = r() * S;
    const y = r() * S;
    const len = 7 + r() * 16;
    const ang = r() * Math.PI * 2;
    const warm = r() > 0.5 ? 'rgba(168,118,64,0.45)' : 'rgba(56,40,26,0.52)';
    tileDraw(S, x, y, len + 3, (ox, oy) => {
      ctx.strokeStyle = warm;
      ctx.lineWidth = 1.2 + r() * 1.4;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
      ctx.stroke();
    });
  }
}

function paintSand(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(73027);
  const img = ctx.createImageData(S, S);
  const tau = Math.PI * 2;

  // Seamless wind-rippled beach dunes via periodic harmonics
  for (let y = 0; y < S; y++) {
    const v = (y / S) * tau;
    for (let x = 0; x < S; x++) {
      const u = (x / S) * tau;
      const wave =
        Math.sin(v * 6 + Math.sin(u * 2) * 1.1) * 0.55 +
        Math.sin(v * 12 + u * 2 + Math.cos(v * 3) * 0.6) * 0.25 +
        Math.cos(u * 3 - v * 2) * 0.18;
      const grain = (r() - 0.5) * 14;
      const base = 212 + wave * 17 + grain;
      const p = (y * S + x) * 4;
      img.data[p] = Math.min(255, Math.max(140, Math.round(base + 12)));
      img.data[p + 1] = Math.min(255, Math.max(130, Math.round(base - 2)));
      img.data[p + 2] = Math.min(255, Math.max(100, Math.round(base - 36)));
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Fine shell fragments & mineral grains
  for (let i = 0; i < 650; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 0.8 + r() * 2.1;
    const col = r() > 0.3 ? 'rgba(248,240,220,0.48)' : 'rgba(150,130,96,0.42)';
    tileDraw(S, x, y, 4, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function paintRock(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(74041);
  ctx.fillStyle = '#7e8082';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 380; i++) {
    const x = r() * S;
    const y = r() * S;
    const rx = 12 + r() * 44;
    const ry = 7 + r() * 26;
    const rot = r() * Math.PI;
    const v = Math.round(98 + (r() - 0.5) * 68);
    const col = `rgba(${v},${v + 2},${v + 4},${0.2 + r() * 0.25})`;
    tileDraw(S, x, y, Math.max(rx, ry) + 4, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Rock strata cracks (wrapped seamlessly)
  for (let i = 0; i < 95; i++) {
    let x = r() * S;
    let y = r() * S;
    const pts: Array<[number, number]> = [[x, y]];
    for (let s = 0; s < 6; s++) {
      x += (r() - 0.5) * 34;
      y += (r() - 0.35) * 26;
      pts.push([x, y]);
    }
    const strokeCol = `rgba(34,36,40,${0.25 + r() * 0.34})`;
    const lw = 1.2 + r() * 2.2;
    tileDraw(S, pts[0][0], pts[0][1], 140, (ox, oy) => {
      const dx = ox - pts[0][0];
      const dy = oy - pts[0][1];
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let s = 1; s < pts.length; s++) {
        ctx.lineTo(pts[s][0] + dx, pts[s][1] + dy);
      }
      ctx.stroke();
    });
  }

  // Lichen & mineral grit speckles
  for (let i = 0; i < 2400; i++) {
    const x = r() * S;
    const y = r() * S;
    const col = r() > 0.65 ? 'rgba(218,220,216,0.2)' : 'rgba(42,44,46,0.22)';
    ctx.fillStyle = col;
    ctx.fillRect(x, y, 1.5 + r() * 2, 1.5 + r() * 2);
  }
}

function paintCobble(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(75053);
  // Mossy soil mortar base
  ctx.fillStyle = '#434a39';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 1400; i++) {
    ctx.fillStyle = r() > 0.4 ? 'rgba(84,108,58,0.28)' : 'rgba(32,34,28,0.34)';
    ctx.fillRect(r() * S, r() * S, 2 + r() * 4, 2 + r() * 4);
  }

  // Seamless staggered stone pavers
  const rows = 8;
  const cols = 8;
  const cellW = S / cols;
  const cellH = S / rows;

  for (let row = 0; row < rows; row++) {
    const stagger = (row % 2) * (cellW * 0.5);
    for (let col = 0; col < cols; col++) {
      const cx = (col * cellW + stagger + (r() - 0.5) * 6) % S;
      const cy = row * cellH + cellH * 0.5 + (r() - 0.5) * 5;
      const pw = cellW * (0.76 + r() * 0.14);
      const ph = cellH * (0.72 + r() * 0.16);
      const shade = Math.round(138 + (r() - 0.5) * 42);
      const warm = Math.round((r() - 0.5) * 14);
      const baseCol = `rgb(${shade + warm},${shade + 2},${shade - warm})`;
      const hiCol = `rgba(232,230,224,0.28)`;
      const edgeCol = `rgba(38,40,36,0.55)`;
      const rot = (r() - 0.5) * 0.14;

      tileDraw(S, cx, cy, Math.max(pw, ph) * 0.75 + 6, (ox, oy) => {
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(rot);

        const drawRounded = (rw: number, rh: number, rad: number) => {
          ctx.beginPath();
          ctx.roundRect(-rw / 2, -rh / 2, rw, rh, rad);
        };

        // Dark bevel edge
        drawRounded(pw, ph, 10);
        ctx.fillStyle = edgeCol;
        ctx.fill();

        // Main stone face
        drawRounded(pw * 0.9, ph * 0.88, 8);
        ctx.fillStyle = baseCol;
        ctx.fill();

        // Highlight crown for strong normal height contrast
        drawRounded(pw * 0.66, ph * 0.62, 6);
        ctx.fillStyle = hiCol;
        ctx.fill();

        ctx.restore();
      });
    }
  }
}

function paintSnow(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(76061);
  const img = ctx.createImageData(S, S);
  const tau = Math.PI * 2;

  for (let y = 0; y < S; y++) {
    const v = (y / S) * tau;
    for (let x = 0; x < S; x++) {
      const u = (x / S) * tau;
      const drift =
        Math.sin(u * 3 + Math.sin(v * 2) * 0.8) * 0.5 +
        Math.cos(v * 5 - u * 2) * 0.3 +
        Math.sin((u + v) * 8) * 0.15;
      const sparkle = (r() - 0.5) * 10;
      const val = 232 + drift * 12 + sparkle;
      const p = (y * S + x) * 4;
      img.data[p] = Math.min(255, Math.max(198, Math.round(val - 4)));
      img.data[p + 1] = Math.min(255, Math.max(204, Math.round(val + 1)));
      img.data[p + 2] = Math.min(255, Math.max(212, Math.round(val + 8)));
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle frost flecks
  for (let i = 0; i < 800; i++) {
    ctx.fillStyle = r() > 0.35 ? 'rgba(255,255,255,0.45)' : 'rgba(176,198,216,0.22)';
    ctx.fillRect(r() * S, r() * S, 1.5, 1.5);
  }
}

function paintAsh(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(77077);
  ctx.fillStyle = '#47464a';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 340; i++) {
    const x = r() * S;
    const y = r() * S;
    const rad = 10 + r() * 30;
    const col = r() > 0.5 ? 'rgba(88,92,86,0.24)' : 'rgba(34,34,38,0.28)';
    tileDraw(S, x, y, rad + 4, (ox, oy) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Cracked scorched earth fissures
  for (let i = 0; i < 110; i++) {
    let x = r() * S;
    let y = r() * S;
    const pts: Array<[number, number]> = [[x, y]];
    for (let s = 0; s < 5; s++) {
      x += (r() - 0.5) * 32;
      y += (r() - 0.5) * 32;
      pts.push([x, y]);
    }
    const col = 'rgba(20,20,24,0.62)';
    tileDraw(S, pts[0][0], pts[0][1], 130, (ox, oy) => {
      const dx = ox - pts[0][0];
      const dy = oy - pts[0][1];
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4 + r() * 1.8;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let s = 1; s < pts.length; s++) {
        ctx.lineTo(pts[s][0] + dx, pts[s][1] + dy);
      }
      ctx.stroke();
    });
  }

  // Cinder & bone-ash flecks
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = r() > 0.75 ? 'rgba(176,184,174,0.24)' : 'rgba(26,26,30,0.35)';
    ctx.fillRect(r() * S, r() * S, 1.5 + r() * 2, 1.5 + r() * 2);
  }
}

function paintLava(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(8801);
  ctx.fillStyle = '#241a18';
  ctx.fillRect(0, 0, S, S);

  // Basalt crust plates
  for (let i = 0; i < 420; i++) {
    const shade = 22 + Math.floor(r() * 24);
    const w = 8 + r() * 22;
    const h = 8 + r() * 22;
    const x = r() * S;
    const y = r() * S;
    tileDraw(S, x, y, 24, (ox, oy) => {
      ctx.fillStyle = `rgb(${shade + 8}, ${shade}, ${shade})`;
      ctx.fillRect(ox, oy, w, h);
    });
  }

  // Glowing molten magma veins
  for (let v = 0; v < 42; v++) {
    let x = r() * S;
    let y = r() * S;
    const pts: Array<[number, number]> = [[x, y]];
    let ang = r() * Math.PI * 2;
    for (let s = 0; s < 10; s++) {
      ang += (r() - 0.5) * 1.1;
      x += Math.cos(ang) * (8 + r() * 12);
      y += Math.sin(ang) * (8 + r() * 12);
      pts.push([x, y]);
    }
    const lw = 3.2 + r() * 2.5;
    for (const [dx, dy] of [
      [0, 0],
      [-S, 0],
      [S, 0],
      [0, -S],
      [0, S],
    ]) {
      ctx.strokeStyle = 'rgba(235, 78, 18, 0.72)';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0] + dx, pts[s][1] + dy);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 205, 72, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + dx, pts[0][1] + dy);
      for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0] + dx, pts[s][1] + dy);
      ctx.stroke();
    }
  }
}

function paintObsidian(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(8902);
  ctx.fillStyle = '#201e26';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 650; i++) {
    const shade = 24 + Math.floor(r() * 34);
    const rad = 2 + r() * 9;
    tileDraw(S, r() * S, r() * S, rad + 2, (ox, oy) => {
      ctx.fillStyle = `rgba(${shade}, ${shade - 2}, ${shade + 8}, 0.55)`;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.strokeStyle = 'rgba(130, 125, 165, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 45; i++) {
    const x = r() * S;
    const y = r() * S;
    const dx = (r() - 0.5) * 26;
    const dy = (r() - 0.5) * 26;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();
  }
}

function paintIce(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(9003);
  ctx.fillStyle = '#9dd4eb';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 480; i++) {
    const l = 155 + Math.floor(r() * 75);
    const rad = 4 + r() * 14;
    tileDraw(S, r() * S, r() * S, rad + 2, (ox, oy) => {
      ctx.fillStyle = `rgba(${l - 15}, ${l + 10}, ${Math.min(255, l + 25)}, 0.45)`;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  ctx.strokeStyle = 'rgba(240, 250, 255, 0.55)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 36; i++) {
    const x = r() * S;
    const y = r() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 44, y + (r() - 0.5) * 44);
    ctx.stroke();
  }
}

function paintMoss(ctx: CanvasRenderingContext2D): void {
  const S = TEX_SIZE;
  const r = createRng(9104);
  ctx.fillStyle = '#486b3a';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 950; i++) {
    const g = 88 + Math.floor(r() * 58);
    const rad = 1.5 + r() * 6;
    tileDraw(S, r() * S, r() * S, rad + 2, (ox, oy) => {
      ctx.fillStyle = `rgba(${Math.round(g * 0.58)}, ${g}, ${Math.round(g * 0.48)}, 0.5)`;
      ctx.beginPath();
      ctx.arc(ox, oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
}

function getOrBuildSurfaceCanvases(surface: ResolvedGroundSurface): SurfaceCanvasSet {
  const existing = canvasCache.get(surface);
  if (existing) return existing;

  const [colorCanvas, ctx] = makeCanvas(TEX_SIZE, TEX_SIZE);
  if (surface === 'grass') paintGrass(ctx);
  else if (surface === 'soil') paintSoil(ctx);
  else if (surface === 'sand') paintSand(ctx);
  else if (surface === 'rock') paintRock(ctx);
  else if (surface === 'cobble') paintCobble(ctx);
  else if (surface === 'snow') paintSnow(ctx);
  else if (surface === 'lava') paintLava(ctx);
  else if (surface === 'obsidian') paintObsidian(ctx);
  else if (surface === 'ice') paintIce(ctx);
  else if (surface === 'moss') paintMoss(ctx);
  else paintAsh(ctx);

  const { detailCanvas, normalCanvas, roughnessCanvas } = buildNormalAndRoughness(colorCanvas, surface);
  const built: SurfaceCanvasSet = { colorCanvas, detailCanvas, normalCanvas, roughnessCanvas };
  canvasCache.set(surface, built);
  return built;
}

export class GroundMaterialTextures {
  public readonly map: THREE.Texture;
  public readonly normalMap: THREE.Texture;
  public readonly roughnessMap: THREE.Texture;
  private lastKey = '';

  constructor(maxAnisotropy = 8) {
    const aniso = Math.max(1, Math.min(8, maxAnisotropy));
    const initTex = (colorSpace: THREE.ColorSpace): THREE.Texture => {
      const tex = new THREE.Texture();
      tex.colorSpace = colorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = aniso;
      return tex;
    };

    this.map = initTex(THREE.SRGBColorSpace);
    this.normalMap = initTex(THREE.NoColorSpace);
    this.roughnessMap = initTex(THREE.NoColorSpace);
  }

  applyToMaterial(
    material: THREE.MeshStandardMaterial,
    options: {
      surface: ResolvedGroundSurface;
      useDetailMap: boolean;
      repeatCount: number;
      settings: GroundTextureSettings;
    },
  ): void {
    const { surface, useDetailMap, repeatCount, settings } = options;
    const canvases = getOrBuildSurfaceCanvases(surface);
    const albedoSrc = useDetailMap ? canvases.detailCanvas : canvases.colorCanvas;
    const surfaceKey = `${surface}:${useDetailMap ? 'detail' : 'color'}`;

    if (this.lastKey !== surfaceKey) {
      this.map.image = albedoSrc;
      this.map.needsUpdate = true;

      this.normalMap.image = canvases.normalCanvas;
      this.normalMap.needsUpdate = true;

      this.roughnessMap.image = canvases.roughnessCanvas;
      this.roughnessMap.needsUpdate = true;

      this.lastKey = surfaceKey;
    }

    const rep = Math.max(1, repeatCount);
    this.map.repeat.set(rep, rep);
    this.normalMap.repeat.set(rep, rep);
    this.roughnessMap.repeat.set(rep, rep);

    if (material.map !== this.map) {
      material.map = this.map;
      material.normalMap = this.normalMap;
      material.roughnessMap = this.roughnessMap;
      material.needsUpdate = true;
    }

    material.normalScale.set(settings.normalStrength, settings.normalStrength);
    material.roughness = settings.roughness;
    material.metalness = 0.0;
  }

  dispose(): void {
    this.map.dispose();
    this.normalMap.dispose();
    this.roughnessMap.dispose();
  }
}
