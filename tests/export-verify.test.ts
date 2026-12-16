import { describe, expect, it } from 'vitest';
import { verifySpriteSheetPixels } from '../src/export/verify';

type TilePaint = (x: number, y: number) => [number, number, number, number] | null;

function makeSheet(tileSize: number, paints: TilePaint[]): Uint8ClampedArray {
  const width = tileSize * paints.length;
  const pixels = new Uint8ClampedArray(width * tileSize * 4);
  paints.forEach((paint, tile) => {
    for (let y = 0; y < tileSize; y += 1) {
      for (let x = 0; x < tileSize; x += 1) {
        const rgba = paint(x, y);
        if (!rgba) continue;
        const o = (y * width + tile * tileSize + x) * 4;
        pixels[o] = rgba[0];
        pixels[o + 1] = rgba[1];
        pixels[o + 2] = rgba[2];
        pixels[o + 3] = rgba[3];
      }
    }
  });
  return pixels;
}

function block(
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: [number, number, number, number],
): TilePaint {
  return (x, y) => (x >= x0 && x < x0 + w && y >= y0 && y < y0 + h ? color : null);
}

const INK: [number, number, number, number] = [30, 30, 30, 255];

describe('sprite sheet pixel check', () => {
  it('passes when every tile has the character and every pair differs', () => {
    const tileSize = 16;
    const sheet = makeSheet(tileSize, [
      block(2, 2, 6, 10, INK),
      block(4, 2, 6, 10, INK),
      block(6, 2, 6, 10, INK),
    ]);
    const result = verifySpriteSheetPixels(sheet, tileSize * 3, tileSize, 3);
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.tilesNonTransparent).toEqual([60, 60, 60]);
    expect(result.pairs).toHaveLength(3);
    expect(result.pairs.every((pair) => pair.pass)).toBe(true);
  });

  it('fails when the tiles are identical (filters were ignored)', () => {
    const tileSize = 16;
    const paint = block(2, 2, 6, 10, INK);
    const sheet = makeSheet(tileSize, [paint, paint, paint]);
    const result = verifySpriteSheetPixels(sheet, tileSize * 3, tileSize, 3);
    expect(result.ok).toBe(false);
    expect(result.pairs.every((pair) => pair.diffPixels === 0)).toBe(true);
    expect(result.failures.join(' ')).toMatch(/differ/i);
  });

  it('fails when one tile is empty', () => {
    const tileSize = 16;
    const sheet = makeSheet(tileSize, [
      block(2, 2, 6, 10, INK),
      () => null,
      block(6, 2, 6, 10, INK),
    ]);
    const result = verifySpriteSheetPixels(sheet, tileSize * 3, tileSize, 3);
    expect(result.ok).toBe(false);
    expect(result.tilesNonTransparent[1]).toBe(0);
    expect(result.failures.join(' ')).toMatch(/tile 1 is empty/i);
  });

  it('fails on a fully transparent sheet', () => {
    const tileSize = 16;
    const sheet = makeSheet(tileSize, [() => null, () => null, () => null]);
    const result = verifySpriteSheetPixels(sheet, tileSize * 3, tileSize, 3);
    expect(result.ok).toBe(false);
    expect(result.failures.join(' ')).toMatch(/fully transparent/i);
  });

  it('ignores channel differences up to the threshold', () => {
    const tileSize = 4;
    const base: [number, number, number, number] = [100, 100, 100, 255];
    const within: [number, number, number, number] = [116, 116, 116, 255]; // delta 16 == threshold
    const above: [number, number, number, number] = [117, 117, 117, 255]; // delta 17 > threshold

    const sheetWithin = makeSheet(tileSize, [
      () => base,
      () => within,
    ]);
    const withinResult = verifySpriteSheetPixels(sheetWithin, tileSize * 2, tileSize, 2);
    expect(withinResult.pairs[0]!.diffPixels).toBe(0);
    expect(withinResult.ok).toBe(false);

    const sheetAbove = makeSheet(tileSize, [
      () => base,
      () => above,
    ]);
    const aboveResult = verifySpriteSheetPixels(sheetAbove, tileSize * 2, tileSize, 2);
    expect(aboveResult.pairs[0]!.diffPixels).toBe(tileSize * tileSize);
    expect(aboveResult.ok).toBe(true);
  });

  it('needs at least the minimum share of changed pixels', () => {
    const tileSize = 32;
    // 32x32 = 1024 character pixels per tile.
    const basePaint: TilePaint = () => INK;
    const makeChanged = (count: number): TilePaint => (x, y) => {
      const index = y * tileSize + x;
      return index < count ? [220, 40, 40, 255] : INK;
    };

    // 4 / 1024 = 0.39% < 0.5% -> fails.
    const tooFew = makeSheet(tileSize, [basePaint, makeChanged(4)]);
    const fewResult = verifySpriteSheetPixels(tooFew, tileSize * 2, tileSize, 2);
    expect(fewResult.pairs[0]!.diffPct).toBeLessThan(0.5);
    expect(fewResult.ok).toBe(false);

    // 6 / 1024 = 0.59% >= 0.5% -> passes.
    const enough = makeSheet(tileSize, [basePaint, makeChanged(6)]);
    const enoughResult = verifySpriteSheetPixels(enough, tileSize * 2, tileSize, 2);
    expect(enoughResult.pairs[0]!.diffPct).toBeGreaterThanOrEqual(0.5);
    expect(enoughResult.ok).toBe(true);
  });
});
