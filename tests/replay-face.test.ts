// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  REPLAY_FACE_HEADER,
  buildReplayDrawing,
} from '../src/server/replayDrawing';
import { applyExpression, findFace } from '../src/server/rig';
import {
  REPLAY_HEADER,
  REPLAY_REASON_HEADER,
  openDrawStream,
  replayFollowUpSentence,
} from '../src/drawStream';
import { readDrawMeta } from '../src/progress';
import { sanitizeSvg } from '../src/svg/sanitize';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

const NO_FACE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n<g id="head">\n<path d="M10 10 L20 20 Z" fill="#f2c14e"/>\n</g>\n</svg>';

describe('replayDrawing', () => {
  it('shows the recorded example for a fresh request', () => {
    const drawing = buildReplayDrawing({ input: '우비 입은 심술쟁이 고양이' });
    expect(drawing.svg).toBe(HERO_CAT_SVG);
    expect(drawing.face).toBeNull();

    const followUpWithoutExpression = buildReplayDrawing({
      input: 'same character, waving',
      previousSvg: HERO_CAT_SVG,
    });
    expect(followUpWithoutExpression.svg).toBe(HERO_CAT_SVG);
    expect(followUpWithoutExpression.face).toBeNull();
  });

  it('puts the stored face on the previous drawing for an expression follow-up', () => {
    const smirking = buildReplayDrawing({
      input: 'same character, now smirking',
      previousSvg: HERO_CAT_SVG,
    });
    expect(smirking.face).toBe('smirk');
    expect(smirking.svg).toBe(applyExpression(HERO_CAT_SVG, 'smirk'));
    expect(smirking.svg).not.toBe(HERO_CAT_SVG);

    const grumpy = buildReplayDrawing({
      input: 'same character, now grumpy',
      previousSvg: HERO_CAT_SVG,
    });
    expect(grumpy.face).toBe('grumpy');
    expect(grumpy.svg).toBe(applyExpression(HERO_CAT_SVG, 'grumpy'));
    expect(grumpy.svg).not.toBe(smirking.svg);
  });

  it('accepts the drawing the way a browser serializes it', () => {
    const serialized = sanitizeSvg(HERO_CAT_SVG);
    expect(serialized).not.toBe('');
    expect(findFace(serialized)).not.toBeNull();

    const drawing = buildReplayDrawing({
      input: 'same character, now grumpy',
      previousSvg: serialized,
    });
    expect(drawing.face).toBe('grumpy');
    expect(drawing.svg).toBe(applyExpression(serialized, 'grumpy'));
  });

  it('gives the recorded example and no face when it cannot place one', () => {
    for (const body of [
      { input: 'same character, now smirking', previousSvg: NO_FACE_SVG },
      { input: 'same character, now smirking', previousSvg: 42 },
      { input: 'same character, now smirking' },
      null,
    ]) {
      const drawing = buildReplayDrawing(body);
      expect(drawing.svg).toBe(HERO_CAT_SVG);
      expect(drawing.face).toBeNull();
    }
  });
});

describe('replay messages', () => {
  it('says what is shown instead of a live edit', () => {
    const withFace = replayFollowUpSentence('smirk');
    expect(withFace).toContain('live edit could not be made');
    expect(withFace).toContain('stored smirk face');
    expect(withFace).toContain('drawing');

    const kept = replayFollowUpSentence(null);
    expect(kept).toContain('live edit could not be made');
    expect(kept).toContain('kept');
    expect(kept).not.toContain('recorded example');
    expect(replayFollowUpSentence(undefined)).toBe(kept);
  });

  it('reads the stored face from the response headers only for a replay', () => {
    const withReplay = new Headers({
      [REPLAY_HEADER]: '1',
      [REPLAY_REASON_HEADER]: 'no-key',
      [REPLAY_FACE_HEADER]: 'grumpy',
    });
    expect(readDrawMeta(withReplay).replayFace).toBe('grumpy');

    const live = new Headers({ [REPLAY_FACE_HEADER]: 'grumpy' });
    expect(readDrawMeta(live).replay).toBe(false);
    expect(readDrawMeta(live).replayFace).toBeNull();
  });
});

describe('page-side replay of a follow-up', () => {
  async function openWith(
    body: Record<string, unknown>,
    fetchImpl: typeof fetch,
  ) {
    return openDrawStream(body, { fetchImpl, replayDelayMs: 0 });
  }

  it('puts the stored face on the drawing when the function cannot be reached', async () => {
    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const opened = await openWith(
      { input: 'same character, now smirking', previousSvg: HERO_CAT_SVG },
      failing,
    );

    expect(opened.replay).toBe(true);
    expect(opened.replayReason).toBe('network');
    expect(opened.replayFace).toBe('smirk');
    expect(opened.response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(opened.response.headers.get(REPLAY_FACE_HEADER)).toBe('smirk');
    await expect(opened.response.text()).resolves.toBe(
      applyExpression(HERO_CAT_SVG, 'smirk'),
    );
  });

  it('does the same when the firewall answers 429', async () => {
    const limited = vi.fn(
      async () => new Response('rate limited', { status: 429 }),
    ) as unknown as typeof fetch;

    const opened = await openWith(
      { input: 'same character, now grumpy', previousSvg: HERO_CAT_SVG },
      limited,
    );

    expect(opened.replay).toBe(true);
    expect(opened.replayReason).toBe('http-429');
    expect(opened.replayFace).toBe('grumpy');
    expect(opened.response.headers.get(REPLAY_FACE_HEADER)).toBe('grumpy');
    await expect(opened.response.text()).resolves.toBe(
      applyExpression(HERO_CAT_SVG, 'grumpy'),
    );
  });

  it('still plays the recorded example for a fresh request', async () => {
    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;

    const opened = await openWith({ input: 'a grumpy cat' }, failing);

    expect(opened.replay).toBe(true);
    expect(opened.replayFace).toBeNull();
    expect(opened.response.headers.get(REPLAY_FACE_HEADER)).toBeNull();
    await expect(opened.response.text()).resolves.toBe(HERO_CAT_SVG);
  });
});
