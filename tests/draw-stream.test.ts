import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_REPLAY_REASON,
  DEFAULT_REPLAY_SENTENCE,
  REPLAY_HEADER,
  REPLAY_REASON_HEADER,
  REPLAY_REASON_SENTENCES,
  createRecordedResponse,
  fallbackReasonForStatus,
  openDrawStream,
  replayReasonSentence,
} from '../src/drawStream';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

async function readAll(response: Response): Promise<string[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(decoder.decode(value, { stream: true }));
  }
  return chunks;
}

describe('recorded example on the page', () => {
  it('streams the canonical hero one complete line at a time', async () => {
    const response = createRecordedResponse({ reason: 'network', delayMs: 0 });
    expect(response.status).toBe(200);
    expect(response.headers.get(REPLAY_HEADER)).toBe('1');
    expect(response.headers.get(REPLAY_REASON_HEADER)).toBe('network');

    const chunks = await readAll(response);
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.endsWith('\n') || chunk.endsWith('</svg>')).toBe(true);
      expect(chunk.split('\n').filter((line) => line.length > 0).length).toBeLessThanOrEqual(1);
    }
    expect(chunks.join('')).toBe(HERO_CAT_SVG);
  });

  it('stops when the request is aborted', async () => {
    const controller = new AbortController();
    const response = createRecordedResponse({
      reason: 'network',
      delayMs: 5,
      signal: controller.signal,
    });
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    controller.abort();
    let chunks = 1;
    while (true) {
      const { done } = await reader.read();
      if (done) break;
      chunks += 1;
    }
    // Only the first line was enqueued before the abort stopped the loop.
    expect(chunks).toBe(1);
  });

  it('maps statuses to a fallback reason, except for bad requests', () => {
    expect(fallbackReasonForStatus(429)).toBe('http-429');
    expect(fallbackReasonForStatus(500)).toBe('http-5xx');
    expect(fallbackReasonForStatus(503)).toBe('http-5xx');
    expect(fallbackReasonForStatus(400)).toBeNull();
    expect(fallbackReasonForStatus(401)).toBeNull();
    expect(fallbackReasonForStatus(404)).toBeNull();
  });

  it('has a sentence for every reason and a default', () => {
    for (const [reason, sentence] of Object.entries(REPLAY_REASON_SENTENCES)) {
      expect(sentence.length).toBeGreaterThan(10);
      expect(replayReasonSentence(reason)).toBe(sentence);
    }
    expect(replayReasonSentence('no-such-reason')).toBe(DEFAULT_REPLAY_SENTENCE);
    expect(replayReasonSentence(null)).toBe(DEFAULT_REPLAY_SENTENCE);
    expect(replayReasonSentence(undefined)).toBe(DEFAULT_REPLAY_SENTENCE);
    expect(DEFAULT_REPLAY_SENTENCE.length).toBeGreaterThan(10);
    expect(DEFAULT_REPLAY_REASON).toBe('unknown');
  });
});

describe('openDrawStream', () => {
  it('returns the live stream and its labels', async () => {
    const encoder = new TextEncoder();
    const live = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('<svg'));
          controller.close();
        },
      }),
      {
        status: 200,
        headers: {
          'x-doodle-model': 'accounts/fireworks/models/test',
          'x-doodle-attempts': '1',
        },
      },
    );
    const fetchImpl = vi.fn(async () => live) as unknown as typeof fetch;

    const opened = await openDrawStream(
      { input: 'a cat' },
      { fetchImpl, replayDelayMs: 0 },
    );

    expect(opened.response).toBe(live);
    expect(opened.replay).toBe(false);
    expect(opened.replayReason).toBeNull();
    await expect(opened.response.text()).resolves.toBe('<svg');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const init = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ input: 'a cat' }));
  });

  it('passes a server replay label and reason through', async () => {
    const serverReplay = new Response(HERO_CAT_SVG, {
      status: 200,
      headers: {
        [REPLAY_HEADER]: '1',
        [REPLAY_REASON_HEADER]: 'no-key',
      },
    });
    const fetchImpl = vi.fn(async () => serverReplay) as unknown as typeof fetch;

    const opened = await openDrawStream({ input: 'a cat' }, { fetchImpl });

    expect(opened.replay).toBe(true);
    expect(opened.replayReason).toBe('no-key');
  });

  it('falls back to the recorded example on 429, 5xx and network errors', async () => {
    for (const [status, expected] of [
      [429, 'http-429'],
      [500, 'http-5xx'],
      [503, 'http-5xx'],
    ] as const) {
      const fetchImpl = vi.fn(
        async () => new Response('nope', { status }),
      ) as unknown as typeof fetch;
      const opened = await openDrawStream(
        { input: 'a cat' },
        { fetchImpl, replayDelayMs: 0 },
      );
      expect(opened.replay).toBe(true);
      expect(opened.replayReason).toBe(expected);
      expect(opened.response.headers.get(REPLAY_HEADER)).toBe('1');
      expect(opened.response.headers.get(REPLAY_REASON_HEADER)).toBe(expected);
      await expect(opened.response.text()).resolves.toBe(HERO_CAT_SVG);
    }

    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    const network = await openDrawStream(
      { input: 'a cat' },
      { fetchImpl: failing, replayDelayMs: 0 },
    );
    expect(network.replay).toBe(true);
    expect(network.replayReason).toBe('network');
    await expect(network.response.text()).resolves.toBe(HERO_CAT_SVG);
  });

  it('throws a readable error for a bad request', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: 'Input is required.' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        }),
    ) as unknown as typeof fetch;

    await expect(
      openDrawStream({ input: '' }, { fetchImpl }),
    ).rejects.toThrow('Input is required.');
  });

  it('passes an abort through instead of replaying', async () => {
    const controller = new AbortController();
    controller.abort();
    const abortError = new DOMException('Aborted', 'AbortError');
    const fetchImpl = vi.fn(async () => {
      throw abortError;
    }) as unknown as typeof fetch;

    await expect(
      openDrawStream(
        { input: 'a cat' },
        { fetchImpl, signal: controller.signal, replayDelayMs: 0 },
      ),
    ).rejects.toBe(abortError);
  });
});
