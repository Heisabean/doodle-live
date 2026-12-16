/**
 * ?selftest=1 mode: no network, no API. Loads the canonical hero cat and runs
 * the REAL exportSpriteSheet() path, then measures the exported PNG tiles
 * pixel by pixel to prove the line boil survives rasterization. Reports which
 * path (SVG filters or JavaScript canvas bake) produced the sheet and probes
 * both paths for diagnostics.
 */
import { HERO_CAT_SVG } from './examples/hero-cat';
import { sanitizeSvg } from './svg/sanitize';
import { BOIL_FRAME_COUNT, BOIL_SEEDS, BOIL_TILE_SIZE } from './boil/frames';
import {
  exportSpriteSheet,
  type ExportPath,
} from './export/spritesheet';
import {
  SPRITE_DIFF_THRESHOLD,
  SPRITE_MIN_DIFF_PCT,
  verifySpriteSheetPixels,
  type PairDiff,
} from './export/verify';

export const SELFTEST_DIFF_THRESHOLD = SPRITE_DIFF_THRESHOLD;
export const SELFTEST_MIN_DIFF_PCT = SPRITE_MIN_DIFF_PCT;

export type SelftestPathResult = {
  path: ExportPath;
  ok: boolean;
  error?: string;
  tilesNonTransparent?: number[];
  pairs?: PairDiff[];
};

export type SelftestResult = {
  ok: boolean;
  error?: string;
  /** Which path the auto export used for the PNG below. */
  path?: ExportPath;
  /** Diagnostics for each forced path ('svg' and 'canvas'). */
  paths?: Partial<Record<ExportPath, SelftestPathResult>>;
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

async function probePath(safeSvg: string, mode: ExportPath): Promise<SelftestPathResult> {
  try {
    const result = await exportSpriteSheet(safeSvg, { mode });
    return {
      path: result.path,
      ok: result.verification.ok,
      tilesNonTransparent: result.verification.tilesNonTransparent,
      pairs: result.verification.pairs,
    };
  } catch (error) {
    return {
      path: mode,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function runSelftest(): Promise<SelftestResult> {
  const startedAt = performance.now();
  try {
    const safe = sanitizeSvg(HERO_CAT_SVG);
    if (!safe) throw new Error('Sanitized hero SVG is empty.');

    // Real export path (auto: SVG filters with a canvas-bake fallback).
    const exported = await exportSpriteSheet(safe);
    const pngDataUrl = await blobToDataUrl(exported.blob);
    const { width, height } = exported;
    const tileSize = exported.width / BOIL_FRAME_COUNT;
    if (tileSize !== BOIL_TILE_SIZE) {
      throw new Error(`Expected tile size ${BOIL_TILE_SIZE}, got ${tileSize}.`);
    }

    // Decode the actual PNG and check its pixels (not just the pre-encode canvas).
    const image = await loadImage(pngDataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Canvas 2D is not available.');
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const imageData = context.getImageData(0, 0, width, height);

    const verification = verifySpriteSheetPixels(
      imageData.data,
      width,
      tileSize,
      BOIL_FRAME_COUNT,
    );

    // Probe both paths so the report shows what each does in this browser.
    const svgProbe = await probePath(safe, 'svg');
    const canvasProbe = await probePath(safe, 'canvas');

    return {
      ok: verification.ok,
      path: exported.path,
      paths: { svg: svgProbe, canvas: canvasProbe },
      width,
      height,
      tileSize,
      threshold: SPRITE_DIFF_THRESHOLD,
      minDiffPct: SPRITE_MIN_DIFF_PCT,
      seeds: BOIL_SEEDS,
      tilesNonTransparent: verification.tilesNonTransparent,
      pairs: verification.pairs,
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
