import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTEMPTS_HEADER,
  CAT_FRESH_INSTRUCTION,
  CAT_STYLE_SHEET_INSTRUCTION,
  CONTINUATION_INSTRUCTION,
  DEFAULT_GLOBAL_RATE_LIMIT_MAX,
  DEFAULT_MAX_TOKENS,
  DEFAULT_MODEL,
  GET,
  HARD_MAX_TOKENS,
  MAX_INPUT_CHARS,
  MAX_PREVIOUS_SVG_CHARS,
  POSES,
  POSE_HEADER,
  POSE_SKETCH_INSTRUCTION,
  POST,
  RATE_LIMIT_MAX,
  REPLAY_HEADER,
  REPLAY_REASON_HEADER,
  buildFollowUpInstruction,
  buildFreshMessages,
  choosePose,
  clientIp,
  mentionsCat,
  poseSketchEnabled,
  resetRateLimit,
  resolvePose,
} from '../src/server/draw';
import {
  EXPRESSIONS,
  applyExpression,
  buildPoseSketch,
  expressionElements,
  findFace,
  readExpression,
  recipeFor,
} from '../src/server/rig';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';
import { canonicalizeDrawing } from '../src/server/previous';

const handler = POST;

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function sseResponse(
  chunks: string[] = ['<path d="M0 0 L10 10 Z"/>'],
  model?: string,
) {
  const body =
    chunks
      .map((content) =>
        `data: ${JSON.stringify({
          ...(model ? { model } : {}),
          choices: [{ delta: { content } }],
        })}\n\n`,
      )
      .join('') + 'data: [DONE]\n\n';

  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

function makeRequest(
  input: unknown,
  ip = '203.0.113.1',
  extraBody: Record<string, unknown> = {},
) {
  return new Request('http://localhost/api/draw', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ input, ...extraBody }),
  });
}

function mockFetch(chunks?: string[], model?: string) {
  const fetchMock = vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      sseResponse(chunks, model),
  );
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function sseEvent(content: string, model?: string): string {
  return `data: ${JSON.stringify({
    ...(model ? { model } : {}),
    choices: [{ delta: { content } }],
  })}\n\n`;
}

/** An SSE response that emits `initial` (if any) and then never closes. */
function hangingStreamResponse(initial?: string): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (initial !== undefined) controller.enqueue(encoder.encode(initial));
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

function upstreamBody(fetchMock: ReturnType<typeof mockFetch>): {
  max_tokens: number;
  stream: boolean;
  model: string;
  reasoning_effort?: string;
  messages: Array<{ role: string; content: string }>;
} {
  const init = fetchMock.mock.calls[0]?.[1];
  if (!init || typeof init.body !== 'string') {
    throw new Error('fetch was not called with a JSON body');
  }
  return JSON.parse(init.body);
}

beforeEach(() => {
  resetRateLimit();
  process.env = { ...originalEnv };
  delete process.env.FIREWORKS_API_KEY;
  delete process.env.FIREWORKS_MODEL;
  delete process.env.DRAW_MAX_TOKENS;
  delete process.env.DRAW_REPLAY;
  delete process.env.DRAW_REPLAY_DELAY_MS;
  delete process.env.DRAW_REASONING_EFFORT;
  delete process.env.DRAW_SLOW_MODELS;
  delete process.env.DRAW_FIRST_BYTE_TIMEOUT_MS;
  delete process.env.DRAW_STALL_MS;
  delete process.env.DRAW_MAX_TOTAL_MS;
  delete process.env.DRAW_GLOBAL_MAX_PER_MIN;
  delete process.env.DRAW_POSE_SKETCH;
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

describe('POST /api/draw', () => {
  it('continuation rules limit the edit to eyes and mouth', () => {
    expect(CONTINUATION_INSTRUCTION).toContain('id="eyes"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="mouth"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="body"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="limbs"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="head"');
    expect(CONTINUATION_INSTRUCTION.toLowerCase()).toContain('identical');
    // The recipe for the pressed expression is added per request.
    const instruction = buildFollowUpInstruction(
      'same cat, now smirking',
      HERO_CAT_SVG,
    );
    expect(instruction).toContain(CONTINUATION_INSTRUCTION);
    expect(instruction.toLowerCase()).toContain('smirk');
    expect(instruction.toLowerCase()).toContain('half-lidded');
  });

  it('spells out the requested expression and places it on the previous face', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('same cat, now grumpy', '203.0.113.91', {
        previousSvg: HERO_CAT_SVG,
      }),
    );
    await response.text();

    const instruction = upstreamBody(fetchMock).messages[2]?.content ?? '';
    const face = findFace(HERO_CAT_SVG);
    expect(face).not.toBeNull();
    const expected = expressionElements('grumpy', face!.transform);
    for (const element of [...expected.eyes, ...expected.mouth]) {
      expect(instruction).toContain(element);
    }
    // The recipe is placed on the previous face, not left in canonical coords.
    expect(instruction).not.toContain(recipeFor('grumpy').eyes[0]!);
    // Only the requested expression's recipe is sent.
    for (const other of EXPRESSIONS.filter((key) => key !== 'grumpy')) {
      for (const element of [
        ...recipeFor(other).eyes,
        ...recipeFor(other).mouth,
      ]) {
        expect(instruction).not.toContain(element);
      }
    }
    expect(instruction).not.toContain(recipeFor('smirk').mouth[0]!);
    expect(instruction.toLowerCase()).not.toContain('half-lidded');

    // On a pose sketch, the recipe follows that sketch's own face frame.
    const sketchWithFace = applyExpression(
      buildPoseSketch('leaning', 'grumpy', () => 0.5),
      'smirk',
    )!;
    const sketchInstruction = buildFollowUpInstruction(
      'same cat, now smirking',
      sketchWithFace,
    );
    const sketchFace = findFace(sketchWithFace)!;
    const placed = expressionElements('smirk', sketchFace.transform);
    for (const element of [...placed.eyes, ...placed.mouth]) {
      expect(sketchInstruction).toContain(element);
    }
  });

  it('model-check uses the same follow-up instruction instead of a copy', () => {
    const source = readFileSync(
      new URL('../scripts/model-check.mjs', import.meta.url),
      'utf8',
    );
    expect(source).toContain('buildFollowUpInstruction');
    expect(source).toContain('src/server/draw.ts');
    expect(source).not.toContain('const CONTINUATION_INSTRUCTION');
    expect(source).not.toContain('For a smirk: one asymmetric mouth curve');
  });

  it('draws the default grumpy face unless the request names another expression', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a cat in a raincoat', '203.0.113.92', { pose: 'sitting' }),
    );
    await response.text();
    const user = upstreamBody(fetchMock).messages[1]?.content ?? '';
    const grumpySketch = buildPoseSketch('sitting', 'grumpy', () => 0.5);
    expect(user).toContain(grumpySketch);
    const face = findFace(grumpySketch)!;
    for (const element of expressionElements('grumpy', face.transform).mouth) {
      expect(user).toContain(element);
    }
    expect(readExpression('a cat in a raincoat')).toBeNull();

    resetRateLimit();
    const happyFetch = mockFetch();
    const happy = await handler(
      makeRequest('a happy cat in a raincoat', '203.0.113.93', {
        pose: 'sitting',
      }),
    );
    await happy.text();
    const happyUser = upstreamBody(happyFetch).messages[1]?.content ?? '';
    const happySketch = buildPoseSketch('sitting', 'happy', () => 0.5);
    expect(happyUser).toContain(happySketch);
    expect(happyUser).not.toContain(grumpySketch);
    randomSpy.mockRestore();
  });

  it('jitters the pose sketch per draw, repeatably for one random source', () => {
    const seeded = (seed: number) => {
      let state = seed >>> 0;
      return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const first = buildPoseSketch('walking', 'grumpy', seeded(42));
    const second = buildPoseSketch('walking', 'grumpy', seeded(42));
    const other = buildPoseSketch('walking', 'grumpy', seeded(43));
    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).not.toBe(buildPoseSketch('walking', 'grumpy', () => 0.5));

    const messagesA = buildFreshMessages('a grumpy cat', POSES[2], 'grumpy', seeded(7));
    const messagesB = buildFreshMessages('a grumpy cat', POSES[2], 'grumpy', seeded(7));
    const messagesC = buildFreshMessages('a grumpy cat', POSES[2], 'grumpy', seeded(8));
    expect(messagesA[1]?.content).toBe(messagesB[1]?.content);
    expect(messagesA[1]?.content).not.toBe(messagesC[1]?.content);
  });

  it('switches back to the hero style sheet with DRAW_POSE_SKETCH=0', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_POSE_SKETCH = '0';
    expect(poseSketchEnabled()).toBe(false);
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a grumpy cat in a raincoat', '203.0.113.94', { pose: 2 }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    const user = body.messages[1]?.content ?? '';
    expect(user).toContain(CAT_STYLE_SHEET_INSTRUCTION);
    expect(user).toContain(HERO_CAT_SVG);
    expect(user).not.toContain(POSE_SKETCH_INSTRUCTION);
    expect(user).toContain(CAT_FRESH_INSTRUCTION);
    expect(response.headers.get(POSE_HEADER)).toBe(POSES[2]!.key);
  });

  it('leads a fresh cat prompt with a pose sketch for the chosen pose', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    expect(poseSketchEnabled()).toBe(true);
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a grumpy cat in a raincoat', '203.0.113.95', {
        pose: 'sitting',
      }),
    );
    await response.text();

    const user = upstreamBody(fetchMock).messages[1]?.content ?? '';
    const expectedSketch = buildPoseSketch('sitting', 'grumpy', () => 0.5);
    expect(user.startsWith(POSE_SKETCH_INSTRUCTION)).toBe(true);
    expect(user.indexOf(expectedSketch)).toBeGreaterThan(
      POSE_SKETCH_INSTRUCTION.length,
    );
    expect(user.indexOf(expectedSketch)).toBeLessThan(
      user.indexOf('a grumpy cat in a raincoat'),
    );
    expect(user).toContain('Pose and composition: sitting on the ground');
    expect(user).toContain(CAT_FRESH_INSTRUCTION);
    expect(user).not.toContain(CAT_STYLE_SHEET_INSTRUCTION);
    expect(user).not.toContain(HERO_CAT_SVG);
    expect(response.headers.get(POSE_HEADER)).toBe('sitting');
    randomSpy.mockRestore();
  });

  it('falls back to the labelled replay when the API key is missing', async () => {
    const fetchMock = mockFetch();
    process.env.DRAW_REPLAY_DELAY_MS = '0';

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('no-key');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('streams text deltas from the upstream SSE response', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch(['<path ', 'd="M0 0 L10 10 Z"/>']);

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('1');
    await expect(response.text()).resolves.toBe('<path d="M0 0 L10 10 Z"/>');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    const headers = init?.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer test-key');
    // The key must never leak into the client-facing response.
    expect(response.headers.get('authorization')).toBeNull();
  });

  it('caps max_tokens at the hard maximum', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_MAX_TOKENS = '99999';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.max_tokens).toBe(HARD_MAX_TOKENS);
    expect(body.stream).toBe(true);
    expect(body.model).toBe(DEFAULT_MODEL);
  });

  it('uses the default max_tokens when the env value is invalid', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_MAX_TOKENS = 'not-a-number';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(upstreamBody(fetchMock).max_tokens).toBe(DEFAULT_MAX_TOKENS);
  });

  it('uses FIREWORKS_MODEL from the environment', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.FIREWORKS_MODEL = 'accounts/fireworks/models/custom';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(upstreamBody(fetchMock).model).toBe(
      'accounts/fireworks/models/custom',
    );
  });

  it('defaults to the auto router model', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(DEFAULT_MODEL).toBe('auto');
    expect(upstreamBody(fetchMock).model).toBe('auto');
  });

  it('sends reasoning_effort "none" by default', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(upstreamBody(fetchMock).reasoning_effort).toBe('none');
  });

  it('omits reasoning_effort when DRAW_REASONING_EFFORT=default', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REASONING_EFFORT = 'default';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(upstreamBody(fetchMock).reasoning_effort).toBeUndefined();
    expect('reasoning_effort' in upstreamBody(fetchMock)).toBe(false);
  });

  it('sends DRAW_REASONING_EFFORT as the reasoning_effort level', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REASONING_EFFORT = 'low';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));
    await response.text();

    expect(upstreamBody(fetchMock).reasoning_effort).toBe('low');
  });

  it('forwards previousSvg as a prior assistant message', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();
    const previousSvg = '<svg viewBox="0 0 512 512"><circle r="4"/></svg>';

    const response = await handler(
      makeRequest('same cat, now smirking', '203.0.113.21', { previousSvg }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'assistant',
      'user',
    ]);
    expect(body.messages[1]?.content).toBe(canonicalizeDrawing(previousSvg));
    expect(body.messages[1]?.content).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n<circle r="4"/>\n</svg>',
    );
    expect(body.messages[2]?.content).toContain('same cat, now smirking');
    expect(body.messages[2]?.content).toContain(CONTINUATION_INSTRUCTION);
  });

  it('sends a fresh cat prompt with the reference only as a labelled style sheet', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_POSE_SKETCH = '0';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a grumpy cat in a raincoat', '203.0.113.30', {
        pose: 2,
      }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
    ]);
    // No assistant turn continues the reference SVG.
    expect(body.messages.some((message) => message.role === 'assistant')).toBe(
      false,
    );
    const user = body.messages[1]?.content ?? '';
    expect(user).toContain(CAT_STYLE_SHEET_INSTRUCTION);
    expect(user.toLowerCase()).toContain('do not copy its pose');
    expect(user).toContain(HERO_CAT_SVG);
    expect(user).toContain('a grumpy cat in a raincoat');
    expect(user).toContain(POSES[2]!.directive);
    expect(user).toContain(CAT_FRESH_INSTRUCTION);
    expect(CAT_FRESH_INSTRUCTION.toLowerCase()).toContain('head tilt');
    expect(CAT_FRESH_INSTRUCTION.toLowerCase()).toContain(
      'body proportions',
    );
    expect(response.headers.get(POSE_HEADER)).toBe(POSES[2]!.key);
  });

  it('sends Korean 고양이 prompts through the pose director too', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('우비 입은 심술쟁이 고양이', '203.0.113.31', {
        pose: 'umbrella',
      }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
    ]);
    const user = body.messages[1]?.content ?? '';
    expect(user).toContain(POSE_SKETCH_INSTRUCTION);
    expect(user).toContain(buildPoseSketch('umbrella', 'grumpy', () => 0.5));
    expect(user).not.toContain(HERO_CAT_SVG);
    expect(user).toContain('holding a small umbrella over the head');
    expect(response.headers.get(POSE_HEADER)).toBe('umbrella');
    expect(mentionsCat('CAT')).toBe(true);
    expect(mentionsCat('a dog')).toBe(false);
    randomSpy.mockRestore();
  });

  it('picks a pose at random when the request does not override it', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.99);

    const response = await handler(
      makeRequest('a grumpy cat in a raincoat', '203.0.113.34'),
    );
    await response.text();

    const expected = POSES[POSES.length - 1]!;
    expect(response.headers.get(POSE_HEADER)).toBe(expected.key);
    expect(upstreamBody(fetchMock).messages[1]?.content).toContain(
      expected.directive,
    );
    randomSpy.mockRestore();
  });

  it('pose chooser is deterministic with a seed', () => {
    const seeded = (seed: number) => {
      let state = seed >>> 0;
      return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const first = [1, 2, 3, 4, 5].map(() => choosePose(seeded(42)).key);
    const second = [1, 2, 3, 4, 5].map(() => choosePose(seeded(42)).key);
    expect(first).toEqual(second);

    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed += 1) {
      seen.add(choosePose(seeded(seed)).key);
    }
    expect(seen.size).toBe(POSES.length);
    for (const pose of POSES) {
      expect(pose.key).toMatch(/^[a-z0-9-]+$/);
      expect(pose.directive.length).toBeGreaterThan(10);
    }
    expect(resolvePose(0).ok).toBe(true);
    expect(resolvePose(POSES[1]!.key).ok).toBe(true);
  });

  it('rejects an invalid pose override without calling upstream', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    for (const pose of [POSES.length, -1, 1.5, 'nope', { key: 'x' }]) {
      const response = await handler(
        makeRequest('a grumpy cat in a raincoat', '203.0.113.35', { pose }),
      );
      expect(response.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves non-cat fresh prompts unchanged (no style sheet, no pose)', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a friendly dinosaur', '203.0.113.32', { pose: 999 }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
    ]);
    expect(body.messages[1]?.content).toBe('a friendly dinosaur');
    expect(JSON.stringify(body.messages)).not.toContain(HERO_CAT_SVG);
    expect(JSON.stringify(body.messages)).not.toContain(
      CAT_STYLE_SHEET_INSTRUCTION,
    );
    expect(JSON.stringify(body.messages)).not.toContain(
      CAT_FRESH_INSTRUCTION,
    );
    for (const pose of POSES) {
      expect(JSON.stringify(body.messages)).not.toContain(pose.directive);
    }
    expect(response.headers.get(POSE_HEADER)).toBeNull();
  });

  it('does not anchor cat follow-ups; continuation keeps the face rules', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();
    const previousSvg = '<svg viewBox="0 0 512 512"><circle r="4"/></svg>';

    const response = await handler(
      makeRequest('same cat, now a grumpy frown', '203.0.113.33', {
        previousSvg,
      }),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'assistant',
      'user',
    ]);
    expect(body.messages[1]?.content).toBe(canonicalizeDrawing(previousSvg));
    expect(body.messages[2]?.content).toContain(CONTINUATION_INSTRUCTION);
    expect(CONTINUATION_INSTRUCTION).toContain('id="body"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="limbs"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="head"');
    expect(CONTINUATION_INSTRUCTION.toLowerCase()).toContain('identical');
    expect(JSON.stringify(body.messages)).not.toContain(HERO_CAT_SVG);
    expect(JSON.stringify(body.messages)).not.toContain(
      CAT_STYLE_SHEET_INSTRUCTION,
    );
    expect(response.headers.get(POSE_HEADER)).toBeNull();
  });

  it('rejects previousSvg longer than the cap without calling upstream', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('same cat, now smirking', '203.0.113.22', {
        previousSvg: 'x'.repeat(MAX_PREVIOUS_SVG_CHARS + 1),
      }),
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sets x-doodle-model from the stream model field', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    mockFetch(
      ['<path ', 'd="M0 0 L10 10 Z"/>'],
      'accounts/fireworks/models/served-model-1',
    );

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-doodle-model')).toBe(
      'accounts/fireworks/models/served-model-1',
    );
    await expect(response.text()).resolves.toBe('<path d="M0 0 L10 10 Z"/>');
  });

  it('omits x-doodle-model when no model is exposed', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.headers.get('x-doodle-model')).toBeNull();
    await response.text();
  });

  it('rejects input longer than the cap without calling upstream', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('x'.repeat(MAX_INPUT_CHARS + 1)),
    );

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an empty input', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('   '));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rate limits after the per-minute allowance and replays instead', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = mockFetch();

    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      const response = await handler(
        makeRequest('a grumpy cat', '198.51.100.7'),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get(REPLAY_HEADER)).toBeNull();
      await response.text();
    }

    const blocked = await handler(makeRequest('a grumpy cat', '198.51.100.7'));

    expect(blocked.status).toBe(200);
    expect(blocked.headers.get(REPLAY_HEADER)).toBe('1');
    expect(blocked.headers.get(REPLAY_REASON_HEADER)).toBe('rate-limit');
    await expect(blocked.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_MAX);
  });

  it('tracks rate limits per IP address', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      await (
        await handler(makeRequest('a grumpy cat', '198.51.100.1'))
      ).text();
    }

    const otherIp = await handler(makeRequest('a grumpy cat', '198.51.100.2'));
    expect(otherIp.status).toBe(200);
    await otherIp.text();
    expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_MAX + 1);
  });

  it('does not replay when a key is present and DRAW_REPLAY is unset', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.9'));

    expect(response.headers.get('x-doodle-replay')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await response.text();
  });

  it('replays without a key when the caller sends x-doodle-replay: 1', async () => {
    const fetchMock = mockFetch();
    process.env.DRAW_REPLAY_DELAY_MS = '0';

    const request = new Request('http://localhost/api/draw', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-doodle-replay': '1',
        'x-forwarded-for': '203.0.113.10',
      },
      body: JSON.stringify({ input: 'a grumpy cat' }),
    });
    const response = await handler(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('x-doodle-replay')).toBe('1');
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(response.text()).resolves.toContain('id="head"');
  });

  it('rerolls once when the first SSE event reports a slow model', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        hangingStreamResponse(sseEvent('<path ', 'glm-5p3')),
      )
      .mockResolvedValueOnce(
        sseResponse(
          ['<path ', 'd="M0 0 L10 10 Z"/>'],
          'deepseek-v4p1-flash-1017-ultrafast',
        ),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.40'));

    expect(response.status).toBe(200);
    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('2');
    expect(response.headers.get('x-doodle-model')).toBe(
      'deepseek-v4p1-flash-1017-ultrafast',
    );
    await expect(response.text()).resolves.toBe('<path d="M0 0 L10 10 Z"/>');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The retry sends the same body; the slow request was aborted.
    expect(fetchMock.mock.calls[1]?.[1]?.body).toBe(
      fetchMock.mock.calls[0]?.[1]?.body,
    );
    const firstSignal = fetchMock.mock.calls[0]?.[1]?.signal as
      | AbortSignal
      | undefined;
    expect(firstSignal?.aborted).toBe(true);
  });

  it('accepts the second attempt even when it is slow too', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        hangingStreamResponse(sseEvent('<path ', 'glm-5p3')),
      )
      .mockResolvedValueOnce(sseResponse(['<path '], 'glm-5p3'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.42'));

    expect(response.status).toBe(200);
    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('2');
    expect(response.headers.get('x-doodle-model')).toBe('glm-5p3');
    await expect(response.text()).resolves.toBe('<path ');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('DRAW_SLOW_MODELS overrides the slow-model substring list', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_SLOW_MODELS = 'slowco';
    const fetchMock = mockFetch(['ok'], 'glm-5p3');

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.43'));

    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('1');
    await expect(response.text()).resolves.toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries once when no first SSE event arrives in time', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_FIRST_BYTE_TIMEOUT_MS = '25';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(hangingStreamResponse())
      .mockResolvedValueOnce(sseResponse(['<path '], 'deepseek-x'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.44'));

    expect(response.status).toBe(200);
    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('2');
    await expect(response.text()).resolves.toBe('<path ');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the labelled replay when both attempts time out before the first event', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_FIRST_BYTE_TIMEOUT_MS = '15';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(async () => hangingStreamResponse());
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.45'));

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('first-byte-timeout');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries once on an upstream 429/5xx before the first byte', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    for (const status of [429, 503]) {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('upstream down', { status }))
        .mockResolvedValueOnce(sseResponse(['ok'], 'deepseek-x'));
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const response = await handler(
        makeRequest('a grumpy cat', `203.0.113.${status === 429 ? 46 : 47}`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get(ATTEMPTS_HEADER)).toBe('2');
      await expect(response.text()).resolves.toBe('ok');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it('ends the stream cleanly when upstream stalls after starting', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_STALL_MS = '25';
    const fetchMock = vi.fn(async () =>
      hangingStreamResponse(sseEvent('<path ')),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.48'));

    expect(response.status).toBe(200);
    expect(response.headers.get(ATTEMPTS_HEADER)).toBe('1');
    await expect(response.text()).resolves.toBe('<path ');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('charges the rate limit once per click even when retried', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = vi.fn();
    fetchMock.mockResolvedValueOnce(
      hangingStreamResponse(sseEvent('<path ', 'glm-5p3')),
    );
    fetchMock.mockImplementation(async () => sseResponse(['ok'], 'deepseek-x'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const ip = '198.51.100.55';

    const first = await handler(makeRequest('a grumpy cat', ip));
    expect(first.status).toBe(200);
    expect(first.headers.get(ATTEMPTS_HEADER)).toBe('2');
    await first.text();

    for (let i = 0; i < RATE_LIMIT_MAX - 1; i += 1) {
      const response = await handler(makeRequest('a grumpy cat', ip));
      expect(response.status).toBe(200);
      await response.text();
    }

    const blocked = await handler(makeRequest('a grumpy cat', ip));
    expect(blocked.status).toBe(200);
    expect(blocked.headers.get(REPLAY_HEADER)).toBe('1');
    expect(blocked.headers.get(REPLAY_REASON_HEADER)).toBe('rate-limit');
    // 10 accepted clicks, one of which made an extra retry request.
    expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_MAX + 1);
  });

  it('rejects non-POST requests', async () => {
    const response = await handler(
      new Request('http://localhost/api/draw', { method: 'GET' }),
    );
    expect(response.status).toBe(405);

    const getResponse = await GET();
    expect(getResponse.status).toBe(405);
  });

  it('falls back to the labelled replay when upstream keeps answering 429', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(
      async () => new Response('slow down', { status: 429 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.60'));

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('upstream-429');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the labelled replay when upstream keeps answering 5xx', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(
      async () => new Response('broken', { status: 503 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.61'));

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('upstream-5xx');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to the labelled replay without a retry when the key is rejected', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    for (const status of [401, 402, 403]) {
      resetRateLimit();
      const fetchMock = vi.fn(
        async () => new Response('no', { status }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const response = await handler(
        makeRequest('a grumpy cat', `203.0.113.${70 + status}`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get(REPLAY_HEADER)).toBe('1');
      expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('key-rejected');
      await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('falls back to the labelled replay when the upstream request fails to connect', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.80'));

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('connect-failed');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('logs only the reason and status of a fallback, never the key', async () => {
    process.env.FIREWORKS_API_KEY = 'super-secret-test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(
      async () => new Response('down', { status: 502 }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const response = await handler(makeRequest('a grumpy cat', '203.0.113.81'));
    await response.text();

    const messages = [
      ...warn.mock.calls,
      ...log.mock.calls,
      ...error.mock.calls,
    ]
      .flat()
      .map(String);
    expect(messages.length).toBeGreaterThan(0);
    const joined = messages.join('\n');
    expect(joined).toContain('upstream-5xx');
    expect(joined).toContain('502');
    expect(joined).not.toContain('super-secret-test-key');
  });

  it('forces the replay when the caller sends x-doodle-replay: 1, even with a key', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = mockFetch();

    const request = new Request('http://localhost/api/draw', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-doodle-replay': '1',
        'x-forwarded-for': '203.0.113.82',
      },
      body: JSON.stringify({ input: 'a grumpy cat' }),
    });
    const response = await handler(request);

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('forced');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('still answers 400 for bad input instead of masking it with a replay', async () => {
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = mockFetch();

    for (const body of ['{not json', JSON.stringify({ input: '' })]) {
      const response = await handler(
        new Request('http://localhost/api/draw', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
        }),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get(REPLAY_HEADER)).toBeNull();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('caps live calls per instance and replays beyond the cap', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_GLOBAL_MAX_PER_MIN = '2';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = mockFetch();
    expect(DEFAULT_GLOBAL_RATE_LIMIT_MAX).toBe(30);

    for (let i = 0; i < 2; i += 1) {
      const response = await handler(
        makeRequest('a grumpy cat', `198.51.100.${100 + i}`),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get(REPLAY_HEADER)).toBeNull();
      await response.text();
    }

    const blocked = await handler(makeRequest('a grumpy cat', '198.51.100.200'));
    expect(blocked.status).toBe(200);
    expect(blocked.headers.get(REPLAY_HEADER)).toBe('1');
    expect(blocked.headers.get(REPLAY_REASON_HEADER)).toBe('busy');
    await expect(blocked.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reads the client IP from the Vercel headers first', () => {
    const request = new Request('http://localhost/api/draw', {
      method: 'POST',
      headers: {
        'x-forwarded-for': '198.51.100.1',
        'x-real-ip': '198.51.100.2',
        'x-vercel-forwarded-for': '203.0.113.9, 10.0.0.1',
      },
    });
    expect(clientIp(request)).toBe('203.0.113.9');

    const realIpOnly = new Request('http://localhost/api/draw', {
      headers: { 'x-forwarded-for': '198.51.100.1', 'x-real-ip': '198.51.100.2' },
    });
    expect(clientIp(realIpOnly)).toBe('198.51.100.2');
    expect(clientIp(new Request('http://localhost/api/draw'))).toBe('unknown');
  });

  it('uses the Vercel IP for rate limiting over x-forwarded-for', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();
    const make = (vercelIp: string) =>
      new Request('http://localhost/api/draw', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '198.51.100.1',
          'x-vercel-forwarded-for': vercelIp,
        },
        body: JSON.stringify({ input: 'a grumpy cat' }),
      });

    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      const response = await handler(make('203.0.113.50'));
      expect(response.status).toBe(200);
      await response.text();
    }
    const blocked = await handler(make('203.0.113.50'));
    expect(blocked.headers.get(REPLAY_REASON_HEADER)).toBe('rate-limit');
    const other = await handler(make('203.0.113.51'));
    expect(other.headers.get(REPLAY_HEADER)).toBeNull();
    await other.text();
    expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_MAX + 1);
  });
});
