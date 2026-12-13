import * as THREE from 'three';
import { createRng } from './SeededRandom';
import { ResourceManager } from './ResourceManager';
import type { AssetType, PaletteId } from '../types/lab';

export const LEAF_PALETTES: Record<PaletteId, string[]> = {
  forest: ['#3d7137', '#548b40', '#6c9d4b', '#2e5c32', '#86a95b'],
  spring: ['#70a947', '#8dc45d', '#a4d86d', '#4d883b', '#d2e69a'],
  autumn: ['#a84f25', '#c56b2c', '#dc963b', '#8d3d24', '#e2b84c'],
  dry: ['#7d813e', '#a4a052', '#c2b36a', '#65733a', '#d0c27c'],
  fantasy: ['#477c91', '#5b9db0', '#86bdc1', '#496f9c', '#b0d5d0'],
  undead: ['#566153', '#6e7363', '#424b44', '#7e6a87', '#587872'],
};

export const FLOWER_PALETTES: Record<PaletteId, string[]> = {
  forest: ['#f4d35e', '#f28fad', '#fff4d6', '#b79ced'],
  spring: ['#ff9ec0', '#ffd75e', '#ffffff', '#c6a0ff'],
  autumn: ['#f0a030', '#d9602a', '#f2c14e', '#b8431f'],
  dry: ['#e8d79b', '#d2b878', '#f1e6c0', '#c9a35b'],
  fantasy: ['#7fb4ff', '#b58cff', '#6fe0d0', '#ff8ad8'],
  undead: ['#c8c2b4', '#8e6bb5', '#5eb8a6', '#72566c'],
};

export const BARK_COLORS = ['#574331', '#6a5038', '#795d3e'];

export interface WindUniforms {
  t: { value: number };
  on: { value: number };
}

export class MaterialManager {
  private cache = new Map<string, THREE.CanvasTexture>();
  private maxAniso: number;
  private resources: ResourceManager;
  public readonly windUniforms: WindUniforms = { t: { value: 0 }, on: { value: 1 } };

  constructor(resources: ResourceManager, maxAnisotropy = 8) {
    this.resources = resources;
    this.maxAniso = Math.max(1, Math.min(8, maxAnisotropy));
  }

  private makeTexture(
    key: string,
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D) => void,
    repeat = false,
    srgb = true,
  ): THREE.CanvasTexture {
    const existing = this.cache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    draw(ctx);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = this.maxAniso;
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }

    this.resources.registerSharedTexture(tex);
    this.cache.set(key, tex);
    return tex;
  }

  getBarkTexture(kind?: string): THREE.CanvasTexture {
    if (kind === 'birch') {
      return this.makeTexture(
        'bark-birch',
        512,
        512,
        (g) => {
          const r = createRng(104729);
          g.fillStyle = '#e8e4d8';
          g.fillRect(0, 0, 512, 512);
          for (let i = 0; i < 460; i++) {
            const x = r() * 512;
            const y = r() * 512;
            const w = 10 + r() * 70;
            const h = 2 + r() * 5;
            g.fillStyle = `rgba(20,18,16,${0.25 + r() * 0.55})`;
            g.fillRect(x, y, w, h);
            g.fillRect(x - 512, y, w, h);
          }
          for (let i = 0; i < 3000; i++) {
            g.fillStyle = `rgba(90,80,70,${r() * 0.1})`;
            g.fillRect(r() * 512, r() * 512, 1 + r() * 3, 1);
          }
        },
        true,
        true,
      );
    }

    if (kind === 'dead') {
      return this.makeTexture(
        'bark-dead',
        512,
        512,
        (g) => {
          const r = createRng(66613);
          g.fillStyle = '#4e4b48';
          g.fillRect(0, 0, 512, 512);
          const crack = (col: string, w: number, x0: number, amp: number) => {
            const xs = [x0];
            for (let i = 0; i < 32; i++) xs.push(xs[i] + (r() - 0.5) * amp);
            const dr = xs[32] - xs[0];
            for (let i = 0; i < xs.length; i++) xs[i] -= (dr * i) / 32;
            for (const o of [-512, 0, 512]) {
              g.strokeStyle = col;
              g.lineWidth = w;
              g.beginPath();
              xs.forEach((x, i) => (i ? g.lineTo(x + o, i * 16) : g.moveTo(x + o, 0)));
              g.stroke();
            }
          };
          for (let i = 0; i < 260; i++) crack(`rgba(18,16,16,${0.25 + r() * 0.55})`, 2 + r() * 7, r() * 512, 16);
          for (let i = 0; i < 190; i++) crack(`rgba(178,174,164,${0.12 + r() * 0.22})`, 1 + r() * 3, r() * 512, 12);
          for (let i = 0; i < 5500; i++) {
            g.fillStyle = `rgba(${r() < 0.55 ? '14,14,15' : '195,192,182'},${r() * 0.16})`;
            g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 2 + r() * 8);
          }
        },
        true,
        true,
      );
    }

    return this.makeTexture(
      'bark-brown',
      512,
      512,
      (g) => {
        const r = createRng(24071);
        g.fillStyle = '#8c7355';
        g.fillRect(0, 0, 512, 512);
        const fis = (col: string, w: number, x0: number, amp: number) => {
          const xs = [x0];
          for (let i = 0; i < 32; i++) xs.push(xs[i] + (r() - 0.5) * amp);
          const dr = xs[32] - xs[0];
          for (let i = 0; i < xs.length; i++) xs[i] -= (dr * i) / 32;
          for (const o of [-512, 0, 512]) {
            g.strokeStyle = col;
            g.lineWidth = w;
            g.beginPath();
            xs.forEach((x, i) => (i ? g.lineTo(x + o, i * 16) : g.moveTo(x + o, 0)));
            g.stroke();
          }
        };
        for (let i = 0; i < 220; i++) fis(`rgba(30,18,10,${0.15 + r() * 0.4})`, 2 + r() * 8, r() * 512, 10);
        for (let i = 0; i < 160; i++) fis(`rgba(190,160,120,${0.1 + r() * 0.18})`, 1 + r() * 3, r() * 512, 8);
        for (let i = 0; i < 6000; i++) {
          g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '220,200,160'},${r() * 0.12})`;
          g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 2 + r() * 6);
        }
      },
      true,
      true,
    );
  }

  getBarkNormal(kind?: string): THREE.CanvasTexture {
    const key = `bark-normal-${kind || 'default'}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const src = this.getBarkTexture(kind).image as HTMLCanvasElement;
    const w = src.width;
    const h = src.height;
    const d = src.getContext('2d')!.getImageData(0, 0, w, h).data;
    const lum = (x: number, y: number) => {
      const i = ((((y + h) % h) * w) + ((x + w) % w)) * 4;
      return (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    };

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    const out = g.createImageData(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (lum(x + 1, y) - lum(x - 1, y)) * 3;
        const dy = (lum(x, y + 1) - lum(x, y - 1)) * 3;
        const n = Math.hypot(dx, dy, 1);
        const i = (y * w + x) * 4;
        out.data[i] = ((-dx / n) * 0.5 + 0.5) * 255;
        out.data[i + 1] = ((dy / n) * 0.5 + 0.5) * 255;
        out.data[i + 2] = ((1 / n) * 0.5 + 0.5) * 255;
        out.data[i + 3] = 255;
      }
    }

    g.putImageData(out, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.maxAniso;
    this.resources.registerSharedTexture(tex);
    this.cache.set(key, tex);
    return tex;
  }

  getPalmBarkTexture(): THREE.CanvasTexture {
    return this.makeTexture(
      'bark-palm',
      256,
      256,
      (g) => {
        const r = createRng(3091);
        g.fillStyle = '#8a7048';
        g.fillRect(0, 0, 256, 256);
        for (let y = 0; y < 256; y += 37) {
          g.fillStyle = 'rgba(40,26,12,.55)';
          g.fillRect(0, y, 256, 7);
          g.fillStyle = 'rgba(205,180,130,.25)';
          g.fillRect(0, y + 8, 256, 5);
        }
        for (let i = 0; i < 900; i++) {
          g.fillStyle = `rgba(${r() < 0.5 ? '30,20,10' : '200,170,120'},${r() * 0.14})`;
          g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 3 + r() * 10);
        }
      },
      true,
      true,
    );
  }

  getLeafTexture(): THREE.CanvasTexture {
    return this.makeTexture('leaf-single', 128, 256, (g) => {
      g.translate(64, 252);
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(70, -70, 62, -170, 0, -246);
      g.bezierCurveTo(-62, -170, -70, -70, 0, 0);
      const gr = g.createLinearGradient(-50, 0, 50, 0);
      gr.addColorStop(0, '#e4e4e4');
      gr.addColorStop(0.5, '#ffffff');
      gr.addColorStop(1, '#d6d6d6');
      g.fillStyle = gr;
      g.fill();
      g.save();
      g.clip();
      g.strokeStyle = 'rgba(120,120,120,.55)';
      g.lineWidth = 1.4;
      for (let i = 1; i < 10; i++) {
        const y = -i * 22;
        for (const s of [-1, 1]) {
          g.beginPath();
          g.moveTo(0, y);
          g.quadraticCurveTo(s * 30, y - 14, s * (62 - i * 3.5), y - 38);
          g.stroke();
        }
      }
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,.9)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -240);
      g.stroke();
    });
  }

  getClusterTexture(): THREE.CanvasTexture {
    return this.makeTexture('leaf-cluster', 256, 256, (g) => {
      const r = createRng(7);
      const drawLeaf = (x: number, y: number, a: number, s: number) => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.scale(s, s);
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(26, -18, 26, -62, 0, -84);
        g.bezierCurveTo(-26, -62, -26, -18, 0, 0);
        const v = (170 + r() * 70) | 0;
        const gr = g.createLinearGradient(-20, 0, 20, 0);
        gr.addColorStop(0, `rgb(${v - 30},${v - 30},${v - 30})`);
        gr.addColorStop(0.5, `rgb(${v},${v},${v})`);
        gr.addColorStop(1, `rgb(${v - 45},${v - 45},${v - 45})`);
        g.fillStyle = gr;
        g.fill();
        g.strokeStyle = 'rgba(90,90,90,.55)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(0, -2);
        g.lineTo(0, -80);
        g.stroke();
        g.restore();
      };
      for (let i = 0; i < 26; i++) {
        const a = (r() - 0.5) * 3.4;
        const rad = r() * 70;
        drawLeaf(128 + Math.sin(a) * rad * 0.5, 175 - Math.cos(a) * rad * 0.3, a * 0.9 + (r() - 0.5) * 0.6, 0.85 + r() * 0.5);
      }
    });
  }

  getOakLobedLeafTexture(): THREE.CanvasTexture {
    return this.makeTexture('leaf-oak-lobed', 256, 256, (g) => {
      const r = createRng(4117);
      const drawOakLeaf = (x: number, y: number, a: number, s: number, shade: number) => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.scale(s, s);
        // Classic lobed oak leaf silhouette
        g.beginPath();
        g.moveTo(0, 4);
        g.lineTo(0, -10);
        g.bezierCurveTo(10, -14, 16, -24, 11, -30);
        g.bezierCurveTo(18, -32, 24, -44, 14, -50);
        g.bezierCurveTo(22, -56, 25, -68, 12, -72);
        g.bezierCurveTo(18, -79, 15, -90, 5, -92);
        g.bezierCurveTo(3, -98, -3, -98, -5, -92);
        g.bezierCurveTo(-15, -90, -18, -79, -12, -72);
        g.bezierCurveTo(-25, -68, -22, -56, -14, -50);
        g.bezierCurveTo(-24, -44, -18, -32, -11, -30);
        g.bezierCurveTo(-16, -24, -10, -14, 0, -10);
        g.closePath();

        const v = Math.round(168 + shade * 78);
        const gr = g.createLinearGradient(-22, -12, 22, -92);
        gr.addColorStop(0, `rgb(${v - 34},${v - 30},${v - 38})`);
        gr.addColorStop(0.52, `rgb(${v},${v},${v - 4})`);
        gr.addColorStop(1, `rgb(${Math.min(255, v + 14)},${Math.min(255, v + 12)},${v})`);
        g.fillStyle = gr;
        g.fill();

        g.save();
        g.clip();
        g.strokeStyle = 'rgba(95,95,90,0.48)';
        g.lineWidth = 1.4;
        for (const vy of [-24, -44, -64, -80]) {
          for (const side of [-1, 1]) {
            g.beginPath();
            g.moveTo(0, vy + 4);
            g.quadraticCurveTo(side * 8, vy - 2, side * 18, vy - 8);
            g.stroke();
          }
        }
        g.restore();

        g.strokeStyle = 'rgba(235,235,225,0.75)';
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(0, 2);
        g.lineTo(0, -90);
        g.stroke();
        g.restore();
      };

      // Central twiglet
      g.strokeStyle = 'rgba(130,115,92,0.85)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(128, 226);
      g.quadraticCurveTo(124, 155, 130, 88);
      g.stroke();

      for (let i = 0; i < 16; i++) {
        const t = i / 15;
        const angle = (r() - 0.5) * 3.1;
        const rad = 18 + r() * 68;
        const px = 128 + Math.sin(angle) * rad * 0.58;
        const py = 186 - t * 68 - Math.cos(angle) * rad * 0.28;
        drawOakLeaf(px, py, angle * 0.78 + (r() - 0.5) * 0.45, 0.62 + r() * 0.42, r());
      }
    });
  }

  getBroadLeafTexture(): THREE.CanvasTexture {
    return this.makeTexture('leaf-broad-spray', 256, 256, (g) => {
      const r = createRng(8293);
      const drawBroad = (x: number, y: number, a: number, s: number, shade: number) => {
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.scale(s, s);
        g.beginPath();
        g.moveTo(0, 0);
        g.bezierCurveTo(32, -20, 34, -70, 0, -96);
        g.bezierCurveTo(-34, -70, -32, -20, 0, 0);
        const v = Math.round(165 + shade * 80);
        const gr = g.createLinearGradient(-26, 0, 26, -90);
        gr.addColorStop(0, `rgb(${v - 32},${v - 32},${v - 32})`);
        gr.addColorStop(0.5, `rgb(${v},${v},${v})`);
        gr.addColorStop(1, `rgb(${v - 18},${v - 18},${v - 18})`);
        g.fillStyle = gr;
        g.fill();
        g.strokeStyle = 'rgba(240,240,240,0.75)';
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(0, -2);
        g.lineTo(0, -90);
        g.stroke();
        g.restore();
      };

      for (let i = 0; i < 18; i++) {
        const a = (r() - 0.5) * 3.0;
        const rad = r() * 68;
        drawBroad(
          128 + Math.sin(a) * rad * 0.55,
          178 - Math.cos(a) * rad * 0.32,
          a * 0.85 + (r() - 0.5) * 0.5,
          0.72 + r() * 0.45,
          r(),
        );
      }
    });
  }

  getPetalTexture(): THREE.CanvasTexture {
    return this.makeTexture('flower-petal', 64, 128, (g) => {
      g.translate(32, 126);
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(36, -30, 38, -100, 0, -122);
      g.bezierCurveTo(-38, -100, -36, -30, 0, 0);
      const gr = g.createLinearGradient(0, 0, 0, -122);
      gr.addColorStop(0, '#bdbdbd');
      gr.addColorStop(0.5, '#ffffff');
      gr.addColorStop(1, '#f2f2f2');
      g.fillStyle = gr;
      g.fill();
      g.clip();
      g.strokeStyle = 'rgba(120,120,120,.35)';
      g.lineWidth = 1;
      for (let i = -4; i <= 4; i++) {
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(i * 6, -60, i * 7, -116);
        g.stroke();
      }
    });
  }

  getSnowTexture(): THREE.CanvasTexture {
    return this.makeTexture('snow-dot', 32, 32, (g) => {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(16, 16, 14, 0, Math.PI * 2);
      g.fill();
    });
  }

  getRockTexture(): THREE.CanvasTexture {
    return this.makeTexture(
      'rock-stone',
      512,
      512,
      (g) => {
        const r = createRng(55109);
        g.fillStyle = '#a4a39e';
        g.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 420; i++) {
          const x = r() * 512;
          const y = r() * 512;
          const rx = 6 + r() * 34;
          const ry = 4 + r() * 20;
          const shade = Math.round(125 + (r() - 0.5) * 65);
          g.fillStyle = `rgba(${shade},${shade - 2},${shade - 5},${0.16 + r() * 0.22})`;
          g.beginPath();
          g.ellipse(x, y, rx, ry, r() * Math.PI, 0, Math.PI * 2);
          g.fill();
        }
        for (let i = 0; i < 110; i++) {
          let x = r() * 512;
          let y = r() * 512;
          g.strokeStyle = `rgba(38,38,40,${0.18 + r() * 0.3})`;
          g.lineWidth = 1 + r() * 2.2;
          g.beginPath();
          g.moveTo(x, y);
          for (let s = 0; s < 6; s++) {
            x += (r() - 0.5) * 34;
            y += (r() - 0.35) * 26;
            g.lineTo(x, y);
          }
          g.stroke();
        }
        for (let i = 0; i < 5500; i++) {
          const light = r() > 0.5;
          g.fillStyle = `rgba(${light ? '235,235,230' : '45,45,48'},${r() * 0.16})`;
          g.fillRect(r() * 512, r() * 512, 1 + r() * 2.5, 1 + r() * 2.5);
        }
      },
      true,
      true,
    );
  }

  getRockNormal(): THREE.CanvasTexture {
    const key = 'rock-normal';
    const existing = this.cache.get(key);
    if (existing) return existing;

    const src = this.getRockTexture().image as HTMLCanvasElement;
    const w = src.width;
    const h = src.height;
    const d = src.getContext('2d')!.getImageData(0, 0, w, h).data;
    const lum = (x: number, y: number) => {
      const i = ((((y + h) % h) * w) + ((x + w) % w)) * 4;
      return (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    };

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    const out = g.createImageData(w, h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (lum(x + 1, y) - lum(x - 1, y)) * 2.6;
        const dy = (lum(x, y + 1) - lum(x, y - 1)) * 2.6;
        const n = Math.hypot(dx, dy, 1);
        const i = (y * w + x) * 4;
        out.data[i] = ((-dx / n) * 0.5 + 0.5) * 255;
        out.data[i + 1] = ((dy / n) * 0.5 + 0.5) * 255;
        out.data[i + 2] = ((1 / n) * 0.5 + 0.5) * 255;
        out.data[i + 3] = 255;
      }
    }

    g.putImageData(out, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = this.maxAniso;
    this.resources.registerSharedTexture(tex);
    this.cache.set(key, tex);
    return tex;
  }

  windify<T extends THREE.Material>(material: T, assetType: AssetType): T {
    const amp = assetType === 'tree' ? 0.0035 : 0.02;
    material.customProgramCacheKey = () => `wind-${amp}`;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uT = this.windUniforms.t;
      shader.uniforms.uOn = this.windUniforms.on;
      shader.vertexShader =
        'uniform float uT;\nuniform float uOn;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `vec4 mvPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
{
  float h = max(mvPosition.y, 0.0);
  float w = h * h * ${amp.toFixed(4)} * uOn;
  mvPosition.x += sin(uT * 1.3 + mvPosition.x * 0.7 + mvPosition.z * 0.5) * w + sin(uT * 3.1 + mvPosition.y * 2.0) * w * 0.15;
  mvPosition.z += cos(uT * 1.1 + mvPosition.z * 0.6 + mvPosition.x * 0.4) * w;
}
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,
        );
    };
    return material;
  }

  canopyShade(
    material: THREE.MeshStandardMaterial,
    ctr: THREE.Vector3,
    radius: number,
    innerShadow = 0.5,
  ): void {
    const prevCompile = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey;
    const shadowDarkness = Math.max(0.12, Math.min(0.95, 1 - innerShadow));
    material.customProgramCacheKey = () => `${prevKey?.() || ''}cs-${shadowDarkness.toFixed(2)}`;
    material.onBeforeCompile = (shader, renderer) => {
      prevCompile?.(shader, renderer);
      shader.uniforms.uCtr = { value: ctr };
      shader.uniforms.uR = { value: radius };
      shader.uniforms.uInnerMin = { value: shadowDarkness };
      shader.vertexShader =
        'uniform vec3 uCtr;\nuniform float uR;\nvarying float vCan;\n' +
        shader.vertexShader.replace(
          '#include <defaultnormal_vertex>',
          `#include <defaultnormal_vertex>
{
  vec3 ip = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 d = normalize(ip - uCtr);
  transformedNormal = normalize(mix(transformedNormal, normalMatrix * d, 0.8));
  vCan = clamp(length(ip - uCtr) / uR, 0.0, 1.0);
}`,
        );
      shader.fragmentShader =
        'varying float vCan;\nuniform float uInnerMin;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
diffuseColor.rgb *= mix(uInnerMin, 1.0, smoothstep(0.15, 1.0, vCan));`,
          )
          .replace(
            '#include <normal_fragment_begin>',
            THREE.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing\s*\?\s*1\.0\s*:\s*-\s*1\.0/, '1.0'),
          );
    };
  }

  createLeafMaterial(assetType: AssetType, map?: THREE.Texture): THREE.MeshStandardMaterial {
    return this.windify(
      new THREE.MeshStandardMaterial({
        map: map || this.getLeafTexture(),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
        roughness: 0.75,
      }),
      assetType,
    );
  }
}

export function createCleanExportMaterial(
  src: THREE.MeshStandardMaterial,
  withVertexColors = false,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: src.color ? src.color.clone() : new THREE.Color('#ffffff'),
    map: src.map || null,
    normalMap: src.normalMap || null,
    roughnessMap: src.roughnessMap || null,
    metalnessMap: src.metalnessMap || null,
    aoMap: src.aoMap || null,
    emissive: src.emissive ? src.emissive.clone() : new THREE.Color('#000000'),
    emissiveMap: src.emissiveMap || null,
    emissiveIntensity: src.emissiveIntensity ?? 1,
    alphaMap: src.alphaMap || null,
    roughness: src.roughness ?? 1,
    metalness: src.metalness ?? 0,
    alphaTest: src.alphaTest || 0,
    transparent: Boolean(src.transparent),
    opacity: src.opacity ?? 1,
    side: src.side ?? THREE.FrontSide,
    vertexColors: withVertexColors || Boolean(src.vertexColors),
  });
  if (src.normalScale) mat.normalScale.copy(src.normalScale);
  return mat;
}
