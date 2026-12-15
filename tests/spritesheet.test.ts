// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildBoilFrames } from '../src/boil/frames';
import { composeSpriteSheetSvg } from '../src/export/spritesheet';
import { sanitizeSvg } from '../src/svg/sanitize';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

function parseSvg(markup: string): Document {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

describe('composeSpriteSheetSvg', () => {
  const frames = buildBoilFrames(sanitizeSvg(HERO_CAT_SVG));

  it('composes a 1536x512 SVG with 3 tiles at x=0/512/1024', () => {
    const sheet = composeSpriteSheetSvg(frames);
    const doc = parseSvg(sheet);
    const root = doc.documentElement;
    expect(root.getAttribute('width')).toBe('1536');
    expect(root.getAttribute('height')).toBe('512');
    expect(root.getAttribute('viewBox')).toBe('0 0 1536 512');

    const tiles = Array.from(root.children).filter(
      (child) => child.localName === 'svg',
    );
    expect(tiles).toHaveLength(3);
    expect(tiles.map((tile) => tile.getAttribute('x'))).toEqual(['0', '512', '1024']);
    expect(tiles.map((tile) => tile.getAttribute('y'))).toEqual(['0', '0', '0']);
    for (const tile of tiles) {
      expect(tile.getAttribute('width')).toBe('512');
      expect(tile.getAttribute('height')).toBe('512');
      expect(tile.getAttribute('viewBox')).toBe('0 0 512 512');
      expect(tile.querySelector('filter')).not.toBeNull();
      expect(tile.querySelector('g[filter] #head')).not.toBeNull();
    }
  });

  it('keeps the 3 distinct turbulence seeds inside the sheet', () => {
    const doc = parseSvg(composeSpriteSheetSvg(frames));
    const seeds = Array.from(doc.querySelectorAll('feTurbulence')).map((node) =>
      node.getAttribute('seed'),
    );
    expect(seeds).toEqual(['3', '11', '23']);
    const ids = Array.from(doc.querySelectorAll('filter')).map((node) =>
      node.getAttribute('id'),
    );
    expect(new Set(ids).size).toBe(3);
  });

  it('is transparent by default and can add a white background', () => {
    const transparent = parseSvg(composeSpriteSheetSvg(frames));
    expect(transparent.querySelector('rect')).toBeNull();

    const white = parseSvg(composeSpriteSheetSvg(frames, { background: 'white' }));
    const rect = white.querySelector('rect');
    expect(rect).not.toBeNull();
    expect(rect!.getAttribute('width')).toBe('1536');
    expect(rect!.getAttribute('height')).toBe('512');
    expect(rect!.getAttribute('fill')).toBe('#ffffff');
  });

  it('supports a custom tile size', () => {
    const doc = parseSvg(composeSpriteSheetSvg(frames, { tileSize: 256 }));
    expect(doc.documentElement.getAttribute('width')).toBe('768');
    expect(doc.documentElement.getAttribute('height')).toBe('256');
    const xs = Array.from(doc.querySelectorAll('svg > svg')).map((node) =>
      node.getAttribute('x'),
    );
    expect(xs).toEqual(['0', '256', '512']);
  });
});
