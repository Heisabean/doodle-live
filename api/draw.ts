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

export const FIREWORKS_CHAT_URL =
  'https://api.fireworks.ai/inference/v1/chat/completions';
export const DEFAULT_MODEL = 'accounts/fireworks/routers/glm-5p3-fast';
export const DEFAULT_MAX_TOKENS = 2500;
export const HARD_MAX_TOKENS = 4000;
export const MAX_INPUT_CHARS = 200;
export const RATE_LIMIT_MAX = 10;
export const RATE_LIMIT_WINDOW_MS = 60_000;

const GENERIC_SERVER_ERROR = 'Server is not configured.';
const GENERIC_UPSTREAM_ERROR = 'Drawing service is unavailable.';
const RATE_LIMIT_MESSAGE = 'Too many requests. Try again in a minute.';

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
 * Convert a Fireworks SSE stream into a plain-text stream of content deltas.
 * Malformed events are skipped rather than failing the whole request.
 */
function extractTextStream(
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = body.getReader();
      let buffer = '';
      let closed = false;

      const close = () => {
        if (closed) return;
        closed = true;
        controller.close();
      };

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          let newline = buffer.indexOf('\n');
          while (newline >= 0) {
            const line = buffer.slice(0, newline).replace(/\r$/, '');
            buffer = buffer.slice(newline + 1);

            const trimmed = line.trim();
            if (trimmed.startsWith('data:')) {
              const data = trimmed.slice(5).trim();
              if (data === '[DONE]') {
                close();
                return;
              }
              try {
                const event = JSON.parse(data) as {
                  choices?: Array<{ delta?: { content?: unknown } }>;
                };
                const delta = event.choices?.[0]?.delta?.content;
                if (typeof delta === 'string' && delta.length > 0) {
                  controller.enqueue(encoder.encode(delta));
                }
              } catch {
                // Ignore malformed SSE events.
              }
            }

            newline = buffer.indexOf('\n');
          }
        }

        // Flush a final event that did not end with a newline.
        const finalLine = buffer.trim();
        if (finalLine.startsWith('data:')) {
          const data = finalLine.slice(5).trim();
          if (data !== '[DONE]') {
            try {
              const event = JSON.parse(data) as {
                choices?: Array<{ delta?: { content?: unknown } }>;
              };
              const delta = event.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                controller.enqueue(encoder.encode(delta));
              }
            } catch {
              // Ignore malformed SSE events.
            }
          }
        }

        close();
      } catch (error) {
        if (!closed) {
          closed = true;
          controller.error(error);
        }
      } finally {
        reader.releaseLock();
      }
    },
    cancel(reason) {
      return body.cancel(reason);
    },
  });
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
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

  if (!checkRateLimit(clientIp(request))) {
    return jsonResponse(429, { error: RATE_LIMIT_MESSAGE });
  }

  const model = getModel();
  const maxTokens = getMaxTokens();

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
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: input },
        ],
      }),
      signal: request.signal,
    });
  } catch {
    return jsonResponse(502, { error: GENERIC_UPSTREAM_ERROR });
  }

  if (!upstream.ok || !upstream.body) {
    return jsonResponse(502, { error: GENERIC_UPSTREAM_ERROR });
  }

  return new Response(extractTextStream(upstream.body), {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    },
  });
}
