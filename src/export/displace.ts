/**
 * JavaScript line-boil bake for the PNG export fallback.
 *
 * Browsers do not all rasterize SVG filters (feTurbulence + feDisplacementMap)
 * when an SVG is drawn into a canvas. This module reproduces the same effect
 * directly on RGBA pixels: seeded value noise displaces each pixel by at most
 * half the scale, using nearest-neighbour sampling so ink colours stay exact.
 *
 * Pure functions, no DOM needed.
 */
import { BOIL_BASE_FREQUENCY, BOIL_NUM_OCTAVES } from '../boil/frames';

export type DisplaceOptions = {
  /** Seed for the noise field (different seeds give different boil frames). */
  seed: number;
  /** Maximum displacement in px (each pixel moves at most scale / 2). */
  scale: number;
  /** Base noise frequency in 1/px (default BOIL_BASE_FREQUENCY). */
  baseFrequency?: number;
  /** Number of noise octaves (default BOIL_NUM_OCTAVES). 0 = flat. */
  octaves?: number;
};

function hash2(ix: number, iy: number, seed: number): number {
  let h =
    Math.imul(ix | 0, 374761393) ^
    Math.imul(iy | 0, 668265263) ^
    Math.imul((seed | 0) + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * 2D value noise in [0, 1). Deterministic for a given (x, y, seed) and
 * continuous across lattice cells (smoothstep interpolation of the 4 corners).
 */
export function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const v00 = hash2(ix, iy, seed);
  const v10 = hash2(ix + 1, iy, seed);
  const v01 = hash2(ix, iy + 1, seed);
  const v11 = hash2(ix + 1, iy + 1, seed);

  const top = v00 + (v10 - v00) * fx;
  const bottom = v01 + (v11 - v01) * fx;
  return top + (bottom - top) * fy;
}

/**
 * Octave sum of value noise in [0, 1). With octaves <= 0 the field is flat at
 * 0.5 (no displacement).
 */
export function fbmNoise(
  x: number,
  y: number,
  seed: number,
  octaves: number = BOIL_NUM_OCTAVES,
  lacunarity: number = 2,
  gain: number = 0.5,
): number {
  const count = Math.floor(octaves);
  if (!(count > 0)) return 0.5;

  let sum = 0;
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    sum += amplitude * valueNoise(x * frequency, y * frequency, seed + i * 1013);
    total += amplitude;
    amplitude *= gain;
    frequency *= lacunarity;
  }
  return sum / total;
}

/**
 * Displace an RGBA buffer with seeded noise. Returns a new buffer of the same
 * size. A transparent source pixel stays transparent; a scale of 0 returns a
 * copy of the source unchanged.
 */
export function displaceImage(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  opts: DisplaceOptions,
): Uint8ClampedArray {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error('Image width and height must be positive integers.');
  }
  if (source.length !== width * height * 4) {
    throw new Error(
      `Image buffer length ${source.length} does not match ${width}x${height} RGBA (${width * height * 4}).`,
    );
  }

  const { seed, scale } = opts;
  if (!Number.isFinite(scale) || scale === 0) {
    return new Uint8ClampedArray(source);
  }

  const baseFrequency = opts.baseFrequency ?? BOIL_BASE_FREQUENCY;
  const octaves = opts.octaves ?? BOIL_NUM_OCTAVES;
  const out = new Uint8ClampedArray(source.length);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const nx = x * baseFrequency;
      const ny = y * baseFrequency;
      const dx = (fbmNoise(nx, ny, seed, octaves) - 0.5) * scale;
      const dy = (fbmNoise(nx, ny, seed + 9176, octaves) - 0.5) * scale;
      // |dx|, |dy| < scale / 2, so the rounded shift is at most scale / 2
      // for an even scale.
      const sx = x + Math.round(dx);
      const sy = y + Math.round(dy);
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;

      const src = (sy * width + sx) * 4;
      const dst = (y * width + x) * 4;
      out[dst] = source[src]!;
      out[dst + 1] = source[src + 1]!;
      out[dst + 2] = source[src + 2]!;
      out[dst + 3] = source[src + 3]!;
    }
  }

  return out;
}

export default displaceImage;
