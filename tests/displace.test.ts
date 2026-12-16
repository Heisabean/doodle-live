import { describe, expect, it } from 'vitest';
import {
  BOIL_BASE_FREQUENCY,
  BOIL_NUM_OCTAVES,
  BOIL_SCALE,
  BOIL_SEEDS,
} from '../src/boil/frames';
import { displaceImage, fbmNoise, valueNoise } from '../src/export/displace';
import { verifySpriteSheetPixels } from '../src/export/verify';

function makeTile(tileSize: number, stripes = 4): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(tileSize * tileSize * 4);
  const ink = [40, 40, 40, 255];
  const fill = (x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y += 1) {
      for (let x = x0; x < x0 + w; x += 1) {
        if (x < 0 || y < 0 || x >= tileSize || y >= tileSize) continue;
        const o = (y * tileSize + x) * 4;
        pixels[o] = ink[0]!;
        pixels[o + 1] = ink[1]!;
        pixels[o + 2] = ink[2]!;
        pixels[o + 3] = ink[3]!;
      }
    }
  };
  const stripeWidth = Math.max(2, Math.floor(tileSize / 10));
  for (let k = 0; k < stripes; k += 1) {
    const x = Math.floor(tileSize * 0.1) + k * Math.floor(tileSize * 0.2);
    fill(x, Math.floor(tileSize * 0.1), stripeWidth, Math.floor(tileSize * 0.8));
  }
  fill(Math.floor(tileSize * 0.06), Math.floor(tileSize * 0.45), Math.floor(tileSize * 0.88), stripeWidth);
  return pixels;
}

describe('value noise', () => {
  it('stays in [0, 1) and is deterministic', () => {
    for (let i = 0; i < 500; i += 1) {
      const x = (i % 37) * 0.73 - 11.5;
      const y = Math.floor(i / 37) * 0.41 + 3.2;
      const a = valueNoise(x, y, 7);
      const b = valueNoise(x, y, 7);
      expect(a).toBe(b);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
    }
  });

  it('is continuous across lattice cells', () => {
    const eps = 1e-6;
    for (const y of [0.25, 1.75, 4.5]) {
      expect(Math.abs(valueNoise(1 - eps, y, 3) - valueNoise(1 + eps, y, 3))).toBeLessThan(1e-4);
    }
    for (const x of [0.25, 2.5, 5.75]) {
      expect(Math.abs(valueNoise(x, 3 - eps, 3) - valueNoise(x, 3 + eps, 3))).toBeLessThan(1e-4);
    }
  });

  it('changes with the seed', () => {
    const values = new Set<number>();
    for (const seed of [1, 2, 3, 99]) values.add(valueNoise(12.3, 4.7, seed));
    expect(values.size).toBe(4);
  });

  it('keeps the octave sum in [0, 1) and is flat without octaves', () => {
    for (let i = 0; i < 300; i += 1) {
      const x = (i % 29) * 1.37;
      const y = Math.floor(i / 29) * 0.91;
      const v = fbmNoise(x, y, 11, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(fbmNoise(0.3, 0.4, 5, 0)).toBe(0.5);
    expect(fbmNoise(12.3, 4.7, 5, 0)).toBe(0.5);
    expect(fbmNoise(-9.1, 22.8, 5, 0)).toBe(0.5);
  });
});

describe('displaceImage', () => {
  const opts = {
    seed: BOIL_SEEDS[0],
    scale: BOIL_SCALE,
    baseFrequency: BOIL_BASE_FREQUENCY,
    octaves: BOIL_NUM_OCTAVES,
  };

  it('rejects a buffer that does not match the size', () => {
    expect(() => displaceImage(new Uint8ClampedArray(10), 4, 4, opts)).toThrow(/does not match/i);
    expect(() => displaceImage(new Uint8ClampedArray(0), 0, 4, opts)).toThrow(/positive/i);
  });

  it('leaves an empty tile empty', () => {
    const source = new Uint8ClampedArray(16 * 16 * 4);
    const out = displaceImage(source, 16, 16, opts);
    expect(out.every((value) => value === 0)).toBe(true);
  });

  it('returns the source unchanged when the scale is 0', () => {
    const source = makeTile(16);
    const out = displaceImage(source, 16, 16, { ...opts, scale: 0 });
    expect(Array.from(out)).toEqual(Array.from(source));
  });

  it('is deterministic per seed and differs between seeds', () => {
    const source = makeTile(32);
    const a = displaceImage(source, 32, 32, opts);
    const b = displaceImage(source, 32, 32, opts);
    const c = displaceImage(source, 32, 32, { ...opts, seed: BOIL_SEEDS[1] });
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(a)).not.toEqual(Array.from(c));
  });

  it('moves edges by at most half the scale and keeps the ink colour', () => {
    const size = 48;
    const scale = 8;
    const source = new Uint8ClampedArray(size * size * 4);
    const ink = [30, 120, 200, 255];
    // A solid vertical bar in the middle of the tile.
    const barX0 = 20;
    const barX1 = 28;
    for (let y = 0; y < size; y += 1) {
      for (let x = barX0; x < barX1; x += 1) {
        const o = (y * size + x) * 4;
        source[o] = ink[0]!;
        source[o + 1] = ink[1]!;
        source[o + 2] = ink[2]!;
        source[o + 3] = ink[3]!;
      }
    }

    const out = displaceImage(source, size, size, { ...opts, scale });
    const maxShift = scale / 2;
    let sawShift = false;
    let inkRows = 0;

    for (let y = 0; y < size; y += 1) {
      let left = -1;
      let right = -1;
      for (let x = 0; x < size; x += 1) {
        const o = (y * size + x) * 4;
        const alpha = out[o + 3]!;
        if (alpha === 0) continue;
        if (left === -1) left = x;
        right = x;
        // Nearest-neighbour sampling keeps the exact ink colour.
        expect([out[o], out[o + 1], out[o + 2], out[o + 3]]).toEqual(ink);
      }
      // Rows at the very top/bottom can sample outside the tile and be
      // clipped; only check rows where the bar survives (most of it).
      if (left === -1 || right - left + 1 < (barX1 - barX0) / 2) continue;
      inkRows += 1;
      if (left !== barX0 || right !== barX1 - 1) sawShift = true;
      expect(Math.abs(left - barX0)).toBeLessThanOrEqual(maxShift);
      expect(Math.abs(right - (barX1 - 1))).toBeLessThanOrEqual(maxShift);
    }
    expect(inkRows).toBeGreaterThan(size / 2);
    expect(sawShift).toBe(true);
  });

  it('gives three tiles that pass the sprite sheet pixel check', () => {
    const tileSize = 64;
    const width = tileSize * 3;
    const sheet = new Uint8ClampedArray(width * tileSize * 4);
    const source = makeTile(tileSize);
    for (let tile = 0; tile < 3; tile += 1) {
      const displaced = displaceImage(source, tileSize, tileSize, {
        ...opts,
        seed: BOIL_SEEDS[tile],
      });
      for (let y = 0; y < tileSize; y += 1) {
        const srcStart = y * tileSize * 4;
        const dstStart = (y * width + tile * tileSize) * 4;
        sheet.set(displaced.subarray(srcStart, srcStart + tileSize * 4), dstStart);
      }
    }
    const verification = verifySpriteSheetPixels(sheet, width, tileSize, 3);
    expect(verification.failures).toEqual([]);
    expect(verification.ok).toBe(true);
    expect(verification.tilesNonTransparent.every((count) => count > 0)).toBe(true);
  });
});
