/**
 * POST /api/draw — streams a character SVG from Fireworks Chat Completions.
 *
 * Vercel-function style handler using the Web Request/Response API. The same
 * handler is mounted in Vite dev by the plugin in vite.config.ts.
 *
 * The API key is read from process.env.FIREWORKS_API_KEY only. It is never
 * logged, echoed, or included in any response.
 */
import { SYSTEM_PROMPT } from '../src/prompt';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

export const FIREWORKS_CHAT_URL =
  'https://api.fireworks.ai/inference/v1/chat/completions';
// 'auto' lets the Fireworks router pick an underlying model per request; the
// Nexus Pro key only accepts 'auto' at the chat-completions endpoint.
export const DEFAULT_MODEL = 'auto';
/**
 * Reasoning models behind the 'auto' router emit reasoning_content ("thinking")
 * by default, and those tokens count against max_tokens — which truncated the
 * SVG mid-element (finish_reason "length"). Disabling reasoning by default
 * keeps the whole output budget for the SVG itself.
 */
export const DEFAULT_REASONING_EFFORT = 'none';
export const DEFAULT_MAX_TOKENS = 2500;
export const HARD_MAX_TOKENS = 4000;
export const MAX_INPUT_CHARS = 200;
export const MAX_PREVIOUS_SVG_CHARS = 20_000;
export const RATE_LIMIT_MAX = 10;
export const RATE_LIMIT_WINDOW_MS = 60_000;

/** Replay mode: a recorded example streamed for local testing / judge fallback. */
export const REPLAY_HEADER = 'x-doodle-replay';
export const REPLAY_DELAY_MS = 30;
const REPLAY_MAX_DELAY_MS = 1000;

/** Response header naming the underlying model that served the request. */
export const MODEL_HEADER = 'x-doodle-model';
/** Max time to buffer upstream while looking for the served-model name. */
export const MODEL_HEADER_WAIT_MS = 2_000;

const GENERIC_SERVER_ERROR = 'Server is not configured.';
const GENERIC_UPSTREAM_ERROR = 'Drawing service is unavailable.';
const RATE_LIMIT_MESSAGE = 'Too many requests. Try again in a minute.';

/**
 * Appended to the user message when previousSvg is provided, so a follow-up
 * keeps the same character instead of drawing a new one.
 */
export const CONTINUATION_INSTRUCTION =
  'This is a follow-up to your previous drawing. Copy the previous SVG and keep the exact same character identity, shapes, palette, positions, element count and element order. Change ONLY the elements inside <g id="eyes"> and <g id="mouth"> to match the new request. For a smirk: make the mouth one-sided and asymmetric (one corner lifted, the other flat or slightly down), lower the upper eyelids so the eyes are half-lidded (pupils may look sideways), and relax the brows or raise one brow. Do not redraw, reorder or add anything else. Return the complete updated SVG.';

/**
 * A fresh generation whose prompt mentions a cat (English "cat"
 * case-insensitively, or Korean "고양이") is anchored on the canonical hero
 * character: a user turn presenting the reference, an assistant turn with the
 * reference SVG, then the real prompt asking for the same design again.
 */
export const CAT_REFERENCE_INSTRUCTION =
  'Here is the canonical hero character reference. Reproduce this exact character design.';
export const CAT_ANCHOR_INSTRUCTION =
  "Draw the canonical hero character again, same design, fresh drawing; default expression is the reference's sneering smirk unless the request asks for another expression.";

/** True when the prompt mentions a cat in English or Korean. */
export function mentionsCat(input: string): boolean {
  return /\bcat/i.test(input) || input.includes('고양이');
}

/**
 * Fresh (no previousSvg) cat prompts are anchored on the canonical reference;
 * every other prompt keeps the plain two-message shape.
 */
export function buildFreshMessages(
  input: string,
): Array<{ role: string; content: string }> {
  if (!mentionsCat(input)) {
    return [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: input },
    ];
  }
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: CAT_REFERENCE_INSTRUCTION },
    { role: 'assistant', content: HERO_CAT_SVG },
    {
      role: 'user',
      content: `${input}\n\n${CAT_ANCHOR_INSTRUCTION}`,
    },
  ];
}

type RateBucket = number[];
const rateBuckets = new Map<string, RateBucket>();

/** Test helper: forget every rate-limit bucket. */
export function resetRateLimit(): void {
  rateBuckets.clear();
}

/** Returns true when the caller is under the per-key limit. */
export function checkRateLimit(key: string, now = Date.now()): boolean {
  if (rateBuckets.size > 10_000) rateBuckets.clear();

  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const recent = (rateBuckets.get(key) ?? []).filter(
    (timestamp) => timestamp > windowStart,
  );

  if (recent.length >= RATE_LIMIT_MAX) {
    rateBuckets.set(key, recent);
    return false;
  }

  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}

export function getModel(): string {
  const configured = process.env.FIREWORKS_MODEL?.trim();
  return configured || DEFAULT_MODEL;
}

export function getMaxTokens(): number {
  const raw = Number(process.env.DRAW_MAX_TOKENS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MAX_TOKENS;
  return Math.min(Math.floor(raw), HARD_MAX_TOKENS);
}

/**
 * reasoning_effort sent upstream. DRAW_REASONING_EFFORT overrides the default;
 * the literal value "default" (case-insensitive) omits the parameter entirely,
 * and an empty value falls back to the default. Returns null when omitted.
 */
export function getReasoningEffort(): string | null {
  const configured = process.env.DRAW_REASONING_EFFORT?.trim();
  if (!configured) return DEFAULT_REASONING_EFFORT;
  if (configured.toLowerCase() === 'default') return null;
  return configured;
}

/**
 * Replay is explicit: DRAW_REPLAY=1 always replays. Otherwise it is only a
 * fallback when no API key is configured and the caller opts in with the
 * `x-doodle-replay: 1` header. A configured key keeps live mode the default.
 */
export function shouldReplay(request: Request): boolean {
  if (process.env.DRAW_REPLAY === '1') return true;
  const hasKey = Boolean(process.env.FIREWORKS_API_KEY);
  return !hasKey && request.headers.get(REPLAY_HEADER) === '1';
}

/** Delay between replay chunks; DRAW_REPLAY_DELAY_MS=0 makes tests instant. */
function getReplayDelay(): number {
  const raw = Number(process.env.DRAW_REPLAY_DELAY_MS);
  if (!Number.isFinite(raw) || raw < 0) return REPLAY_DELAY_MS;
  return Math.min(Math.floor(raw), REPLAY_MAX_DELAY_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Stream the recorded example one line (one complete element) at a time, so
 * the outline/head arrives first just like a live model stream.
 */
function replayResponse(request: Request): Response {
  const chunks = HERO_CAT_SVG.split(/(?<=\n)/).filter(
    (chunk) => chunk.length > 0,
  );
  const delay = getReplayDelay();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const [index, chunk] of chunks.entries()) {
          if (request.signal.aborted) break;
          controller.enqueue(encoder.encode(chunk));
          if (delay > 0 && index < chunks.length - 1) await sleep(delay);
        }
        controller.close();
      } catch {
        // The client went away; nothing left to send.
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
      [REPLAY_HEADER]: '1',
    },
  });
}

function jsonResponse(status: number, payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function readInput(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as Record<string, unknown>;
  const value =
    typeof record.input === 'string'
      ? record.input
      : typeof record.prompt === 'string'
        ? record.prompt
        : '';
  return value.trim();
}

/**
 * Read the optional previousSvg conversation context. Only the type and the
 * length are checked; the value is passed through to the model as text.
 */
function readPreviousSvg(
  payload: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (!payload || typeof payload !== 'object') return { ok: true, value: null };
  const raw = (payload as Record<string, unknown>).previousSvg;
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== 'string') {
    return { ok: false, error: 'previousSvg must be a string.' };
  }
  if (raw.length > MAX_PREVIOUS_SVG_CHARS) {
    return {
      ok: false,
      error: `previousSvg must be ${MAX_PREVIOUS_SVG_CHARS} characters or fewer.`,
    };
  }
  return { ok: true, value: raw };
}

/**
 * Reduce an upstream model name to header-safe characters. Returns null when
 * nothing safe remains.
 */
export function sanitizeModelName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[^A-Za-z0-9._/:-]/g, '').slice(0, 120);
  return cleaned.length > 0 ? cleaned : null;
}

const UPSTREAM_MODEL_HEADER_NAMES = [
  'x-model',
  'x-fireworks-model',
  'x-fireworks-served-model',
];

/** Look for a served-model name in upstream response headers. */
function modelFromUpstreamHeaders(headers: Headers): string | null {
  for (const name of UPSTREAM_MODEL_HEADER_NAMES) {
    const cleaned = sanitizeModelName(headers.get(name));
    if (cleaned) return cleaned;
  }
  for (const [name, value] of headers.entries()) {
    if (/^x-fireworks-/i.test(name) && /model/i.test(name)) {
      const cleaned = sanitizeModelName(value);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

type DeltaExtractor = {
  push: (
    value: Uint8Array,
  ) => { deltas: string[]; sawData: boolean; done: boolean };
  flush: () => string;
};

/**
 * Incremental Fireworks SSE parser: converts raw chunks into content deltas.
 * Malformed events are skipped rather than failing the whole request, and any
 * "model" field seen in an event is reported through onModel.
 */
function createDeltaExtractor(
  onModel: (value: unknown) => void,
): DeltaExtractor {
  const decoder = new TextDecoder();
  let buffer = '';

  const contentOf = (line: string): string => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return '';
    const data = trimmed.slice(5).trim();
    if (data === '[DONE]') return '';
    try {
      const event = JSON.parse(data) as {
        model?: unknown;
        choices?: Array<{ delta?: { content?: unknown } }>;
      };
      if (event.model !== undefined) onModel(event.model);
      const delta = event.choices?.[0]?.delta?.content;
      return typeof delta === 'string' ? delta : '';
    } catch {
      return '';
    }
  };

  return {
    push(value) {
      buffer += decoder.decode(value, { stream: true });
      const deltas: string[] = [];
      let sawData = false;
      let done = false;

      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);

        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          sawData = true;
          if (trimmed.slice(5).trim() === '[DONE]') done = true;
          else deltas.push(contentOf(line));
        }

        newline = buffer.indexOf('\n');
      }
      return { deltas, sawData, done };
    },
    flush() {
      const finalLine = buffer.trim();
      buffer = '';
      return finalLine.startsWith('data:') ? contentOf(finalLine) : '';
    },
  };
}

/**
 * Build the client response from an upstream SSE body. Because headers must go
 * out with the first byte, upstream is buffered only until the served-model
 * name is known — the first SSE data event, or up to ~2 s — and the rest
 * streams through unchanged. The model name is exposed via x-doodle-model.
 */
async function upstreamTextResponse(
  body: ReadableStream<Uint8Array>,
  headerModel: string | null,
): Promise<Response> {
  let servedModel = headerModel;
  const extractor = createDeltaExtractor((value) => {
    const cleaned = sanitizeModelName(value);
    if (cleaned) servedModel = cleaned;
  });

  const reader = body.getReader();
  const buffered: string[] = [];
  let sawDataEvent = false;
  let upstreamDone = false;
  const deadline = Date.now() + MODEL_HEADER_WAIT_MS;

  while (
    !sawDataEvent &&
    !upstreamDone &&
    servedModel === null &&
    Date.now() < deadline
  ) {
    const { done, value } = await reader.read();
    if (done) {
      upstreamDone = true;
      break;
    }
    const result = extractor.push(value);
    if (result.sawData) sawDataEvent = true;
    if (result.done) upstreamDone = true;
    for (const delta of result.deltas) {
      if (delta.length > 0) buffered.push(delta);
    }
  }

  const encoder = new TextEncoder();
  const emit = (delta: string) => encoder.encode(delta);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const delta of buffered) controller.enqueue(emit(delta));

        if (!upstreamDone) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const result = extractor.push(value);
            for (const delta of result.deltas) {
              if (delta.length > 0) controller.enqueue(emit(delta));
            }
            if (result.done) break;
          }
        }

        // Flush a final event that did not end with a newline.
        const finalDelta = extractor.flush();
        if (finalDelta.length > 0) controller.enqueue(emit(finalDelta));
        controller.close();
      } catch (error) {
        controller.error(error);
      } finally {
        reader.releaseLock();
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  const headers: Record<string, string> = {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-accel-buffering': 'no',
  };
  if (servedModel) headers[MODEL_HEADER] = servedModel;

  return new Response(stream, { status: 200, headers });
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  const replay = shouldReplay(request);
  if (!replay && !apiKey) {
    return jsonResponse(500, { error: GENERIC_SERVER_ERROR });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON body.' });
  }

  const input = readInput(payload);
  if (!input) {
    return jsonResponse(400, { error: 'Input is required.' });
  }
  if (input.length > MAX_INPUT_CHARS) {
    return jsonResponse(400, {
      error: `Input must be ${MAX_INPUT_CHARS} characters or fewer.`,
    });
  }

  const previous = readPreviousSvg(payload);
  if (!previous.ok) {
    return jsonResponse(400, { error: previous.error });
  }
  const previousSvg = previous.value;

  if (replay) {
    return replayResponse(request);
  }

  if (!checkRateLimit(clientIp(request))) {
    return jsonResponse(429, { error: RATE_LIMIT_MESSAGE });
  }

  const model = getModel();
  const maxTokens = getMaxTokens();
  const reasoningEffort = getReasoningEffort();

  const messages: Array<{ role: string; content: string }> =
    previousSvg !== null
      ? [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'assistant', content: previousSvg },
          {
            role: 'user',
            content: `${input}\n\n${CONTINUATION_INSTRUCTION}`,
          },
        ]
      : buildFreshMessages(input);

  let upstream: Response;
  try {
    upstream = await fetch(FIREWORKS_CHAT_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: true,
        max_tokens: maxTokens,
        temperature: 0.7,
        ...(reasoningEffort !== null
          ? { reasoning_effort: reasoningEffort }
          : {}),
        messages,
      }),
      signal: request.signal,
    });
  } catch {
    return jsonResponse(502, { error: GENERIC_UPSTREAM_ERROR });
  }

  if (!upstream.ok || !upstream.body) {
    return jsonResponse(502, { error: GENERIC_UPSTREAM_ERROR });
  }

  try {
    return await upstreamTextResponse(
      upstream.body,
      modelFromUpstreamHeaders(upstream.headers),
    );
  } catch {
    return jsonResponse(502, { error: GENERIC_UPSTREAM_ERROR });
  }
}
