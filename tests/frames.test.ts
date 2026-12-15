// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  BOIL_SEEDS,
  buildBoilFrames,
  extractCharacterContent,
} from '../src/boil/frames';
import { sanitizeSvg } from '../src/svg/sanitize';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

function parseSvg(markup: string): Document {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

describe('buildBoilFrames', () => {
  const safe = sanitizeSvg(HERO_CAT_SVG);

  it('returns exactly 3 SVG strings with the same 512x512 viewBox', () => {
    const frames = buildBoilFrames(safe);
    expect(frames).toHaveLength(3);
    for (const frame of frames) {
      const doc = parseSvg(frame);
      const root = doc.documentElement;
      expect(root.localName).toBe('svg');
      expect(root.getAttribute('viewBox')).toBe('0 0 512 512');
      expect(root.getAttribute('width')).toBe('512');
      expect(root.getAttribute('height')).toBe('512');
    }
  });

  it('uses different feTurbulence seeds and unique filter ids per frame', () => {
    const frames = buildBoilFrames(safe);
    expect(new Set(frames).size).toBe(3);

    const seeds = frames.map((frame) => {
      const doc = parseSvg(frame);
      const turbulence = doc.querySelector('feTurbulence');
      expect(turbulence).not.toBeNull();
      expect(turbulence!.getAttribute('type')).toBe('fractalNoise');
      expect(Number(turbulence!.getAttribute('numOctaves'))).toBe(2);
      const freq = Number(turbulence!.getAttribute('baseFrequency'));
      expect(freq).toBeGreaterThanOrEqual(0.02);
      expect(freq).toBeLessThanOrEqual(0.035);
      return turbulence!.getAttribute('seed');
    });
    expect(seeds).toEqual(BOIL_SEEDS.map(String));
    expect(new Set(seeds).size).toBe(3);

    const displacement = parseSvg(frames[0]).querySelector('feDisplacementMap');
    expect(displacement).not.toBeNull();
    expect(displacement!.getAttribute('xChannelSelector')).toBe('R');
    expect(displacement!.getAttribute('yChannelSelector')).toBe('G');
    const scale = Number(displacement!.getAttribute('scale'));
    expect(scale).toBeGreaterThanOrEqual(5);
    expect(scale).toBeLessThanOrEqual(8);

    const ids = frames.map((frame) =>
      parseSvg(frame).querySelector('filter')!.getAttribute('id'),
    );
    expect(new Set(ids).size).toBe(3);
    for (const frame of frames) {
      const doc = parseSvg(frame);
      const filter = doc.querySelector('filter')!;
      const group = doc.querySelector('g[filter]')!;
      expect(group.getAttribute('filter')).toBe(`url(#${filter.getAttribute('id')})`);
    }
  });

  it('keeps the character content inside the filtered group', () => {
    const frames = buildBoilFrames(safe);
    for (const frame of frames) {
      const doc = parseSvg(frame);
      const group = doc.querySelector('g[filter]')!;
      expect(group.querySelector('#head')).not.toBeNull();
      expect(group.querySelector('#mouth')).not.toBeNull();
      expect(group.querySelectorAll('path').length).toBeGreaterThan(10);
    }
  });

  it('honours options (seeds, scale, baseFrequency, offsets, idPrefix, size)', () => {
    const frames = buildBoilFrames(safe, {
      seeds: [1, 2, 3],
      scale: 7,
      baseFrequency: 0.03,
      numOctaves: 2,
      offsets: [
        [0, 0],
        [1, -1],
        [-1, 1],
      ],
      idPrefix: 'custom',
      size: 256,
    });
    const doc = parseSvg(frames[1]);
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 256 256');
    expect(doc.querySelector('feTurbulence')!.getAttribute('seed')).toBe('2');
    expect(doc.querySelector('feDisplacementMap')!.getAttribute('scale')).toBe('7');
    expect(doc.querySelector('filter')!.getAttribute('id')).toBe('custom-f1-s2');
    expect(doc.querySelector('g[filter] g')!.getAttribute('transform')).toBe(
      'translate(1 -1)',
    );
  });

  it('defensively strips model-supplied defs and filters from frame content', () => {
    const dirty = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><filter id="evil"><feTurbulence seed="9"/></filter></defs><g filter="url(#evil)"><path d="M0 0 L5 5 Z"/></g></svg>`;
    const content = extractCharacterContent(dirty);
    expect(content.toLowerCase()).not.toContain('<defs');
    expect(content.toLowerCase()).not.toContain('<filter');
    expect(content.toLowerCase()).not.toContain('feturbulence');
    expect(content).toContain('<path');

    const frame = buildBoilFrames(dirty)[0];
    const doc = parseSvg(frame);
    // Only the app's own filter exists, with the app's own seed.
    expect(doc.querySelectorAll('filter')).toHaveLength(1);
    expect(doc.querySelector('feTurbulence')!.getAttribute('seed')).toBe('3');
  });

  it('works with the sanitizer stripping model filters before boil', () => {
    const modelOutput = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><filter id="m"><feGaussianBlur stdDeviation="4"/></filter></defs><path d="M0 0 L10 10 Z" filter="url(#m)"/></svg>`;
    const safeOutput = sanitizeSvg(modelOutput);
    expect(safeOutput.toLowerCase()).not.toContain('<filter');
    expect(safeOutput.toLowerCase()).not.toContain('<defs');
    expect(safeOutput.toLowerCase()).not.toContain('fegaussianblur');

    const frames = buildBoilFrames(safeOutput);
    expect(frames).toHaveLength(3);
    const doc = parseSvg(frames[0]);
    expect(doc.querySelectorAll('filter')).toHaveLength(1);
    expect(doc.querySelector('g[filter] path')).not.toBeNull();
  });
});
