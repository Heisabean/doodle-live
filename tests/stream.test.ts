import { describe, expect, it } from 'vitest';
import { assembleSvg, SvgStreamParser } from '../src/svg/stream';

const SAMPLE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<g id="head">
<path d="M256 96 C190 96 150 150 150 220 Z" fill="#f7d9b6" stroke="#222" stroke-width="6"/>
<circle cx="220" cy="210" r="10" fill="#222"/>
</g>
<g id="body">
<rect x="200" y="300" width="112" height="120" rx="24" fill="#ffd400"/>
</g>
</svg>`;

function parseChunks(chunks: string[]) {
  const parser = new SvgStreamParser();
  const all = [];
  for (const chunk of chunks) {
    all.push(...parser.push(chunk));
  }
  return { parser, all };
}

describe('SvgStreamParser', () => {
  it('emits identical complete elements when split at every character boundary', () => {
    const whole = parseChunks([SAMPLE]);
    const charByChar = parseChunks(SAMPLE.split(''));

    expect(charByChar.all).toEqual(whole.all);
    expect(whole.all.map((element) => element.tag)).toEqual([
      'g',
      'path',
      'circle',
      'g',
      'g',
      'rect',
      'g',
    ]);
    expect(whole.parser.markup()).toContain('viewBox="0 0 512 512"');
  });

  it('never emits a partial path', () => {
    const parser = new SvgStreamParser();

    expect(parser.push('<svg viewBox="0 0 512 512"><path d="M0 0 L10')).toEqual([]);
    expect(parser.count).toBe(0);

    const emitted = parser.push(' 20 20 Z" fill="red"/></svg>');
    expect(emitted).toHaveLength(1);
    expect(emitted[0].tag).toBe('path');
    expect(emitted[0].markup).toContain('20 20 Z"');
  });

  it('ignores leading prose and Markdown code fences', () => {
    const stream = `Sure! Here is your character:\n\`\`\`svg\n${SAMPLE}\n\`\`\`\nHope you like it.`;
    const parsed = parseChunks([stream]);
    const plain = parseChunks([SAMPLE]);

    expect(parsed.all).toEqual(plain.all);
  });

  it('keeps completed elements when the stream is truncated', () => {
    const truncated = `<svg viewBox="0 0 512 512">
<g id="head">
<path d="M0 0 L10 10 Z" fill="red"/>
<circle cx="4" cy="4" r="2"/>
</g>
<g id="body">
<rect x="0" y="0" width="100"`;

    const parsed = parseChunks([truncated]);
    // head open, path, circle, head close, body open — the partial rect and the
    // missing body close never make it through.
    expect(parsed.all.map((element) => element.tag)).toEqual([
      'g',
      'path',
      'circle',
      'g',
      'g',
    ]);

    const markup = parsed.parser.markup();
    expect(markup).toContain('<path');
    expect(markup).not.toContain('<rect');
    // The open body group is auto-closed so the markup stays valid.
    expect(markup.endsWith('</svg>')).toBe(true);
  });

  it('emits only when an opening tag is fully received', () => {
    const parser = new SvgStreamParser();
    expect(parser.push('<svg><g id="he')).toEqual([]);
    const emitted = parser.push('ad">');
    expect(emitted).toEqual([{ tag: 'g', markup: '<g id="head">' }]);
  });

  it('assembles a valid document with auto-closed groups', () => {
    const markup = assembleSvg(['<g id="head">', '<path d="M0 0"/>']);
    expect(markup).toContain('<svg');
    expect(markup).toContain('viewBox="0 0 512 512"');
    expect(markup.endsWith('</g></svg>')).toBe(true);
  });
});
