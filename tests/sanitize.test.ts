// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeElement, sanitizeSvg } from '../src/svg/sanitize';

const SVG = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${inner}</svg>`;

describe('sanitizeSvg', () => {
  it('keeps allowed shapes and presentation attributes', () => {
    const clean = sanitizeSvg(
      SVG(
        '<g id="head"><path d="M0 0 L10 10 Z" fill="#f7d9b6" stroke="#222" stroke-width="6"/><circle cx="10" cy="10" r="4" fill="red"/><rect x="1" y="2" width="3" height="4" rx="1"/></g>',
      ),
    );

    expect(clean).toContain('<svg');
    expect(clean).toContain('viewBox="0 0 512 512"');
    expect(clean).toContain('<path');
    expect(clean).toContain('<circle');
    expect(clean).toContain('<rect');
    expect(clean).toContain('id="head"');
    expect(clean).toContain('stroke-width="6"');
  });

  it('strips script elements', () => {
    const clean = sanitizeSvg(
      SVG('<script>alert("xss")</script><path d="M0 0 L5 5 Z"/>'),
    );

    expect(clean.toLowerCase()).not.toContain('<script');
    expect(clean).not.toContain('alert');
    expect(clean).toContain('<path');
  });

  it('strips foreignObject, image and use', () => {
    const clean = sanitizeSvg(
      SVG(
        '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>' +
          '<image href="https://example.com/x.png"/>' +
          '<use href="#thing"/>' +
          '<path d="M0 0 L5 5 Z"/>',
      ),
    );

    expect(clean.toLowerCase()).not.toContain('foreignobject');
    expect(clean.toLowerCase()).not.toContain('<image');
    expect(clean.toLowerCase()).not.toContain('<use');
    expect(clean).not.toContain('example.com');
    expect(clean).toContain('<path');
  });

  it('removes event handler attributes', () => {
    const clean = sanitizeSvg(
      SVG('<path d="M0 0 L5 5 Z" onload="alert(1)" onclick="alert(2)"/>'),
    );

    expect(clean.toLowerCase()).not.toContain('onload');
    expect(clean.toLowerCase()).not.toContain('onclick');
    expect(clean).toContain('<path');
  });

  it('removes href and xlink:href', () => {
    const clean = sanitizeSvg(
      SVG(
        '<path d="M0 0 L5 5 Z" href="https://example.com/a.svg" xlink:href="javascript:alert(1)"/>',
      ),
    );

    expect(clean.toLowerCase()).not.toContain('href');
    expect(clean).not.toContain('example.com');
  });

  it('removes javascript: urls', () => {
    const clean = sanitizeSvg(
      SVG('<path d="M0 0 L5 5 Z" fill="javascript:alert(1)"/>'),
    );

    expect(clean.toLowerCase()).not.toContain('javascript:');
    expect(clean).toContain('<path');
  });

  it('removes style attributes, including url()', () => {
    const clean = sanitizeSvg(
      SVG('<path d="M0 0 L5 5 Z" style="fill:url(#paint);stroke:red"/>'),
    );

    expect(clean.toLowerCase()).not.toContain('style=');
    expect(clean.toLowerCase()).not.toContain('url(');
    expect(clean).toContain('<path');
  });

  it('keeps stroke-linecap and stroke-linejoin', () => {
    const clean = sanitizeSvg(
      SVG(
        '<path d="M0 0 C4 6 8 2 12 10" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      ),
    );

    expect(clean).toContain('stroke-linecap="round"');
    expect(clean).toContain('stroke-linejoin="round"');
  });

  it('keeps opacity and thin pencil-pass stroke-width for the sketch style', () => {
    const clean = sanitizeSvg(
      SVG(
        '<path d="M0 0 C4 6 8 2 12 10" fill="none" stroke="#2b2b2b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.5"/>',
      ),
    );

    expect(clean).toContain('opacity="0.5"');
    expect(clean).toContain('stroke-width="2"');
  });

  it('returns an empty string for non-SVG input', () => {
    expect(sanitizeSvg('<div>not svg</div>')).toBe('');
  });

  it('strips model-supplied defs, filters and filter primitives', () => {
    const clean = sanitizeSvg(
      SVG(
        '<defs><filter id="model-filter"><feTurbulence type="fractalNoise" baseFrequency="0.05" seed="1"/><feDisplacementMap in="SourceGraphic" scale="20"/></filter></defs>' +
          '<path d="M0 0 L5 5 Z" filter="url(#model-filter)"/>',
      ),
    );

    expect(clean.toLowerCase()).not.toContain('<defs');
    expect(clean.toLowerCase()).not.toContain('<filter');
    expect(clean.toLowerCase()).not.toContain('feturbulence');
    expect(clean.toLowerCase()).not.toContain('fedisplacementmap');
    expect(clean.toLowerCase()).not.toContain('model-filter');
    expect(clean).toContain('<path');
  });
});

describe('sanitizeElement', () => {
  it('sanitizes a single shape', () => {
    const clean = sanitizeElement('<path d="M0 0 L5 5 Z" fill="red"/>');
    expect(clean).toContain('<path');
    expect(clean).toContain('fill="red"');
  });

  it('sanitizes an opening group token', () => {
    const clean = sanitizeElement('<g id="head">');
    expect(clean).toContain('<g');
    expect(clean).toContain('id="head"');
  });

  it('removes dangerous single elements', () => {
    expect(sanitizeElement('<script>alert(1)</script>')).toBe('');
    expect(sanitizeElement('<image href="x.png"/>')).toBe('');
  });
});
