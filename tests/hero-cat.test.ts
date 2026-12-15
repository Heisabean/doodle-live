import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';
import { RAINCOAT_CAT_SVG } from '../src/examples/raincoat-cat';

describe('canonical hero character', () => {
  it('exports src/examples/hero-cat.svg byte-for-byte', () => {
    const file = readFileSync(
      new URL('../src/examples/hero-cat.svg', import.meta.url),
      'utf8',
    );
    expect(HERO_CAT_SVG).toBe(file);
  });

  it('is the canonical tuned reference from the live-test round', () => {
    const canonical = readFileSync(
      new URL(
        '../docs/live-test/tuned/tuned-hero-1-smirk.svg',
        import.meta.url,
      ),
      'utf8',
    );
    expect(HERO_CAT_SVG).toBe(canonical);
  });

  it('matches the hero contract and palette', () => {
    for (const id of ['head', 'body', 'eyes', 'mouth', 'limbs']) {
      expect(HERO_CAT_SVG).toContain(`id="${id}"`);
    }
    // Rounded rabbit-like ears with pink insides out of the yellow hood,
    // gray face, pink triangle nose, center seam with two buttons, gray
    // feet, gray curled tail, small arm nub.
    for (const color of ['#f2c14e', '#e0a92e', '#9aa0aa', '#e58a8a', '#2b2b2b']) {
      expect(HERO_CAT_SVG).toContain(color);
    }
  });

  it('is a distinct example from the older raincoat cat', () => {
    expect(HERO_CAT_SVG).not.toBe(RAINCOAT_CAT_SVG);
  });
});
