/**
 * Page-side draw stream: posts to /api/draw and plays the bundled recorded
 * example when the function cannot answer (429, 5xx, unreachable). The server
 * can also answer with the recorded example itself; its `x-doodle-replay` and
 * `x-doodle-replay-reason` headers are passed through as labels.
 */
import { HERO_CAT_SVG } from './examples/hero-cat';
import {
  buildReplayDrawing,
  REPLAY_FACE_HEADER,
} from './server/replayDrawing';

export const REPLAY_HEADER = 'x-doodle-replay';
export const REPLAY_REASON_HEADER = 'x-doodle-replay-reason';
export { REPLAY_FACE_HEADER };
export const DEFAULT_REPLAY_REASON = 'unknown';
export const PAGE_REPLAY_DELAY_MS = 20;

export type ReplayReason =
  | 'forced'
  | 'no-key'
  | 'key-rejected'
  | 'upstream-429'
  | 'upstream-5xx'
  | 'upstream-error'
  | 'slow-model'
  | 'connect-failed'
  | 'first-byte-timeout'
  | 'no-drawing'
  | 'rate-limit'
  | 'busy'
  | 'http-429'
  | 'http-5xx'
  | 'network';

/** One plain sentence for every replay reason; unknown reasons get a default. */
export const REPLAY_REASON_SENTENCES: Readonly<Record<ReplayReason, string>> = {
  forced: 'The recorded example was requested.',
  'no-key': 'The live drawing service is not configured, so the recorded example is shown.',
  'key-rejected':
    'The live drawing service did not accept its key, so the recorded example is shown.',
  'upstream-429':
    'The live drawing service is busy right now, so the recorded example is shown.',
  'upstream-5xx':
    'The live drawing service is having trouble, so the recorded example is shown.',
  'upstream-error':
    'The live drawing service did not answer properly, so the recorded example is shown.',
  'slow-model':
    'The live drawing route was too slow, so the recorded example is shown.',
  'connect-failed':
    'The live drawing service could not be reached, so the recorded example is shown.',
  'first-byte-timeout':
    'The live drawing service took too long to start, so the recorded example is shown.',
  'no-drawing':
    'The live drawing service returned no drawing, so the recorded example is shown.',
  'rate-limit':
    'Too many requests from this connection; showing the recorded example. Try again in a minute.',
  busy:
    'The drawing service is at its limit right now; showing the recorded example. Try again in a minute.',
  'http-429':
    'The site rate limit answered 429, so the recorded example is shown.',
  'http-5xx':
    'The drawing function answered with a server error, so the recorded example is shown.',
  network:
    'The drawing function could not be reached, so the recorded example is shown.',
};

export const DEFAULT_REPLAY_SENTENCE =
  'The live drawing could not be made, so the recorded example is shown.';

export function replayReasonSentence(reason: string | null | undefined): string {
  if (!reason) return DEFAULT_REPLAY_SENTENCE;
  return (
    REPLAY_REASON_SENTENCES[reason as ReplayReason] ?? DEFAULT_REPLAY_SENTENCE
  );
}

/**
 * One sentence for a follow-up that could not be edited live: either the
 * stored expression was placed on the visitor's drawing, or the drawing was
 * kept as it is because no face could be found.
 */
export function replayFollowUpSentence(face: string | null | undefined): string {
  if (face) {
    return `The live edit could not be made, so the stored ${face} face was placed on your drawing instead.`;
  }
  return 'The live edit could not be made, so your drawing was kept as it is.';
}

/**
 * Map an HTTP status from /api/draw to a page-side fallback reason. 429 and
 * 5xx fall back; other statuses (bad requests) return null so the caller
 * shows the error instead.
 */
export function fallbackReasonForStatus(status: number): ReplayReason | null {
  if (status === 429) return 'http-429';
  if (status >= 500) return 'http-5xx';
  return null;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (ms <= 0 || signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'AbortError'
  );
}

/**
 * Stream the canonical hero one complete line at a time, labelled with the
 * replay headers. Stops promptly when the request is aborted.
 */
export function createRecordedResponse(options: {
  reason?: string | null;
  signal?: AbortSignal;
  delayMs?: number;
  /** Drawing to stream; defaults to the bundled recorded hero example. */
  svg?: string;
  /** Stored expression placed on the drawing, or null. */
  face?: string | null;
} = {}): Response {
  const reason = options.reason || DEFAULT_REPLAY_REASON;
  const delay =
    options.delayMs === undefined ? PAGE_REPLAY_DELAY_MS : options.delayMs;
  const source = options.svg ?? HERO_CAT_SVG;
  const chunks = source.match(/[^\n]*\n|[^\n]+$/g) ?? [source];
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const [index, chunk] of chunks.entries()) {
          if (options.signal?.aborted) break;
          controller.enqueue(encoder.encode(chunk));
          if (delay > 0 && index < chunks.length - 1) {
            await sleep(delay, options.signal);
          }
        }
        controller.close();
      } catch {
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  const headers: Record<string, string> = {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    [REPLAY_HEADER]: '1',
    [REPLAY_REASON_HEADER]: reason,
  };
  if (options.face) headers[REPLAY_FACE_HEADER] = options.face;

  return new Response(stream, { status: 200, headers });
}

export type DrawStream = {
  response: Response;
  replay: boolean;
  replayReason: string | null;
  /** Stored expression placed on the caller's drawing, or null. */
  replayFace: string | null;
};

function recordedStream(
  reason: string,
  body: unknown,
  signal?: AbortSignal,
  delayMs?: number,
): DrawStream {
  const drawing = buildReplayDrawing(body);
  return {
    response: createRecordedResponse({
      reason,
      signal,
      delayMs,
      svg: drawing.svg,
      face: drawing.face,
    }),
    replay: true,
    replayReason: reason,
    replayFace: drawing.face,
  };
}

/**
 * POST the draw body to /api/draw. A 429, any 5xx or a network failure plays
 * the bundled recorded example with a reason; a bad request throws a readable
 * error; a caller abort is rethrown instead of replaying.
 */
export async function openDrawStream(
  body: unknown,
  options: {
    signal?: AbortSignal;
    fetchImpl?: typeof fetch;
    replayDelayMs?: number;
  } = {},
): Promise<DrawStream> {
  const fetchImpl = options.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchImpl('/api/draw', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error, options.signal)) throw error;
    return recordedStream(
      'network',
      body,
      options.signal,
      options.replayDelayMs,
    );
  }

  if (!response.ok) {
    const reason = fallbackReasonForStatus(response.status);
    if (reason) {
      return recordedStream(
        reason,
        body,
        options.signal,
        options.replayDelayMs,
      );
    }
    let message = 'Request failed.';
    try {
      const data = (await response.json()) as { error?: unknown };
      if (typeof data?.error === 'string') message = data.error;
    } catch {
      // Keep the generic message.
    }
    throw new Error(message);
  }

  const replay = response.headers.get(REPLAY_HEADER) === '1';
  const rawReason = response.headers.get(REPLAY_REASON_HEADER)?.trim();
  const rawFace = response.headers.get(REPLAY_FACE_HEADER)?.trim();
  return {
    response,
    replay,
    replayReason: replay ? rawReason || DEFAULT_REPLAY_REASON : null,
    replayFace: replay ? rawFace || null : null,
  };
}
