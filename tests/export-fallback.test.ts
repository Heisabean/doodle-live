// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';
import {
  buildPlainTile,
  composePlainSpriteSheetSvg,
  exportSpriteSheet,
  svgToDataUrl,
} from '../src/export/spritesheet';
import { DOWNLOAD_REVOKE_DELAY_MS, downloadBlob } from '../src/export/download';
import { verifySpriteSheetPixels } from '../src/export/verify';

type Rendered = {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  tainted: boolean;
};

type Harness = {
  filterMode: 'works' | 'ignored';
  taintFiltered: boolean;
  taintPlain: boolean;
  blobRefused: boolean;
  decodeFails: boolean;
  dataUrlUsed: boolean;
  blobUrls: Map<string, Blob>;
  blobPixels: Map<Blob, { pixels: Uint8ClampedArray; width: number; height: number }>;
  renderSvg(svg: string): Rendered;
};

let state: Harness;
let blobSeq = 0;

function paintPattern(
  pixels: Uint8ClampedArray,
  sheetWidth: number,
  tileSize: number,
  tile: number,
  shiftX: number,
  shiftY: number,
): void {
  const ink = [35, 35, 35, 255];
  const fill = (lx: number, ly: number, w: number, h: number) => {
    for (let y = ly; y < ly + h; y += 1) {
      for (let x = lx; x < lx + w; x += 1) {
        if (x < 0 || y < 0 || x >= tileSize || y >= tileSize) continue;
        const o = (y * sheetWidth + tile * tileSize + x) * 4;
        pixels[o] = ink[0]!;
        pixels[o + 1] = ink[1]!;
        pixels[o + 2] = ink[2]!;
        pixels[o + 3] = ink[3]!;
      }
    }
  };
  const stripeWidth = Math.max(2, Math.floor(tileSize / 10));
  for (let k = 0; k < 4; k += 1) {
    const x = Math.floor(tileSize * 0.1) + k * Math.floor(tileSize * 0.2) + shiftX;
    fill(x, Math.floor(tileSize * 0.1) + shiftY, stripeWidth, Math.floor(tileSize * 0.8));
  }
  fill(
    Math.floor(tileSize * 0.06) + shiftX,
    Math.floor(tileSize * 0.45) + shiftY,
    Math.floor(tileSize * 0.88),
    stripeWidth,
  );
}

function renderSvg(svg: string): Rendered {
  const widthMatch = /<svg\b[^>]*\bwidth="(\d+)"/.exec(svg);
  const heightMatch = /<svg\b[^>]*\bheight="(\d+)"/.exec(svg);
  const width = widthMatch ? Number(widthMatch[1]) : 0;
  const height = heightMatch ? Number(heightMatch[1]) : 0;
  const filtered = /<feTurbulence\b/.test(svg);
  const tainted = filtered ? state.taintFiltered || state.taintPlain : state.taintPlain;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const tileSize = height;
  const tileCount = height > 0 ? Math.max(1, Math.round(width / height)) : 0;
  for (let tile = 0; tile < tileCount; tile += 1) {
    const useFilter = filtered && state.filterMode === 'works';
    const shiftX = useFilter ? tile * 2 : 0;
    const shiftY = useFilter ? tile * 1 : 0;
    paintPattern(pixels, width, tileSize, tile, shiftX, shiftY);
  }
  return { width, height, pixels, tainted };
}

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  width = 0;
  height = 0;
  pixels: Uint8ClampedArray | null = null;
  tainted = false;
  private _src = '';

  decode(): Promise<void> {
    return Promise.resolve();
  }

  set src(value: string) {
    this._src = value;
    void this.load(value);
  }

  get src(): string {
    return this._src;
  }

  private async load(url: string): Promise<void> {
    await Promise.resolve();
    try {
      let svg: string;
      if (url.startsWith('blob:')) {
        if (state.blobRefused) throw new Error('blob URLs refused');
        const blob = state.blobUrls.get(url);
        if (!blob) throw new Error('unknown blob URL');
        svg = await blob.text();
      } else if (url.startsWith('data:image/svg+xml;base64,')) {
        state.dataUrlUsed = true;
        svg = Buffer.from(
          url.slice('data:image/svg+xml;base64,'.length),
          'base64',
        ).toString('utf8');
      } else {
        throw new Error('unsupported URL');
      }
      if (state.decodeFails) throw new Error('decode failed');
      const rendered = state.renderSvg(svg);
      this.width = rendered.width;
      this.height = rendered.height;
      this.pixels = rendered.pixels;
      this.tainted = rendered.tainted;
      this.onload?.();
    } catch {
      this.onerror?.();
    }
  }
}

function createFakeCanvas() {
  const canvas = {
    width: 0,
    height: 0,
    pixels: new Uint8ClampedArray(0),
    tainted: false,
    fillStyle: '#000000',
    ensure() {
      const size = canvas.width * canvas.height * 4;
      if (canvas.pixels.length !== size) canvas.pixels = new Uint8ClampedArray(size);
    },
    getContext() {
      return {
        fillStyle: '#000000',
        clearRect() {
          canvas.ensure();
          canvas.pixels.fill(0);
          canvas.tainted = false;
        },
        fillRect(x: number, y: number, w: number, h: number) {
          canvas.ensure();
          const fill = (this as { fillStyle: string }).fillStyle;
          const rgb =
            fill.toLowerCase() === '#ffffff' || fill.toLowerCase() === 'white'
              ? [255, 255, 255, 255]
              : [0, 0, 0, 255];
          for (let py = y; py < y + h; py += 1) {
            for (let px = x; px < x + w; px += 1) {
              if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) continue;
              const o = (py * canvas.width + px) * 4;
              canvas.pixels[o] = rgb[0]!;
              canvas.pixels[o + 1] = rgb[1]!;
              canvas.pixels[o + 2] = rgb[2]!;
              canvas.pixels[o + 3] = rgb[3]!;
            }
          }
        },
        drawImage(
          source: { pixels: Uint8ClampedArray | null; width: number; height: number; tainted?: boolean },
          dx: number,
          dy: number,
          dw: number,
          dh: number,
        ) {
          canvas.ensure();
          const src = source.pixels ?? new Uint8ClampedArray(0);
          if (source.tainted) canvas.tainted = true;
          const srcW = source.width;
          const srcH = source.height;
          for (let y = 0; y < dh; y += 1) {
            for (let x = 0; x < dw; x += 1) {
              const dstX = dx + x;
              const dstY = dy + y;
              if (dstX < 0 || dstY < 0 || dstX >= canvas.width || dstY >= canvas.height) continue;
              const sx = Math.min(srcW - 1, Math.floor((x * srcW) / dw));
              const sy = Math.min(srcH - 1, Math.floor((y * srcH) / dh));
              const si = (sy * srcW + sx) * 4;
              const di = (dstY * canvas.width + dstX) * 4;
              const sa = (src[si + 3] ?? 0) / 255;
              if (sa <= 0) continue;
              const da = canvas.pixels[di + 3]! / 255;
              const oa = sa + da * (1 - sa);
              if (oa <= 0) continue;
              for (let c = 0; c < 3; c += 1) {
                canvas.pixels[di + c] = Math.round(
                  ((src[si + c] ?? 0) * sa + canvas.pixels[di + c]! * da * (1 - sa)) / oa,
                );
              }
              canvas.pixels[di + 3] = Math.round(oa * 255);
            }
          }
        },
        getImageData() {
          if (canvas.tainted) {
            const error = new Error('The canvas has been tainted by cross-origin data.');
            error.name = 'SecurityError';
            throw error;
          }
          canvas.ensure();
          return {
            data: new Uint8ClampedArray(canvas.pixels),
            width: canvas.width,
            height: canvas.height,
          };
        },
        createImageData(w: number, h: number) {
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        },
        putImageData(imageData: { data: Uint8ClampedArray }, dx = 0, dy = 0) {
          canvas.ensure();
          canvas.pixels.set(imageData.data, (dy * canvas.width + dx) * 4);
          canvas.tainted = false;
        },
      };
    },
    toBlob(callback: (blob: Blob | null) => void, type = 'image/png') {
      canvas.ensure();
      const blob = new Blob([JSON.stringify({ w: canvas.width, h: canvas.height })], { type });
      state.blobPixels.set(blob, {
        pixels: new Uint8ClampedArray(canvas.pixels),
        width: canvas.width,
        height: canvas.height,
      });
      callback(blob);
    },
  };
  return canvas;
}

const originalCreateObjectURL = (URL as unknown as Record<string, unknown>).createObjectURL;
const originalRevokeObjectURL = (URL as unknown as Record<string, unknown>).revokeObjectURL;
const originalCreateElement: (
  tag: string,
  options?: ElementCreationOptions,
) => HTMLElement = document.createElement.bind(document);

beforeEach(() => {
  blobSeq = 0;
  state = {
    filterMode: 'works',
    taintFiltered: false,
    taintPlain: false,
    blobRefused: false,
    decodeFails: false,
    dataUrlUsed: false,
    blobUrls: new Map(),
    blobPixels: new Map(),
    renderSvg,
  };
  vi.stubGlobal('Image', FakeImage);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: unknown) => {
    if (String(tag).toLowerCase() === 'canvas') {
      return createFakeCanvas() as unknown as HTMLElement;
    }
    return originalCreateElement(tag, options as ElementCreationOptions | undefined);
  }) as typeof document.createElement);
  (URL as unknown as Record<string, unknown>).createObjectURL = (blob: Blob) => {
    const url = `blob:fake/${++blobSeq}`;
    state.blobUrls.set(url, blob);
    return url;
  };
  (URL as unknown as Record<string, unknown>).revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  (URL as unknown as Record<string, unknown>).createObjectURL = originalCreateObjectURL;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = originalRevokeObjectURL;
});

const TILE = 32;

describe('exportSpriteSheet fallback', () => {
  it('uses the SVG filter path when the tiles come out different', async () => {
    state.filterMode = 'works';
    const result = await exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE });
    expect(result.path).toBe('svg');
    expect(result.verification.ok).toBe(true);
    expect(result.sheetSvg).toContain('feTurbulence');
    expect(result.width).toBe(TILE * 3);
    expect(result.height).toBe(TILE);
    expect(result.blob.type).toBe('image/png');
  });

  it('bakes the boil on the canvas when the browser ignores the filters', async () => {
    state.filterMode = 'ignored';
    const result = await exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE });
    expect(result.path).toBe('canvas');
    expect(result.verification.ok).toBe(true);
    const encoded = state.blobPixels.get(result.blob);
    expect(encoded).toBeDefined();
    const recheck = verifySpriteSheetPixels(
      encoded!.pixels,
      result.width,
      TILE,
      3,
    );
    expect(recheck.ok).toBe(true);
    expect(recheck.pairs.every((pair) => pair.diffPixels > 0)).toBe(true);
  });

  it('bakes the boil on the canvas when the filtered image taints the canvas', async () => {
    state.filterMode = 'works';
    state.taintFiltered = true;
    const result = await exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE });
    expect(result.path).toBe('canvas');
    expect(result.verification.ok).toBe(true);
  });

  it('loads the SVG from a data: URL when blob: images are refused', async () => {
    state.blobRefused = true;
    state.filterMode = 'works';
    const result = await exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE });
    expect(state.dataUrlUsed).toBe(true);
    expect(result.path).toBe('svg');
    expect(result.verification.ok).toBe(true);
  });

  it('reports an error when no SVG image can be decoded', async () => {
    state.decodeFails = true;
    await expect(exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE })).rejects.toThrow(
      /decode the SVG image/i,
    );
  });

  it('reports an error when the page cannot read even the plain drawing', async () => {
    state.filterMode = 'ignored';
    state.taintPlain = true;
    await expect(exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE })).rejects.toThrow(
      /read the sprite sheet pixels/i,
    );
  });

  it('does not fall back when one path is asked for by name', async () => {
    state.filterMode = 'ignored';
    await expect(
      exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE, mode: 'svg' }),
    ).rejects.toThrow(/pixel check/i);

    state.filterMode = 'works';
    state.taintFiltered = true;
    await expect(
      exportSpriteSheetForTest('svg'),
    ).rejects.toThrow(/tainted/i);

    state.taintFiltered = false;
    const canvasOnly = await exportSpriteSheet(HERO_CAT_SVG, {
      tileSize: TILE,
      mode: 'canvas',
    });
    expect(canvasOnly.path).toBe('canvas');
    expect(canvasOnly.verification.ok).toBe(true);
  });

  it('keeps the sheet transparent by default and fills it on request', async () => {
    const transparent = await exportSpriteSheet(HERO_CAT_SVG, {
      tileSize: TILE,
      mode: 'canvas',
    });
    const transparentPixels = state.blobPixels.get(transparent.blob)!.pixels;
    expect(transparentPixels[3]).toBe(0);

    const white = await exportSpriteSheet(HERO_CAT_SVG, {
      tileSize: TILE,
      mode: 'canvas',
      background: 'white',
    });
    const whitePixels = state.blobPixels.get(white.blob)!.pixels;
    expect(Array.from(whitePixels.subarray(0, 4))).toEqual([255, 255, 255, 255]);
  });
});

function exportSpriteSheetForTest(mode: 'svg' | 'canvas') {
  return exportSpriteSheet(HERO_CAT_SVG, { tileSize: TILE, mode });
}

describe('export helpers', () => {
  it('builds a plain tile without any filter', () => {
    const tile = buildPlainTile(HERO_CAT_SVG);
    expect(tile).not.toContain('feTurbulence');
    expect(tile).not.toContain('<filter');
    expect(tile).not.toContain('filter=');
    expect(tile).not.toContain('<defs');
    const doc = new DOMParser().parseFromString(tile, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 512 512');
    expect(doc.documentElement.children.length).toBeGreaterThan(0);
  });

  it('composes a plain sheet with three tiles and no filters', () => {
    const sheet = composePlainSpriteSheetSvg(HERO_CAT_SVG, { tileSize: 16 });
    expect(sheet).not.toContain('feTurbulence');
    const doc = new DOMParser().parseFromString(sheet, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.getAttribute('width')).toBe('48');
    expect(doc.querySelectorAll('svg > svg')).toHaveLength(3);
  });

  it('encodes an SVG as a data: URL that decodes back', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>고양이 ✓</text></svg>';
    const url = svgToDataUrl(svg);
    expect(url.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const decoded = Buffer.from(url.slice('data:image/svg+xml;base64,'.length), 'base64').toString(
      'utf8',
    );
    expect(decoded).toBe(svg);
  });

  it('keeps the download URL alive until well after the click', () => {
    vi.useFakeTimers();
    try {
      const revoke = vi.fn();
      const create = vi.fn(() => 'blob:download-url');
      (URL as unknown as Record<string, unknown>).createObjectURL = create;
      (URL as unknown as Record<string, unknown>).revokeObjectURL = revoke;
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

      downloadBlob(new Blob(['x'], { type: 'image/png' }), 'doodle-live-sheet.png');

      expect(create).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(DOWNLOAD_REVOKE_DELAY_MS).toBeGreaterThanOrEqual(30_000);

      vi.advanceTimersByTime(5_000);
      expect(revoke).not.toHaveBeenCalled();

      vi.advanceTimersByTime(DOWNLOAD_REVOKE_DELAY_MS);
      expect(revoke).toHaveBeenCalledWith('blob:download-url');
    } finally {
      vi.useRealTimers();
    }
  });
});
