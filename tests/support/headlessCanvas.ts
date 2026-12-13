/**
 * Shared headless 2D Canvas shim for Node regression checks.
 *
 * V7/V8 texture pipelines (`GroundTextures`, `IslandInfrastructure` road textures,
 * plant-bark materials) call `document.createElement('canvas')` and a Canvas2D
 * context. Outside a browser we provide a deterministic no-op implementation so the
 * real generators execute unchanged — the shim never writes to `src/` or user data.
 */
export function ensureHeadlessCanvasShim(): void {
  const g = globalThis as unknown as {
    document?: { createElement: (tag: string) => unknown };
  };
  if (typeof g.document !== 'undefined') return;

  const makeMockCtx = (width: number, height: number) => {
    const noop = () => undefined;
    const gradient = { addColorStop: noop };
    const base: Record<string, unknown> = {
      fillStyle: '#000000',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      globalAlpha: 1,
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      createPattern: () => ({}),
      createImageData: (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
      }),
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        width: w || width,
        height: h || height,
        data: new Uint8ClampedArray(Math.max(1, (w || width) * (h || height) * 4)),
      }),
    };
    return new Proxy(base, {
      get(target, prop: string | symbol) {
        if (prop in target) return target[prop as string];
        return noop;
      },
    });
  };

  g.document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') return {};
      const canvasObj = {
        width: 256,
        height: 256,
        getContext: () => makeMockCtx(canvasObj.width, canvasObj.height),
      };
      return canvasObj;
    },
  };
}
