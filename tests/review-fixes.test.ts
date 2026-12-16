import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  POST,
  RATE_LIMIT_MAX,
  REPLAY_FACE_HEADER,
  REPLAY_HEADER,
  REPLAY_REASON_HEADER,
  mentionsCat,
  resetRateLimit,
} from '../src/server/draw';
import { FOLLOW_UPS } from '../src/drawRequest';
import { applyExpression, readExpression } from '../src/server/rig';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function sseEvents(events: unknown[]): Response {
  const body =
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') +
    'data: [DONE]\n\n';
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

function contentEvent(content: string, extra: Record<string, unknown> = {}) {
  return {
    model: 'deepseek-x',
    ...extra,
    choices: [{ delta: { content } }],
  };
}

function makeRequest(ip = '203.0.113.170') {
  return new Request('http://localhost/api/draw', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ input: 'a grumpy cat' }),
  });
}

beforeEach(() => {
  resetRateLimit();
  process.env = { ...originalEnv };
  delete process.env.FIREWORKS_API_KEY;
  delete process.env.DRAW_REPLAY;
  delete process.env.DRAW_REPLAY_DELAY_MS;
  delete process.env.DRAW_GLOBAL_MAX_PER_MIN;
  delete process.env.DRAW_FIRST_BYTE_TIMEOUT_MS;
  delete process.env.DRAW_STALL_MS;
  delete process.env.DRAW_MAX_TOTAL_MS;
  delete process.env.DRAW_SLOW_MODELS;
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

describe('upstream answers 200 without a drawing', () => {
  it('draws live when the retry has a drawing', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(sseEvents([]))
      .mockResolvedValueOnce(sseEvents([contentEvent('<path d="M0 0 L5 5 Z"/>')]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBeNull();
    expect(response.headers.get('x-doodle-attempts')).toBe('2');
    await expect(response.text()).resolves.toBe('<path d="M0 0 L5 5 Z"/>');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits past a role-only first chunk for the drawing', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = vi.fn(async () =>
      sseEvents([
        { model: 'deepseek-x', choices: [{ delta: { role: 'assistant' } }] },
        { model: 'deepseek-x', choices: [{ delta: { content: '' } }] },
        { model: 'deepseek-x', choices: [{ delta: { reasoning_content: 'thinking...' } }] },
        contentEvent('<path d="M0 0 L5 5 Z"/>'),
      ]),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBeNull();
    expect(response.headers.get('x-doodle-attempts')).toBe('1');
    await expect(response.text()).resolves.toBe('<path d="M0 0 L5 5 Z"/>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('replays after one retry when no attempt sends a drawing', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const noDrawing: Array<() => Response> = [
      () => sseEvents([]),
      () => sseEvents([{ choices: [{ delta: { role: 'assistant' } }] }]),
      () => sseEvents([{ choices: [{ delta: { reasoning_content: 'only thinking' } }] }]),
      () => sseEvents([{ error: { message: 'upstream error event' } }]),
      () => new Response('', { status: 200 }),
      () => new Response('not an event stream at all', { status: 200 }),
    ];
    for (const [index, make] of noDrawing.entries()) {
      resetRateLimit();
      const fetchMock = vi.fn(async () => make());
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const response = await POST(
        makeRequest(`203.0.113.${180 + index}`),
      );

      expect(response.status).toBe(200);
      expect(response.headers.get(REPLAY_HEADER)).toBe('1');
      expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('no-drawing');
      await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });
});

describe('upstream never sends response headers', () => {
  it('gives up after the first-byte budget on both attempts', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_FIRST_BYTE_TIMEOUT_MS = '20';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    // Ignores the abort signal, like a stalled socket would.
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const started = Date.now();
    const response = await POST(makeRequest('203.0.113.190'));
    const elapsed = Date.now() - started;

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('first-byte-timeout');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(elapsed).toBeLessThan(2000);
  });

  it('retries once when the headers arrive late on the first attempt', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_FIRST_BYTE_TIMEOUT_MS = '30';
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => new Promise<Response>(() => {}))
      .mockResolvedValueOnce(sseEvents([contentEvent('<path/>')]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(makeRequest('203.0.113.191'));

    expect(response.headers.get(REPLAY_HEADER)).toBeNull();
    expect(response.headers.get('x-doodle-attempts')).toBe('2');
    await expect(response.text()).resolves.toBe('<path/>');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('rate limit accounting', () => {
  it('does not charge a caller for requests the full instance turned away', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_GLOBAL_MAX_PER_MIN = '2';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(async () => sseEvents([contentEvent('<path/>')]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Fill the instance cap with another caller.
    for (let i = 0; i < 2; i += 1) {
      const response = await POST(makeRequest(`198.51.100.${i + 1}`));
      expect(response.headers.get(REPLAY_HEADER)).toBeNull();
      await response.text();
    }

    // A new caller is turned away by the full instance several times.
    const callerIp = '198.51.100.50';
    for (let i = 0; i < 3; i += 1) {
      const busy = await POST(makeRequest(callerIp));
      expect(busy.headers.get(REPLAY_HEADER)).toBe('1');
      expect(busy.headers.get(REPLAY_REASON_HEADER)).toBe('busy');
      await busy.text();
    }

    // Raise the instance cap: the caller still has their full per-IP quota.
    process.env.DRAW_GLOBAL_MAX_PER_MIN = '30';
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      const response = await POST(makeRequest(callerIp));
      expect(response.headers.get(REPLAY_HEADER)).toBeNull();
      await response.text();
    }
    const overLimit = await POST(makeRequest(callerIp));
    expect(overLimit.headers.get(REPLAY_REASON_HEADER)).toBe('rate-limit');
  });
});

describe('cat prompts', () => {
  it('matches the word cat, not words that start with it', () => {
    expect(mentionsCat('a cat')).toBe(true);
    expect(mentionsCat('a grumpy cat in a raincoat')).toBe(true);
    expect(mentionsCat('two cats')).toBe(true);
    expect(mentionsCat('CAT')).toBe(true);
    expect(mentionsCat('우비 입은 심술쟁이 고양이')).toBe(true);

    for (const notCat of [
      'a caterpillar',
      'a catfish in a pond',
      'cattle on a farm',
      'a concatenated string',
      'a dog',
      'tomcat',
    ]) {
      expect(mentionsCat(notCat), notCat).toBe(false);
    }
  });
});

describe('Smirk and Grumpy request text', () => {
  it('does not call a non-cat character a cat', () => {
    for (const item of FOLLOW_UPS) {
      expect(item.input).not.toMatch(/\bcat/i);
      expect(item.input).toContain('same character');
    }
    expect(readExpression(FOLLOW_UPS[0]!.input)).toBe('smirk');
    expect(readExpression(FOLLOW_UPS[1]!.input)).toBe('grumpy');
  });
});

function followUpRequest(input: string, previousSvg: string, ip: string) {
  return new Request('http://localhost/api/draw', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify({ input, previousSvg }),
  });
}

const NO_FACE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="head"><path d="M10 10 L20 20 Z"/></g></svg>';

describe('replay for an expression follow-up', () => {
  it('puts the stored face on the previous drawing', async () => {
    process.env.DRAW_REPLAY = '1';
    process.env.DRAW_REPLAY_DELAY_MS = '0';

    const response = await POST(
      followUpRequest('same character, now smirking', HERO_CAT_SVG, '203.0.113.201'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_FACE_HEADER)).toBe('smirk');
    await expect(response.text()).resolves.toBe(
      applyExpression(HERO_CAT_SVG, 'smirk'),
    );
  });

  it('does the same when the key is no longer accepted', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    process.env.DRAW_REPLAY_DELAY_MS = '0';
    const fetchMock = vi.fn(async () => new Response('unauthorized', { status: 401 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const response = await POST(
      followUpRequest('same character, now grumpy', HERO_CAT_SVG, '203.0.113.202'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('key-rejected');
    expect(response.headers.get(REPLAY_FACE_HEADER)).toBe('grumpy');
    await expect(response.text()).resolves.toBe(
      applyExpression(HERO_CAT_SVG, 'grumpy'),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('answers with the plain recorded example when it cannot place a face', async () => {
    process.env.DRAW_REPLAY = '1';
    process.env.DRAW_REPLAY_DELAY_MS = '0';

    const response = await POST(
      followUpRequest('same character, now smirking', NO_FACE_SVG, '203.0.113.203'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_FACE_HEADER)).toBeNull();
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
  });
});
