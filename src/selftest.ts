/**
 * ?selftest=1 mode: no network, no API. Loads the canonical hero cat, builds
 * the 3 boil frames, runs the REAL exportSpriteSheet() canvas path, and
 * measures the pixel difference between the exported PNG tiles to prove the
 * line boil survives rasterization.
 */
import { HERO_CAT_SVG } from './examples/hero-cat';
import { sanitizeSvg } from './svg/sanitize';
import { BOIL_FRAME_COUNT, BOIL_SEEDS, BOIL_TILE_SIZE, buildBoilFrames } from './boil/frames';
import { composeSpriteSheetSvg, rasterizeSvgToPng } from './export/spritesheet';

export const SELFTEST_DIFF_THRESHOLD = 16;
export const SELFTEST_MIN_DIFF_PCT = 0.5;

export type PairDiff = {
  pair: string;
  diffPixels: number;
  unionNonTransparent: number;
  diffPct: number;
  pass: boolean;
};

export type SelftestResult = {
  ok: boolean;
  error?: string;
  width?: number;
  height?: number;
  tileSize?: number;
  threshold?: number;
  minDiffPct?: number;
  seeds?: readonly number[];
  tilesNonTransparent?: number[];
  pairs?: PairDiff[];
  elapsedMs?: number;
  pngDataUrl?: string;
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read PNG blob.'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode exported PNG.'));
    image.src = src;
  });
}

/** Compare RGBA tiles from one 1536x512 pixel buffer. */
export function diffTiles(
  pixels: Uint8ClampedArray,
  width: number,
  tileSize: number,
  tileCount: number,
  threshold: number,
  minDiffPct: number,
): { tilesNonTransparent: number[]; pairs: PairDiff[] } {
  const tilesNonTransparent: number[] = [];
  for (let tile = 0; tile < tileCount; tile += 1) {
    let count = 0;
    for (let y = 0; y < tileSize; y += 1) {
      for (let x = 0; x < tileSize; x += 1) {
        const offset = (y * width + x + tile * tileSize) * 4;
        if (pixels[offset + 3]! > 0) count += 1;
      }
    }
    tilesNonTransparent.push(count);
  }

  const pairs: PairDiff[] = [];
  for (let a = 0; a < tileCount; a += 1) {
    for (let b = a + 1; b < tileCount; b += 1) {
      let diffPixels = 0;
      let unionNonTransparent = 0;
      for (let y = 0; y < tileSize; y += 1) {
        for (let x = 0; x < tileSize; x += 1) {
          const oa = (y * width + x + a * tileSize) * 4;
          const ob = (y * width + x + b * tileSize) * 4;
          const aa = pixels[oa + 3]!;
          const ab = pixels[ob + 3]!;
          if (aa === 0 && ab === 0) continue;
          unionNonTransparent += 1;
          const delta = Math.max(
            Math.abs(pixels[oa]! - pixels[ob]!),
            Math.abs(pixels[oa + 1]! - pixels[ob + 1]!),
            Math.abs(pixels[oa + 2]! - pixels[ob + 2]!),
            Math.abs(aa - ab),
          );
          if (delta > threshold) diffPixels += 1;
        }
      }
      const diffPct =
        unionNonTransparent > 0
          ? Math.round((diffPixels / unionNonTransparent) * 100 * 1000) / 1000
          : 0;
      pairs.push({
        pair: `${a}-${b}`,
        diffPixels,
        unionNonTransparent,
        diffPct,
        pass: unionNonTransparent > 0 && diffPct >= minDiffPct,
      });
    }
  }

  return { tilesNonTransparent, pairs };
}

export async function runSelftest(): Promise<SelftestResult> {
  const startedAt = performance.now();
  try {
    const safe = sanitizeSvg(HERO_CAT_SVG);
    if (!safe) throw new Error('Sanitized hero SVG is empty.');

    const frames = buildBoilFrames(safe);
    if (frames.length !== BOIL_FRAME_COUNT) {
      throw new Error(`Expected ${BOIL_FRAME_COUNT} frames, got ${frames.length}.`);
    }

    // Use the same pure compose + real rasterize path as the export button.
    const sheetSvg = composeSpriteSheetSvg(frames);
    const width = BOIL_TILE_SIZE * BOIL_FRAME_COUNT;
    const height = BOIL_TILE_SIZE;
    const blob = await rasterizeSvgToPng(sheetSvg, width, height);
    const pngDataUrl = await blobToDataUrl(blob);

    const image = await loadImage(pngDataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is not available.');
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);

    const { tilesNonTransparent, pairs } = diffTiles(
      imageData.data,
      width,
      BOIL_TILE_SIZE,
      BOIL_FRAME_COUNT,
      SELFTEST_DIFF_THRESHOLD,
      SELFTEST_MIN_DIFF_PCT,
    );

    const allNonEmpty = tilesNonTransparent.every((count) => count > 0);
    const allPass = pairs.every((pair) => pair.pass);

    return {
      ok: allNonEmpty && allPass,
      width,
      height,
      tileSize: BOIL_TILE_SIZE,
      threshold: SELFTEST_DIFF_THRESHOLD,
      minDiffPct: SELFTEST_MIN_DIFF_PCT,
      seeds: BOIL_SEEDS,
      tilesNonTransparent,
      pairs,
      elapsedMs: Math.round(performance.now() - startedAt),
      pngDataUrl,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      elapsedMs: Math.round(performance.now() - startedAt),
    };
  }
}
