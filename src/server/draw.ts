/**
 * POST /api/draw — streams a character SVG from Fireworks Chat Completions.
 *
 * Vercel-function shape: named Web handlers `POST` and `GET`, no default
 * export. `scripts/build-api.mjs` bundles this file into `api/draw.js`, and
 * the Vite dev plugin mounts the same handlers in vite.config.ts.
 *
 * Any failure before the first byte (no key, rejected key, upstream 429/5xx,
 * connect failure, first-byte timeout, own rate limit) streams the recorded
 * example with `x-doodle-replay: 1` and `x-doodle-replay-reason`. Bad input
 * still answers 400.
 *
 * The API key is read from process.env.FIREWORKS_API_KEY only. It is never
 * logged, echoed, or included in any response.
 */
import { SYSTEM_PROMPT } from '../prompt';
import { HERO_CAT_SVG } from '../examples/hero-cat';
import { canonicalizeDrawing } from './previous';
import {
  buildReplayDrawing,
  REPLAY_FACE_HEADER,
  type ReplayDrawing,
} from './replayDrawing';
import {
  buildPoseSketch,
  expressionElements,
  findFace,
  readExpression,
  recipeFor,
  type ExpressionKey,
} from './rig';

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
export const DEFAULT_GLOBAL_RATE_LIMIT_MAX = 30;

/** Replay mode: a recorded example streamed for local testing / judge fallback. */
export const REPLAY_HEADER = 'x-doodle-replay';
export const REPLAY_REASON_HEADER = 'x-doodle-replay-reason';
export { REPLAY_FACE_HEADER };
export const REPLAY_DELAY_MS = 30;
const REPLAY_MAX_DELAY_MS = 1000;

/** Response header naming the underlying model that served the request. */
export const MODEL_HEADER = 'x-doodle-model';
/** Response header naming how many upstream attempts were made (1 or 2). */
export const ATTEMPTS_HEADER = 'x-doodle-attempts';
/** Response header naming the pose/composition directive chosen for a cat. */
export const POSE_HEADER = 'x-doodle-pose';

/** Slow-route reroll: comma-separated substrings of served-model names. */
export const DEFAULT_SLOW_MODELS = 'glm';
export const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 6_000;
export const DEFAULT_STALL_MS = 5_000;
export const DEFAULT_MAX_TOTAL_MS = 20_000;

/**
 * Base continuation rules appended to a follow-up user message. Expression
 * follow-ups replace only #eyes/#mouth; motion follow-ups replace only
 * #body/#limbs. Expression recipes are added per request by
 * buildFollowUpInstruction so only the pressed expression is sent.
 */
export const CONTINUATION_INSTRUCTION =
  'This is a follow-up to your previous drawing. Copy the previous SVG and keep the exact same character identity, palette, element count and element order. Expression follow-ups (smirk, angry, happy, surprised, grumpy frown) change ONLY the elements inside <g id="eyes"> and <g id="mouth">; brows live in <g id="eyes">. Motion follow-ups (waving, walking, jumping, holding an umbrella) change ONLY the elements inside <g id="body"> and <g id="limbs"> and keep <g id="head">, <g id="eyes"> and <g id="mouth"> identical. Do not redraw, reorder or add anything else. Return the complete updated SVG.';

/**
 * Fresh cat prompts get the hero SVG only as a labelled STYLE / CHARACTER
 * FAMILY sheet in a user message — never as an assistant turn to continue.
 * Used when DRAW_POSE_SKETCH=0 switches back to the Dec 16 style-sheet prompt.
 */
export const CAT_STYLE_SHEET_INSTRUCTION =
  'Here is the canonical hero character as a STYLE / CHARACTER-FAMILY sheet only. Use it for the design language and palette only: do not copy its pose, proportions or coordinates.';

/** Fresh cat prompts lead with a per-pose sketch built in src/server/rig.ts. */
export const POSE_SKETCH_INSTRUCTION =
  'Here is a pose sketch of the character, drawn as a composition guide. Redraw this exact pose in the hand-drawn sketch style: keep the head position and tilt, the body and limb layout, the props and the expression on its face, and turn the clean lines into wobbling pencil-and-ink strokes with overshoots, a thin pencil pass and short hatch marks. Keep the same character-family palette and design.';

/** Appended to a fresh cat prompt after the pose/composition directive. */
export const CAT_FRESH_INSTRUCTION =
  'Draw this cat as a fresh original composition that follows the pose sketch: keep its head tilt and body proportions, and the same character-family design language and the same face design. The expression on the sketch is the requested one; the request text wins if it asks for another expression.';

/** True unless DRAW_POSE_SKETCH=0 switches back to the Dec 16 style sheet. */
export function poseSketchEnabled(): boolean {
  return process.env.DRAW_POSE_SKETCH !== '0';
}

/** Default expression for a fresh cat draw when the request names none. */
export const DEFAULT_CAT_EXPRESSION: ExpressionKey = 'grumpy';

/** Pose + composition directives chosen at random for each fresh cat draw. */
export type Pose = { readonly key: string; readonly directive: string };

export const POSES: readonly Pose[] = [
  {
    key: 'three-quarter',
    directive: 'standing in a three-quarter view, looking left',
  },
  {
    key: 'sitting',
    directive: 'sitting on the ground with the tail wrapped around the body',
  },
  {
    key: 'walking',
    directive: 'walking mid-step with one foot raised',
  },
  {
    key: 'umbrella',
    directive: 'holding a small umbrella over the head',
  },
  {
    key: 'peeking',
    directive: 'crouched and peeking, face large in the frame',
  },
  {
    key: 'leaning',
    directive: 'leaning sideways with one hand on the hip',
  },
  {
    key: 'looking-up',
    directive: 'looking up at the rain with the mouth slightly open',
  },
  {
    key: 'hugging-knees',
    directive: 'hugging the knees, body small and the hood large',
  },
];

/** Pick a pose with an injectable random source (seedable in tests). */
export function choosePose(random: () => number = Math.random): Pose {
  const value = random();
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, 0), 0.999999) : 0;
  const index = Math.floor(clamped * POSES.length);
  return POSES[index] ?? POSES[0]!;
}

/** Safe header value for a pose key: lowercase letters, digits and dashes. */
export function sanitizePoseKey(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 40) : null;
}

/**
 * Resolve the optional request body `pose` field: an index 0..N-1 or a
 * directive key overrides the random pick; anything else is a 400 error.
 */
export function resolvePose(
  value: unknown,
  random: () => number = Math.random,
): { ok: true; pose: Pose } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, pose: choosePose(random) };
  }
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value >= POSES.length) {
      return {
        ok: false,
        error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`,
      };
    }
    return { ok: true, pose: POSES[value]! };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const byKey = POSES.find((pose) => pose.key === trimmed);
    if (byKey) return { ok: true, pose: byKey };
    if (/^\d+$/.test(trimmed)) {
      const index = Number(trimmed);
      if (Number.isInteger(index) && index >= 0 && index < POSES.length) {
        return { ok: true, pose: POSES[index]! };
      }
    }
    return {
      ok: false,
      error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`,
    };
  }
  return {
    ok: false,
    error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`,
  };
}

/** True when the prompt mentions a cat in English or Korean. */
export function mentionsCat(input: string): boolean {
  return /\bcats?\b/i.test(input) || input.includes('고양이');
}

/**
 * Fresh (no previousSvg) cat prompts lead with a per-pose sketch (or the
 * Dec 16 style sheet when DRAW_POSE_SKETCH=0) and a random pose directive;
 * every other prompt keeps the plain two-message shape with no reference and
 * no pose director.
 */
export function buildFreshMessages(
  input: string,
  pose: Pose | null = null,
  expression?: ExpressionKey,
  random: () => number = Math.random,
): Array<{ role: string; content: string }> {
  if (!mentionsCat(input)) {
    return [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: input },
    ];
  }
  const chosen = pose ?? choosePose();
  const resolvedExpression =
    expression ?? readExpression(input) ?? DEFAULT_CAT_EXPRESSION;
  const reference = poseSketchEnabled()
    ? `${POSE_SKETCH_INSTRUCTION}\n\n${buildPoseSketch(chosen.key, resolvedExpression, random)}`
    : `${CAT_STYLE_SHEET_INSTRUCTION}\n\n${HERO_CAT_SVG}`;
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        reference,
        input,
        `Pose and composition: ${chosen.directive}.`,
        CAT_FRESH_INSTRUCTION,
      ].join('\n\n'),
    },
  ];
}

/**
 * Build the follow-up instruction for one request. When the request names an
 * expression, only that expression's recipe is spelled out, with its eyes and
 * mouth elements already placed on the previous drawing's face.
 */
export function buildFollowUpInstruction(
  input: string,
  previousSvg: string,
): string {
  const expression = readExpression(input);
  if (!expression) return CONTINUATION_INSTRUCTION;
  const recipe = recipeFor(expression);
  const face = findFace(previousSvg);
  const elements = expressionElements(expression, face?.transform);
  const placement = face
    ? "These coordinates are already placed on the previous drawing's face; do not move them."
    : 'Place these elements on the face at the same relative position.';
  return [
    CONTINUATION_INSTRUCTION,
    `Requested expression: ${recipe.label} - ${recipe.description}. Replace ONLY the contents of <g id="eyes"> with exactly these elements:`,
    ...elements.eyes,
    'Replace ONLY the contents of <g id="mouth"> with exactly these elements:',
    ...elements.mouth,
    `${placement} Do not change any other element.`,
  ].join('\n');
}

type RateBucket = number[];
const rateBuckets = new Map<string, RateBucket>();
const GLOBAL_BUCKET_KEY = 'global';

/** Test helper: forget every rate-limit bucket. */
export function resetRateLimit(): void {
  rateBuckets.clear();
}

function consumeLimit(key: string, max: number, now: number): boolean {
  if (rateBuckets.size > 10_000) rateBuckets.clear();

  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const recent = (rateBuckets.get(key) ?? []).filter(
    (timestamp) => timestamp > windowStart,
  );

  if (recent.length >= max) {
    rateBuckets.set(key, recent);
    return false;
  }

  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}

/** Returns true when the caller is under the per-key limit. */
export function checkRateLimit(key: string, now = Date.now()): boolean {
  return consumeLimit(key, RATE_LIMIT_MAX, now);
}

/** Per-instance cap across all callers; DRAW_GLOBAL_MAX_PER_MIN overrides 30. */
export function getGlobalRateLimitMax(): number {
  const raw = Number(process.env.DRAW_GLOBAL_MAX_PER_MIN);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_GLOBAL_RATE_LIMIT_MAX;
  return Math.max(1, Math.floor(raw));
}

export function checkGlobalRateLimit(now = Date.now()): boolean {
  return consumeLimit(GLOBAL_BUCKET_KEY, getGlobalRateLimitMax(), now);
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

/** Substrings of served-model names that trigger a reroll (default "glm"). */
export function getSlowModels(): string[] {
  const configured = process.env.DRAW_SLOW_MODELS;
  const source = configured === undefined ? DEFAULT_SLOW_MODELS : configured;
  return source
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

/** True when a served-model name matches one of the configured slow substrings. */
export function isSlowModel(model: string, slowModels = getSlowModels()): boolean {
  const lower = model.toLowerCase();
  return slowModels.some((part) => lower.includes(part));
}

function readPositiveMs(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.floor(raw);
}

export function getFirstByteTimeout(): number {
  return readPositiveMs(
    'DRAW_FIRST_BYTE_TIMEOUT_MS',
    DEFAULT_FIRST_BYTE_TIMEOUT_MS,
  );
}

export function getStallMs(): number {
  return readPositiveMs('DRAW_STALL_MS', DEFAULT_STALL_MS);
}

export function getMaxTotalMs(): number {
  return readPositiveMs('DRAW_MAX_TOTAL_MS', DEFAULT_MAX_TOTAL_MS);
}

/**
 * Replay is explicit: DRAW_REPLAY=1 always replays, and the caller can force
 * it with `x-doodle-replay: 1` even when a key is configured.
 */
export function shouldReplay(request: Request): boolean {
  if (process.env.DRAW_REPLAY === '1') return true;
  return request.headers.get(REPLAY_HEADER) === '1';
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
 * Log a fallback with only the reason and upstream status. Never log the key,
 * the prompt or the request body.
 */
function logFallback(reason: string, status: number): void {
  console.warn(`[draw] fallback replay reason=${reason} status=${status}`);
}

/**
 * Stream a replay drawing one line (one complete element) at a time, so the
 * outline/head arrives first just like a live model stream. Expression
 * follow-ups stream the caller's previous drawing with the stored recipe on
 * its face and carry `x-doodle-replay-face`.
 */
function replayResponse(
  request: Request,
  reason: string,
  drawing: ReplayDrawing = { svg: HERO_CAT_SVG, face: null },
): Response {
  const source = drawing.svg;
  const chunks = source.match(/[^\n]*\n|[^\n]+$/g) ?? [source];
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

  const headers: Record<string, string> = {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-accel-buffering': 'no',
    [REPLAY_HEADER]: '1',
    [REPLAY_REASON_HEADER]: reason,
  };
  if (drawing.face) headers[REPLAY_FACE_HEADER] = drawing.face;

  return new Response(stream, { status: 200, headers });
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

function firstIp(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  return first ? first : null;
}

/** Client IP: Vercel's own headers first, then the generic proxy headers. */
export function clientIp(request: Request): string {
  for (const name of ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for']) {
    const ip = firstIp(request.headers.get(name));
    if (ip) return ip;
  }
  return 'unknown';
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
 * Read the optional previousSvg conversation context. It is rebuilt from
 * allowed SVG tags and typed attribute values (one element per line) before it
 * can be sent upstream; anything that is not one complete drawing is a 400.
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
  const canonical = canonicalizeDrawing(raw);
  if (!canonical) {
    return {
      ok: false,
      error: 'previousSvg must be one complete SVG drawing.',
    };
  }
  return { ok: true, value: canonical };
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

type ReadResult =
  | { kind: 'value'; value: Uint8Array }
  | { kind: 'done' }
  | { kind: 'timeout' }
  | { kind: 'error' };

/** Read one chunk from a stream, giving up after `ms` milliseconds. */
function readWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  ms: number,
): Promise<ReadResult> {
  if (ms <= 0) return Promise.resolve({ kind: 'timeout' });
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ kind: 'timeout' });
    }, ms);
    reader.read().then(
      (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (result.done) resolve({ kind: 'done' });
        else resolve({ kind: 'value', value: result.value });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ kind: 'error' });
      },
    );
  });
}

export async function POST(request: Request): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed.' });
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

  // Pose director applies to fresh cat prompts only; other prompts ignore it.
  let pose: Pose | null = null;
  if (previousSvg === null && mentionsCat(input)) {
    const rawPose =
      payload && typeof payload === 'object'
        ? (payload as Record<string, unknown>).pose
        : undefined;
    const resolved = resolvePose(rawPose);
    if (!resolved.ok) return jsonResponse(400, { error: resolved.error });
    pose = resolved.pose;
  }

  const fallback = (reason: string, status = 0): Response => {
    logFallback(reason, status);
    const drawing = buildReplayDrawing({ input, previousSvg });
    return replayResponse(request, reason, drawing);
  };

  if (shouldReplay(request)) {
    return fallback('forced');
  }

  const apiKey = process.env.FIREWORKS_API_KEY;
  if (!apiKey) {
    return fallback('no-key');
  }

  // Per-instance limits. The full-instance cap is checked first so a "busy"
  // replay never spends the caller's own per-IP allowance.
  if (!checkGlobalRateLimit()) {
    return fallback('busy');
  }
  if (!checkRateLimit(clientIp(request))) {
    return fallback('rate-limit');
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
            content: `${input}\n\n${buildFollowUpInstruction(input, previousSvg)}`,
          },
        ]
      : buildFreshMessages(input, pose);

  const upstreamBodyText = JSON.stringify({
    model,
    stream: true,
    max_tokens: maxTokens,
    temperature: 0.7,
    ...(reasoningEffort !== null ? { reasoning_effort: reasoningEffort } : {}),
    messages,
  });

  const slowModels = getSlowModels();
  const firstByteTimeout = getFirstByteTimeout();
  const stallMs = getStallMs();
  const deadline = Date.now() + getMaxTotalMs();
  const encoder = new TextEncoder();
  let attempts = 0;

  while (attempts < 2) {
    attempts += 1;
    const attemptController = new AbortController();
    const onRequestAbort = () => attemptController.abort();
    if (request.signal.aborted) attemptController.abort();
    else request.signal.addEventListener('abort', onRequestAbort, { once: true });

    // The first-byte budget starts before fetch() and covers waiting for the
    // response headers as well as the first drawing chunk.
    const firstByteDeadline = Date.now() + firstByteTimeout;
    const headerBudget = Math.max(
      0,
      Math.min(firstByteDeadline, deadline) - Date.now(),
    );
    let headersTimedOut = false;
    let upstream: Response;
    try {
      upstream = await new Promise<Response>((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          headersTimedOut = true;
          attemptController.abort();
          reject(new Error('first-byte-timeout'));
        }, headerBudget);
        fetch(FIREWORKS_CHAT_URL, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: upstreamBodyText,
          signal: attemptController.signal,
        }).then(
          (response) => {
            if (settled) {
              response.body?.cancel().catch(() => {});
              return;
            }
            settled = true;
            clearTimeout(timer);
            resolve(response);
          },
          (error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(error);
          },
        );
      });
    } catch {
      request.signal.removeEventListener('abort', onRequestAbort);
      if (request.signal.aborted) return fallback('connect-failed');
      if (headersTimedOut) {
        if (attempts === 1 && Date.now() < deadline) continue;
        return fallback('first-byte-timeout', 0);
      }
      if (attempts === 1 && Date.now() < deadline) continue;
      return fallback('connect-failed');
    }

    if (!upstream.ok || !upstream.body) {
      request.signal.removeEventListener('abort', onRequestAbort);
      const status = upstream.status;
      if (status === 401 || status === 402 || status === 403) {
        return fallback('key-rejected', status);
      }
      if (status === 429) {
        if (attempts === 1 && Date.now() < deadline) continue;
        return fallback('upstream-429', status);
      }
      if (status >= 500) {
        if (attempts === 1 && Date.now() < deadline) continue;
        return fallback('upstream-5xx', status);
      }
      return fallback('upstream-error', status);
    }

    let servedModel = modelFromUpstreamHeaders(upstream.headers);
    if (attempts === 1 && servedModel && isSlowModel(servedModel, slowModels)) {
      // Slow route announced in the response headers: abort and reroll once.
      attemptController.abort();
      try {
        await upstream.body.cancel();
      } catch {
        // Already cancelled.
      }
      request.signal.removeEventListener('abort', onRequestAbort);
      if (Date.now() < deadline) continue;
      return fallback('slow-model', upstream.status);
    }

    const extractor = createDeltaExtractor((value) => {
      const cleaned = sanitizeModelName(value);
      if (cleaned) servedModel = cleaned;
    });

    const reader = upstream.body.getReader();
    const buffered: string[] = [];
    let sawDrawing = false;
    let upstreamDone = false;
    let reroll = false;
    let timedOut = false;
    let readFailed = false;

    // Wait for the first piece of actual drawing content. A 200 with only a
    // role chunk, an error event, reasoning-only deltas, an empty body or a
    // non-SSE body never becomes a live stream: it retries once, then replays.
    while (!sawDrawing && !upstreamDone) {
      const remaining = Math.min(firstByteDeadline, deadline) - Date.now();
      if (remaining <= 0) {
        timedOut = true;
        break;
      }
      const result = await readWithTimeout(reader, remaining);
      if (result.kind === 'timeout') {
        timedOut = true;
        break;
      }
      if (result.kind === 'error') {
        readFailed = true;
        break;
      }
      if (result.kind === 'done') {
        upstreamDone = true;
        break;
      }
      const parsed = extractor.push(result.value);
      if (parsed.done) upstreamDone = true;
      for (const delta of parsed.deltas) {
        if (delta.length > 0) {
          buffered.push(delta);
          sawDrawing = true;
        }
      }
      if (servedModel && attempts === 1 && isSlowModel(servedModel, slowModels)) {
        reroll = true;
        break;
      }
    }
    if (upstreamDone && !sawDrawing) {
      const tail = extractor.flush();
      if (tail.length > 0) {
        buffered.push(tail);
        sawDrawing = true;
      }
    }

    if (reroll || timedOut || readFailed || !sawDrawing) {
      attemptController.abort();
      try {
        await reader.cancel();
      } catch {
        // Already cancelled.
      }
      request.signal.removeEventListener('abort', onRequestAbort);
      if (request.signal.aborted) return fallback('connect-failed');
      if (attempts === 1 && Date.now() < deadline) continue;
      if (timedOut) return fallback('first-byte-timeout', upstream.status);
      if (reroll) return fallback('slow-model', upstream.status);
      if (readFailed) return fallback('upstream-error', upstream.status);
      return fallback('no-drawing', upstream.status);
    }

    const attemptsUsed = attempts;
    const finalServedModel = servedModel;
    const emit = (delta: string) => encoder.encode(delta);

    const stream = new ReadableStream<Uint8Array>({
      async start(streamController) {
        let closed = false;
        const closeCleanly = () => {
          if (closed) return;
          closed = true;
          try {
            streamController.close();
          } catch {
            // Already closed or cancelled.
          }
        };
        const cancelUpstream = () => {
          attemptController.abort();
          reader.cancel().catch(() => {});
        };
        const onAbort = () => {
          cancelUpstream();
          closeCleanly();
        };
        if (request.signal.aborted) {
          onAbort();
          request.signal.removeEventListener('abort', onRequestAbort);
          try {
            reader.releaseLock();
          } catch {
            // Lock already released.
          }
          return;
        }
        request.signal.addEventListener('abort', onAbort, { once: true });

        try {
          for (const delta of buffered) streamController.enqueue(emit(delta));

          if (!upstreamDone) {
            while (true) {
              const remaining = deadline - Date.now();
              if (remaining <= 0) {
                cancelUpstream();
                break;
              }
              const result = await readWithTimeout(
                reader,
                Math.min(stallMs, remaining),
              );
              if (result.kind !== 'value') {
                // Stall, total cap, read error or upstream end: end cleanly
                // so the client keeps the last good render.
                if (result.kind === 'timeout') cancelUpstream();
                break;
              }
              const parsed = extractor.push(result.value);
              for (const delta of parsed.deltas) {
                if (delta.length > 0) streamController.enqueue(emit(delta));
              }
              if (parsed.done) {
                upstreamDone = true;
                break;
              }
            }
          }

          if (!closed) {
            const finalDelta = extractor.flush();
            if (finalDelta.length > 0) streamController.enqueue(emit(finalDelta));
          }
          closeCleanly();
        } catch {
          cancelUpstream();
          closeCleanly();
        } finally {
          request.signal.removeEventListener('abort', onAbort);
          request.signal.removeEventListener('abort', onRequestAbort);
          try {
            reader.releaseLock();
          } catch {
            // Lock already released.
          }
        }
      },
      cancel(reason) {
        attemptController.abort();
        request.signal.removeEventListener('abort', onRequestAbort);
        return reader.cancel(reason).catch(() => {});
      },
    });

    const headers: Record<string, string> = {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
      [ATTEMPTS_HEADER]: String(attemptsUsed),
    };
    if (finalServedModel) headers[MODEL_HEADER] = finalServedModel;
    if (pose) {
      const poseKey = sanitizePoseKey(pose.key);
      if (poseKey) headers[POSE_HEADER] = poseKey;
    }

    return new Response(stream, { status: 200, headers });
  }

  return fallback('upstream-error');
}

/** GET /api/draw is not supported. */
export async function GET(): Promise<Response> {
  return jsonResponse(405, { error: 'Method not allowed.' });
}
