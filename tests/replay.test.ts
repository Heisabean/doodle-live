// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as handler, REPLAY_HEADER, resetRateLimit } from '../src/server/draw';
import { SvgStreamParser } from '../src/svg/stream';
import { sanitizeSvg } from '../src/svg/sanitize';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

const originalEnv = { ...process.env };
const SHAPE_RE = /<(path|circle|ellipse|rect|polygon|polyline|line)\b/g;
const SHAPE_START_RE = /^<(path|circle|ellipse|rect|polygon|polyline|line)\b/;

function replayRequest(): Request {
  return new Request('http://localhost/api/draw', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.20',
    },
    body: JSON.stringify({ prompt: '우비 입은 심술쟁이 고양이' }),
  });
}

beforeEach(() => {
  process.env = { ...originalEnv };
  delete process.env.FIREWORKS_API_KEY;
  process.env.DRAW_REPLAY = '1';
  process.env.DRAW_REPLAY_DELAY_MS = '0';
  resetRateLimit();
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('replay stream', () => {
  it('parses and sanitizes into at least 5 shapes, head first', async () => {
    const response = await handler(replayRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.body).not.toBeNull();

    const parser = new SvgStreamParser();
    const decoder = new TextDecoder();
    const reader = response.body!.getReader();
    const emitted: string[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const element of parser.push(decoder.decode(value, { stream: true }))) {
        emitted.push(element.markup);
      }
    }

    // The very first completed element is the head group, and the first shape
    // lands inside it before the body group opens.
    expect(emitted[0]).toMatch(/^<g\b/);
    expect(emitted[0]).toContain('id="head"');

    const headIndex = emitted.findIndex((markup) => /id="head"/.test(markup));
    const bodyIndex = emitted.findIndex((markup) => /id="body"/.test(markup));
    const firstShapeIndex = emitted.findIndex((markup) =>
      SHAPE_START_RE.test(markup),
    );
    expect(headIndex).toBe(0);
    expect(firstShapeIndex).toBeGreaterThan(headIndex);
    expect(firstShapeIndex).toBeLessThan(bodyIndex);

    const clean = sanitizeSvg(parser.markup());
    expect(clean).toContain('<svg');
    expect(clean).toContain('viewBox="0 0 512 512"');
    for (const id of ['head', 'body', 'eyes', 'mouth', 'limbs']) {
      expect(clean).toContain(`id="${id}"`);
    }

    const shapeCount = (clean.match(SHAPE_RE) ?? []).length;
    expect(shapeCount).toBeGreaterThanOrEqual(5);
  });

  it('streams the canonical hero cat exactly', async () => {
    const response = await handler(replayRequest());

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
  });

  it('shows the hero cat features (rabbit-like pink ears, smirk, buttons)', async () => {
    const response = await handler(replayRequest());
    const text = await response.text();

    // Pink ear insides out of the yellow hood.
    expect(text).toContain('fill="#e58a8a"');
    expect(text).toContain('fill="#f2c14e"');
    // Gray round face.
    expect(text).toContain('fill="#9aa0aa"');
    // Two round buttons on the raincoat.
    expect((text.match(/<circle cx="256" cy="(356|398)" r="7"/g) ?? []).length).toBe(2);
  });
});
