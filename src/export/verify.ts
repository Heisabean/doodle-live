/**
 * Pixel check for the exported sprite sheet.
 *
 * The SVG filter path is only trusted when the rasterized PNG actually shows
 * three non-empty tiles that differ from each other. When a browser ignores
 * feTurbulence/feDisplacementMap, the three tiles come out identical and this
 * check fails, so the exporter can bake the boil on canvas instead.
 *
 * Pure functions over an RGBA buffer, no DOM needed.
 */

export const SPRITE_DIFF_THRESHOLD = 16;
export const SPRITE_MIN_DIFF_PCT = 0.5;

export type PairDiff = {
  pair: string;
  diffPixels: number;
  unionNonTransparent: number;
  diffPct: number;
  pass: boolean;
};

export type SpriteSheetVerification = {
  ok: boolean;
  tilesNonTransparent: number[];
  pairs: PairDiff[];
  failures: string[];
};

export type VerifyOptions = {
  /** Max RGBA channel delta that still counts as the same pixel (default 16). */
  threshold?: number;
  /** Minimum share of changed character pixels per tile pair (default 0.5%). */
  minDiffPct?: number;
  /** Minimum non-transparent pixels for a tile to count as non-empty (default 1). */
  minTilePixels?: number;
};

/** Compare RGBA tiles from one pixel buffer (tiles laid out left to right). */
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

/**
 * Check that every tile has character pixels and every pair of tiles differs
 * by at least `minDiffPct` percent of the character pixels (channel delta
 * above `threshold`).
 */
export function verifySpriteSheetPixels(
  pixels: Uint8ClampedArray,
  width: number,
  tileSize: number,
  tileCount: number,
  opts: VerifyOptions = {},
): SpriteSheetVerification {
  const threshold = opts.threshold ?? SPRITE_DIFF_THRESHOLD;
  const minDiffPct = opts.minDiffPct ?? SPRITE_MIN_DIFF_PCT;
  const minTilePixels = opts.minTilePixels ?? 1;

  if (!Number.isInteger(tileSize) || tileSize <= 0 || !Number.isInteger(tileCount) || tileCount <= 0) {
    throw new Error('tileSize and tileCount must be positive integers.');
  }
  if (width !== tileSize * tileCount) {
    throw new Error(`Sheet width ${width} does not match ${tileCount} tiles of ${tileSize}px.`);
  }
  const expected = width * tileSize * 4;
  if (pixels.length !== expected) {
    throw new Error(`Pixel buffer length ${pixels.length} does not match ${expected}.`);
  }

  const { tilesNonTransparent, pairs } = diffTiles(
    pixels,
    width,
    tileSize,
    tileCount,
    threshold,
    minDiffPct,
  );

  const failures: string[] = [];
  const allEmpty = tilesNonTransparent.every((count) => count === 0);
  if (allEmpty) {
    failures.push('the sprite sheet is fully transparent');
  } else {
    tilesNonTransparent.forEach((count, tile) => {
      if (count < minTilePixels) {
        failures.push(`tile ${tile} is empty (${count} non-transparent pixels)`);
      }
    });
  }
  for (const pair of pairs) {
    if (!pair.pass) {
      failures.push(
        `tiles ${pair.pair} differ in only ${pair.diffPct}% of character pixels (need >= ${minDiffPct}%)`,
      );
    }
  }

  return {
    ok: failures.length === 0,
    tilesNonTransparent,
    pairs,
    failures,
  };
}
