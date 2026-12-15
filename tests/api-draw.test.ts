import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  CAT_ANCHOR_INSTRUCTION,
  CAT_REFERENCE_INSTRUCTION,
  CONTINUATION_INSTRUCTION,
  DEFAULT_MAX_TOKENS,
  DEFAULT_MODEL,
  HARD_MAX_TOKENS,
  MAX_INPUT_CHARS,
  MAX_PREVIOUS_SVG_CHARS,
  RATE_LIMIT_MAX,
  mentionsCat,
  resetRateLimit,
} from '../api/draw';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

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
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

describe('POST /api/draw', () => {
  it('continuation instruction limits the edit to eyes and mouth', () => {
    expect(CONTINUATION_INSTRUCTION).toContain('id="eyes"');
    expect(CONTINUATION_INSTRUCTION).toContain('id="mouth"');
    expect(CONTINUATION_INSTRUCTION.toLowerCase()).toContain('smirk');
    expect(CONTINUATION_INSTRUCTION.toLowerCase()).toContain('half-lidded');
  });

  it('returns a generic 500 when the API key is missing', async () => {
    const fetchMock = mockFetch();

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.status).toBe(500);
    const data = (await response.json()) as { error?: string };
    expect(data.error).toBeTruthy();
    expect(JSON.stringify(data)).not.toMatch(/fireworks|api[_-]?key/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('streams text deltas from the upstream SSE response', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch(['<path ', 'd="M0 0 L10 10 Z"/>']);

    const response = await handler(makeRequest('a grumpy cat'));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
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
    expect(body.messages[1]?.content).toBe(previousSvg);
    expect(body.messages[2]?.content).toContain('same cat, now smirking');
    expect(body.messages[2]?.content).toContain(CONTINUATION_INSTRUCTION);
  });

  it('anchors a fresh cat prompt on the canonical hero reference', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a grumpy cat in a raincoat', '203.0.113.30'),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(body.messages[1]?.content).toBe(CAT_REFERENCE_INSTRUCTION);
    expect(body.messages[2]?.content).toBe(HERO_CAT_SVG);
    expect(body.messages[3]?.content).toContain('a grumpy cat in a raincoat');
    expect(body.messages[3]?.content).toContain(CAT_ANCHOR_INSTRUCTION);
    // The anchor asks for the same design; the reference carries the smirk.
    expect(CAT_ANCHOR_INSTRUCTION.toLowerCase()).toContain('sneering smirk');
    expect(CAT_ANCHOR_INSTRUCTION.toLowerCase()).toContain('same design');
  });

  it('anchors Korean 고양이 prompts too, case-insensitively', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('우비 입은 심술쟁이 고양이', '203.0.113.31'),
    );
    await response.text();

    const body = upstreamBody(fetchMock);
    expect(body.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(body.messages[2]?.content).toBe(HERO_CAT_SVG);
    expect(mentionsCat('CAT')).toBe(true);
    expect(mentionsCat('a dog')).toBe(false);
  });

  it('leaves non-cat fresh prompts unanchored', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    const response = await handler(
      makeRequest('a friendly dinosaur', '203.0.113.32'),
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
      CAT_ANCHOR_INSTRUCTION,
    );
  });

  it('does not anchor cat follow-ups; only eyes and mouth change', async () => {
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
    expect(body.messages[1]?.content).toBe(previousSvg);
    expect(body.messages[2]?.content).toContain(CONTINUATION_INSTRUCTION);
    expect(JSON.stringify(body.messages)).not.toContain(HERO_CAT_SVG);
    expect(JSON.stringify(body.messages)).not.toContain(
      CAT_ANCHOR_INSTRUCTION,
    );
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

  it('rate limits after the per-minute allowance', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = mockFetch();

    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      const response = await handler(
        makeRequest('a grumpy cat', '198.51.100.7'),
      );
      expect(response.status).toBe(200);
      await response.text();
    }

    const blocked = await handler(makeRequest('a grumpy cat', '198.51.100.7'));

    expect(blocked.status).toBe(429);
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

  it('rejects non-POST requests', async () => {
    const response = await handler(
      new Request('http://localhost/api/draw', { method: 'GET' }),
    );
    expect(response.status).toBe(405);
  });
});
