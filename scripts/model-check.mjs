#!/usr/bin/env node
/**
 * Compare how well Fireworks models follow the Doodle Live SVG contract.
 *
 * Usage:
 *   FIREWORKS_API_KEY=... node scripts/model-check.mjs [options] [model-id ...]
 *
 * Options:
 *   --repeat N     run the hero prompt "우비 입은 심술쟁이 고양이" N extra
 *                  times to gauge variance
 *   --follow-up    after each hero run, send "same cat, now smirking" with
 *                  the previous SVG as conversation context
 *
 * reasoning_effort defaults to "none" (thinking tokens otherwise count against
 * max_tokens and truncate the SVG). Set DRAW_REASONING_EFFORT=low|medium|high
 * to try another level, or DRAW_REASONING_EFFORT=default to omit the parameter.
 * Each run records the final SSE chunk's finish_reason so truncation is visible.
 *
 * With no model ids the script uses "auto", the only model the Nexus Pro key
 * accepts. The key is read from the environment only. It is never printed, and
 * request headers are never written to disk. This script makes real network
 * calls, so run it deliberately — not as part of CI or tests.
 *
 * For every model it runs the 10 fixed character prompts sequentially, saves
 * each final SVG under docs/model-check/<model-short>/, and writes raw
 * measurements to docs/model-check/results.json. Only a summary table is
 * printed.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';
const DEFAULT_MODEL = 'auto';
const MAX_TOKENS = 1500;
const TEMPERATURE = 0.7;
// Mirrors api/draw.ts: reasoning tokens count against max_tokens and truncate
// the SVG, so reasoning is disabled by default. DRAW_REASONING_EFFORT can set
// another level, or "default" to omit the parameter entirely.
const DEFAULT_REASONING_EFFORT = 'none';

function getReasoningEffort() {
  const configured = process.env.DRAW_REASONING_EFFORT?.trim();
  if (!configured) return DEFAULT_REASONING_EFFORT;
  if (configured.toLowerCase() === 'default') return null;
  return configured;
}

const PROMPTS = [
  '우비 입은 심술쟁이 고양이',
  'a grumpy cat in a yellow raincoat',
  'a sleepy fox wearing a scarf',
  'a tiny robot holding an umbrella',
  'a happy frog knight with a leaf shield',
  'a shy ghost with a lantern',
  'an angry penguin chef',
  'a cheerful witch girl on a broom',
  'a round blue slime monster',
  'an old wizard owl with glasses',
];

const HERO_PROMPT = PROMPTS[0];
const FOLLOW_UP_PROMPT = 'same cat, now smirking';

// Mirrors CONTINUATION_INSTRUCTION in api/draw.ts; duplicated because this
// script stays plain JavaScript with no build step.
const CONTINUATION_INSTRUCTION =
  'This is a follow-up to your previous drawing. Copy the previous SVG and keep the exact same character identity, palette, element count and element order. Expression follow-ups (smirk, angry, happy, surprised, grumpy frown) change ONLY the elements inside <g id="eyes"> and <g id="mouth">; brows live in <g id="eyes">. Motion follow-ups (waving, walking, jumping, holding an umbrella) change ONLY the elements inside <g id="body"> and <g id="limbs"> and keep <g id="head">, <g id="eyes"> and <g id="mouth"> identical. For a smirk: one asymmetric mouth curve with the left end flat or slightly down and the right end pulled sharply up past the cheek with a small cheek-crease tick, half-lidded eyes with a heavy straight upper-lid line and pupils pushed to one side, and one brow arched noticeably higher than the other; no symmetric curves. Do not redraw, reorder or add anything else. Return the complete updated SVG.';

const GROUP_IDS = ['head', 'body', 'eyes', 'mouth', 'limbs'];
const SHAPE_RE = /<(path|circle|ellipse|rect|polygon|polyline|line)\b/gi;

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDir = join(root, 'docs', 'model-check');

const USAGE =
  'Usage: node scripts/model-check.mjs [--repeat N] [--follow-up] [model-id ...]\n' +
  '  (no model ids = the auto router)';

const args = process.argv.slice(2);
const models = [];
let repeat = 0;
let followUp = false;

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];

  if (arg === '--follow-up') {
    followUp = true;
    continue;
  }

  let repeatValue = null;
  if (arg === '--repeat') {
    repeatValue = args[i + 1];
    i += 1;
  } else if (arg.startsWith('--repeat=')) {
    repeatValue = arg.slice('--repeat='.length);
  } else if (arg.startsWith('--')) {
    console.error(`Unknown option: ${arg}\n${USAGE}`);
    process.exit(1);
  } else {
    models.push(arg);
    continue;
  }

  if (!/^\d+$/.test(repeatValue ?? '')) {
    console.error(`--repeat needs a non-negative integer (got "${repeatValue}")\n${USAGE}`);
    process.exit(1);
  }
  repeat = Number(repeatValue);
}

if (models.length === 0) models.push(DEFAULT_MODEL);

const apiKey = process.env.FIREWORKS_API_KEY;
if (!apiKey) {
  console.error(
    'FIREWORKS_API_KEY is not set. Export it in your shell before running this script.',
  );
  process.exit(1);
}

/**
 * Minimal port of src/svg/stream.ts, used here so this script stays plain
 * JavaScript with no build step. It only needs to report when the first
 * complete element arrives.
 */
function createElementScanner() {
  let buffer = '';
  let started = false;
  let stopped = false;
  let count = 0;

  const allowed = new Set([
    'path',
    'circle',
    'ellipse',
    'rect',
    'polygon',
    'polyline',
    'line',
    'g',
  ]);

  function findTagEnd(input, start) {
    let quote = null;
    for (let i = start; i < input.length; i += 1) {
      const char = input[i];
      if (quote) {
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }
      if (char === '>') return i;
    }
    return -1;
  }

  function findStart() {
    const svgIndex = buffer.indexOf('<svg');
    const firstTag = /<(path|circle|ellipse|rect|polygon|polyline|line|g)\b/i.exec(
      buffer,
    );

    if (svgIndex < 0 && !firstTag) {
      const tail = buffer.slice(-12);
      const lastOpen = tail.lastIndexOf('<');
      buffer = lastOpen >= 0 ? tail.slice(lastOpen) : '';
      return false;
    }

    if (svgIndex >= 0 && (!firstTag || svgIndex <= firstTag.index)) {
      const end = findTagEnd(buffer, svgIndex);
      if (end < 0) return false;
      buffer = buffer.slice(end + 1);
    } else if (firstTag) {
      buffer = buffer.slice(firstTag.index);
    }

    started = true;
    return true;
  }

  function scan() {
    while (!stopped) {
      if (!started && !findStart()) return;

      buffer = buffer.replace(/^\s+/, '');
      if (!buffer) return;

      if (buffer.startsWith('</svg')) {
        stopped = true;
        buffer = '';
        return;
      }

      if (buffer.startsWith('<!--')) {
        const end = buffer.indexOf('-->');
        if (end < 0) return;
        buffer = buffer.slice(end + 3);
        continue;
      }

      if (buffer.startsWith('</g')) {
        const end = buffer.indexOf('>');
        if (end < 0) return;
        buffer = buffer.slice(end + 1);
        count += 1;
        continue;
      }

      if (
        buffer.startsWith('</') ||
        buffer.startsWith('<!') ||
        buffer.startsWith('<?')
      ) {
        const end = buffer.indexOf('>');
        if (end < 0) return;
        buffer = buffer.slice(end + 1);
        continue;
      }

      if (!buffer.startsWith('<')) {
        const next = buffer.indexOf('<');
        if (next < 0) {
          buffer = '';
          return;
        }
        buffer = buffer.slice(next);
        continue;
      }

      const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:_-]*)/.exec(buffer);
      if (!tagMatch) {
        if (buffer.length <= 1) return;
        buffer = buffer.slice(1);
        continue;
      }

      const end = findTagEnd(buffer, 0);
      if (end < 0) return;

      const tag = tagMatch[1].toLowerCase();
      buffer = buffer.slice(end + 1);

      if (tag === 'svg' || !allowed.has(tag)) continue;
      count += 1;
    }
  }

  return {
    push(chunk) {
      if (stopped) return;
      buffer += chunk;
      scan();
    },
    get count() {
      return count;
    },
  };
}

function extractSvg(text) {
  const start = text.indexOf('<svg');
  if (start < 0) return '';
  const end = text.indexOf('</svg>', start);
  return end < 0 ? text.slice(start) : text.slice(start, end + 6);
}

function validateSvg(text) {
  const reasons = [];
  const svg = extractSvg(text);

  if (!svg) {
    return { valid: false, reasons: ['no <svg> root'] };
  }

  const openTag = svg.match(/<svg\b[^>]*>/i);
  if (!openTag) reasons.push('missing svg open tag');
  else if (!/viewBox\s*=\s*["']\s*0\s+0\s+512\s+512\s*["']/i.test(openTag[0])) {
    reasons.push('wrong viewBox');
  }

  const shapes = svg.match(SHAPE_RE)?.length ?? 0;
  if (shapes < 3) reasons.push(`only ${shapes} shape elements`);

  for (const id of GROUP_IDS) {
    if (!new RegExp(`id\\s*=\\s*["']${id}["']`, 'i').test(svg)) {
      reasons.push(`missing #${id}`);
    }
  }

  const openGroups = (svg.match(/<g\b/gi) ?? []).length;
  const closeGroups = (svg.match(/<\/g\s*>/gi) ?? []).length;
  if (openGroups !== closeGroups) reasons.push('unbalanced <g> tags');

  if (!/<\/svg\s*>/i.test(svg)) reasons.push('missing </svg>');
  if (/<\s*(script|foreignObject|image|use)\b/i.test(svg)) {
    reasons.push('forbidden tag present');
  }

  return { valid: reasons.length === 0, reasons };
}

function shortModelName(model) {
  const last = model.split('/').filter(Boolean).pop() ?? 'model';
  return (
    last
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'model'
  );
}

function round(value) {
  return value === null ? null : Math.round(value);
}

const REDACT_RE = /fw_[A-Za-z0-9._-]+/g;
const ERROR_BODY_LIMIT = 200;

/**
 * Read a non-2xx response body and reduce it to a short, safe message. Any
 * `fw_...` token is redacted, and the result is truncated to 200 characters.
 */
async function readErrorMessage(response) {
  let body = '';
  try {
    body = await response.text();
  } catch {
    return '';
  }

  let message = '';
  try {
    const parsed = JSON.parse(body);
    const candidate =
      parsed?.error?.message ?? parsed?.message ?? parsed?.error ?? '';
    message =
      typeof candidate === 'string' ? candidate : JSON.stringify(candidate);
  } catch {
    message = body;
  }

  return message
    .replace(REDACT_RE, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, ERROR_BODY_LIMIT);
}

/** Reduce a model name to safe characters; null when nothing remains. */
function sanitizeModelName(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[^A-Za-z0-9._/:-]/g, '').slice(0, 120);
  return cleaned.length > 0 ? cleaned : null;
}

/** Look for a served-model name in upstream response headers. */
function modelFromHeaders(headers) {
  for (const name of ['x-model', 'x-fireworks-model', 'x-fireworks-served-model']) {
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

async function runPrompt(model, prompt, systemPrompt, options = {}) {
  const previousSvg = options.previousSvg ?? null;
  const messages = [{ role: 'system', content: systemPrompt }];
  if (previousSvg) messages.push({ role: 'assistant', content: previousSvg });
  messages.push({
    role: 'user',
    content: previousSvg ? `${prompt}\n\n${CONTINUATION_INSTRUCTION}` : prompt,
  });

  const started = performance.now();
  const scanner = createElementScanner();
  let text = '';
  let firstElementMs = null;
  let tokens = null;
  let servedModel = null;
  let finishReason = null;
  const reasoningEffort = getReasoningEffort();

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        stream: true,
        max_tokens: MAX_TOKENS,
        temperature: TEMPERATURE,
        ...(reasoningEffort !== null ? { reasoning_effort: reasoningEffort } : {}),
        messages,
      }),
    });

    servedModel = modelFromHeaders(response.headers);

    if (!response.ok) {
      const detail = await readErrorMessage(response);
      const error = detail
        ? `HTTP ${response.status}: ${detail}`
        : `HTTP ${response.status}`;
      return {
        prompt,
        servedModel,
        error,
        firstElementMs: null,
        totalMs: round(performance.now() - started),
        chars: 0,
        tokens: null,
        finishReason: null,
        valid: false,
        reasons: [error],
      };
    }

    if (!response.body) {
      return {
        prompt,
        servedModel,
        error: 'empty response body',
        firstElementMs: null,
        totalMs: round(performance.now() - started),
        chars: 0,
        tokens: null,
        finishReason: null,
        valid: false,
        reasons: ['empty response body'],
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let sseBuffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      sseBuffer += decoder.decode(value, { stream: true });

      let newline = sseBuffer.indexOf('\n');
      while (newline >= 0) {
        const line = sseBuffer.slice(0, newline).replace(/\r$/, '');
        sseBuffer = sseBuffer.slice(newline + 1);

        if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (data !== '[DONE]') {
            try {
              const event = JSON.parse(data);
              if (
                event.usage &&
                typeof event.usage.completion_tokens === 'number'
              ) {
                tokens = event.usage.completion_tokens;
              }
              const chunkFinish = event.choices?.[0]?.finish_reason;
              if (typeof chunkFinish === 'string' && chunkFinish.length > 0) {
                // Only the final SSE chunk carries finish_reason.
                finishReason = chunkFinish;
              }
              const streamedModel = sanitizeModelName(event.model);
              if (streamedModel) servedModel = streamedModel;
              const delta = event.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                text += delta;
                scanner.push(delta);
                if (firstElementMs === null && scanner.count > 0) {
                  firstElementMs = performance.now() - started;
                }
              }
            } catch {
              // Ignore malformed SSE events.
            }
          }
        }

        newline = sseBuffer.indexOf('\n');
      }
    }

    const validation = validateSvg(text);
    return {
      prompt,
      servedModel,
      firstElementMs: round(firstElementMs),
      totalMs: round(performance.now() - started),
      chars: text.length,
      tokens,
      finishReason,
      valid: validation.valid,
      reasons: validation.reasons,
      svg: extractSvg(text),
    };
  } catch (error) {
    return {
      prompt,
      servedModel,
      error: error instanceof Error ? error.message : String(error),
      firstElementMs: round(firstElementMs),
      totalMs: round(performance.now() - started),
      chars: text.length,
      tokens,
      finishReason,
      valid: false,
      reasons: [error instanceof Error ? error.message : String(error)],
      svg: extractSvg(text),
    };
  }
}

function printTable(results) {
  const rows = [];
  for (const entry of results) {
    for (const [index, run] of entry.runs.entries()) {
      rows.push({
        model: entry.short,
        n: index + 1,
        served: run.servedModel ?? '—',
        file: run.file ?? '',
        first: run.firstElementMs ?? '—',
        total: run.totalMs ?? '—',
        chars: run.chars ?? 0,
        tokens: run.tokens ?? '—',
        finish: run.finishReason ?? '—',
        valid: run.valid ? 'yes' : 'no',
        error: run.error ?? '',
      });
    }
  }

  const widths = {
    model: Math.max(5, ...rows.map((row) => String(row.model).length)),
    n: 2,
    served: Math.max(6, ...rows.map((row) => String(row.served).length)),
    first: 9,
    total: 9,
    chars: 7,
    tokens: 6,
    finish: 8,
    valid: 5,
  };

  const line = (cells) =>
    [
      String(cells.model).padEnd(widths.model),
      String(cells.n).padStart(widths.n),
      String(cells.served).padEnd(widths.served),
      String(cells.first).padStart(widths.first),
      String(cells.total).padStart(widths.total),
      String(cells.chars).padStart(widths.chars),
      String(cells.tokens).padStart(widths.tokens),
      String(cells.finish).padStart(widths.finish),
      String(cells.valid).padStart(widths.valid),
    ].join('  ');

  console.log(
    line({
      model: 'model',
      n: '#',
      served: 'served',
      first: 'first ms',
      total: 'total ms',
      chars: 'chars',
      tokens: 'tokens',
      finish: 'finish',
      valid: 'valid',
    }),
  );
  for (const row of rows) console.log(line(row));

  const failures = rows.filter((row) => row.error);
  if (failures.length > 0) {
    console.log('\nFailures:');
    for (const row of failures) {
      console.log(`${row.model} #${row.n} (${row.file}): ${row.error}`);
    }
  }

  // finish_reason "length" means the token budget ran out mid-SVG, usually
  // because reasoning_content ate it — call that out even when the SVG parses.
  const truncated = rows.filter((row) => row.finish === 'length');
  if (truncated.length > 0) {
    console.log('\nTruncated (finish_reason "length"):');
    for (const row of truncated) {
      console.log(`${row.model} #${row.n} (${row.file})`);
    }
  }
}

async function main() {
  const systemPrompt = (
    await readFile(join(root, 'prompts', 'system.md'), 'utf8')
  ).trim();

  const results = [];
  const usedNames = new Map();

  for (const model of models) {
    const baseName = shortModelName(model);
    const seen = usedNames.get(baseName) ?? 0;
    usedNames.set(baseName, seen + 1);
    const short = seen === 0 ? baseName : `${baseName}-${seen + 1}`;

    const modelDir = join(outputDir, short);
    await mkdir(modelDir, { recursive: true });

    const runs = [];

    const saveRun = async (run, fileBase) => {
      runs.push({ ...run, file: `${fileBase}.svg` });
      await writeFile(join(modelDir, `${fileBase}.svg`), run.svg || '', 'utf8');
    };

    const saveFollowUp = async (heroRun, fileBase) => {
      if (!heroRun.svg) return;
      const follow = await runPrompt(model, FOLLOW_UP_PROMPT, systemPrompt, {
        previousSvg: heroRun.svg,
      });
      await saveRun(follow, `${fileBase}-follow-up`);
    };

    for (const [index, prompt] of PROMPTS.entries()) {
      const run = await runPrompt(model, prompt, systemPrompt);
      const fileBase = String(index + 1);
      await saveRun(run, fileBase);
      if (followUp && index === 0) await saveFollowUp(run, fileBase);
    }

    for (let k = 1; k <= repeat; k += 1) {
      const run = await runPrompt(model, HERO_PROMPT, systemPrompt);
      const fileBase = `hero-repeat-${k}`;
      await saveRun(run, fileBase);
      if (followUp) await saveFollowUp(run, fileBase);
    }

    results.push({ model, short, runs });
  }

  const raw = results.map((entry) => ({
    model: entry.model,
    short: entry.short,
    runs: entry.runs.map(({ svg: _svg, ...rest }) => rest),
  }));

  await mkdir(outputDir, { recursive: true });
  await writeFile(
    join(outputDir, 'results.json'),
    `${JSON.stringify(raw, null, 2)}\n`,
    'utf8',
  );

  printTable(results);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
