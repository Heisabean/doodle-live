#!/usr/bin/env node
/**
 * Final live check through the deployed function bundle (api/draw.js POST).
 *
 * Runs 6 requests in order:
 *   1-4. fresh draws of "우비 입은 심술쟁이 고양이" with poses
 *        sitting, walking, three-quarter, umbrella
 *   5.   Smirk on the sitting result
 *   6.   Grumpy on the smirking result
 *
 * For every request it writes the SVG, and at the end it writes summary.md
 * (served model, attempts, first-byte/total ms, element count) and contact.png
 * (each fresh draw beside its pose sketch, rendered with local headless Chrome).
 *
 * Options:
 *   --dry-run            forced replay (x-doodle-replay: 1), no API call
 *   --max-upstream <n>   default 10; stop before a request that could pass it
 *                        (a request counts as up to 2 upstream calls: a retry
 *                        is the second one)
 *   --out <dir>          default docs/live-test/<date>-live-check
 *   --log                append the call count and purposes to NEXUS_LOG.md
 *
 * The key is read from FIREWORKS_API_KEY only (by the handler itself). It is
 * never printed and request headers are never written to disk.
 *
 * Usage: node scripts/live-check.mjs [--dry-run] [--max-upstream 10] [--out DIR] [--log]
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFile,
  mkdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_PATH =
  process.env.CHROME_PATH ||
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const PROMPT = '우비 입은 심술쟁이 고양이';
const FRESH_POSES = ['sitting', 'walking', 'three-quarter', 'umbrella'];
const SMIRK_INPUT = 'same character, now smirking';
const GRUMPY_INPUT = 'same character, now grumpy';
const DEFAULT_MAX_UPSTREAM = 10;
const SHAPE_RE = /<(path|circle|ellipse|rect|polygon|polyline|line)\b/g;

const USAGE = [
  'Usage: node scripts/live-check.mjs [options]',
  '',
  'Options:',
  '  --dry-run            forced replay (x-doodle-replay: 1), no API call',
  `  --max-upstream <n>   stop before a request that could pass n (default ${DEFAULT_MAX_UPSTREAM})`,
  '  --out <dir>          output directory (default docs/live-test/<date>-live-check)',
  '  --log                append call count and purposes to NEXUS_LOG.md',
  '  --help               show this message',
].join('\n');

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseArgs(argv) {
  const options = {
    dryRun: false,
    maxUpstream: DEFAULT_MAX_UPSTREAM,
    out: null,
    log: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (arg === '--log') {
      options.log = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }

    let value = null;
    if (arg === '--max-upstream') {
      value = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--max-upstream=')) {
      value = arg.slice('--max-upstream='.length);
    } else if (arg === '--out') {
      value = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--out=')) {
      value = arg.slice('--out='.length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }

    if (value === undefined || value === null || value === '') {
      throw new Error(`Option ${arg.split('=')[0]} needs a value.`);
    }

    if (arg === '--max-upstream' || arg.startsWith('--max-upstream=')) {
      if (!/^\d+$/.test(value) || Number(value) < 1) {
        throw new Error(
          `--max-upstream needs a positive integer (got "${value}").`,
        );
      }
      options.maxUpstream = Number(value);
    } else if (value.trim() === '') {
      throw new Error('--out needs a directory path.');
    } else {
      options.out = value;
    }
  }

  return options;
}

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

function run(command, args) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolveRun();
      else {
        reject(
          new Error(
            `${command} exited with code ${code}: ${stderr.trim().slice(0, 300)}`,
          ),
        );
      }
    });
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function renderContactSheet(rows, outPath) {
  const tileSize = 300;
  const labelHeight = 28;
  const columns = 2;
  const width = columns * tileSize;
  const height = rows.length * (tileSize + labelHeight);
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; font-family: -apple-system, sans-serif; }
  .grid { display: grid; grid-template-columns: repeat(${columns}, ${tileSize}px); }
  .cell { width: ${tileSize}px; height: ${tileSize + labelHeight}px; box-sizing: border-box; padding: 4px; }
  .cell svg { display: block; width: ${tileSize - 8}px; height: ${tileSize - 8}px; background: #fbfbf8; border-radius: 6px; }
  .label { font-size: 13px; text-align: center; padding-top: 3px; color: #222; }
</style>
</head>
<body>
<div class="grid">
${rows
  .map(
    (row) =>
      `<div class="cell">${row[0].svg}<div class="label">${escapeHtml(row[0].label)}</div></div>\n` +
      `<div class="cell">${row[1].svg}<div class="label">${escapeHtml(row[1].label)}</div></div>`,
  )
  .join('\n')}
</div>
</body>
</html>`;

  const htmlPath = join(tmpdir(), `doodle-live-check-${randomUUID()}.html`);
  await writeFile(htmlPath, html, 'utf8');
  try {
    await run(CHROME_PATH, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--screenshot=${outPath}`,
      `--window-size=${width},${height}`,
      '--default-background-color=FFFFFFFF',
      `file://${htmlPath}`,
    ]);
  } finally {
    await rm(htmlPath, { force: true });
  }
}

export function buildPlan() {
  const plan = FRESH_POSES.map((pose, index) => ({
    id: `fresh-${index + 1}-${pose}`,
    kind: 'fresh',
    purpose: `fresh ${pose}`,
    input: PROMPT,
    pose,
    previousFrom: null,
  }));
  plan.push(
    {
      id: 'followup-1-smirk',
      kind: 'followup',
      purpose: 'smirk on sitting',
      input: SMIRK_INPUT,
      pose: null,
      previousFrom: 'fresh-1-sitting',
    },
    {
      id: 'followup-2-grumpy',
      kind: 'followup',
      purpose: 'grumpy on smirk',
      input: GRUMPY_INPUT,
      pose: null,
      previousFrom: 'followup-1-smirk',
    },
  );
  return plan;
}

/**
 * A request can use up to 2 upstream calls (one retry). Stop before starting
 * one that could pass the budget.
 */
export function shouldStopBeforeRequest(upstreamCalls, maxUpstream) {
  return upstreamCalls + 2 > maxUpstream;
}

function formatMs(value) {
  return value === null || value === undefined ? '—' : String(Math.round(value));
}

function summaryTable(results) {
  const lines = [
    '| # | Request | Pose | Status | Served model | Attempts | First byte (ms) | Total (ms) | Elements | Replay |',
    '| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |',
  ];
  results.forEach((result, index) => {
    const replay = result.replay
      ? `yes (${result.replayReason || 'unknown'})${result.replayFace ? ` face=${result.replayFace}` : ''}`
      : '—';
    lines.push(
      `| ${index + 1} | ${result.id} | ${result.pose || '—'} | ${result.status}${result.note ? `: ${result.note}` : ''} | ${result.servedModel || '—'} | ${result.attempts || '—'} | ${formatMs(result.firstByteMs)} | ${formatMs(result.totalMs)} | ${result.elementCount ?? '—'} | ${replay} |`,
    );
  });
  return lines.join('\n');
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    process.exit(1);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const date = localDate();
  const outDir = options.out
    ? resolve(process.cwd(), options.out)
    : join(root, 'docs', 'live-test', `${date}-live-check`);

  // The handler reads the key from process.env itself; this script only
  // checks that it exists and never prints or stores it.
  if (!options.dryRun && !process.env.FIREWORKS_API_KEY?.trim()) {
    console.error(
      'FIREWORKS_API_KEY is not set. Export it in your shell before running the live check (or use --dry-run).',
    );
    process.exit(1);
  }

  if (options.dryRun) {
    if (process.env.DRAW_REPLAY_DELAY_MS === undefined) {
      process.env.DRAW_REPLAY_DELAY_MS = '0';
    }
  } else {
    // A leftover DRAW_REPLAY=1 from local testing would turn the live check
    // into a replay run; live mode asks the handler for live drawings.
    delete process.env.DRAW_REPLAY;
  }

  await mkdir(outDir, { recursive: true });

  const functionPath = join(root, 'api', 'draw.js');
  if (!(await exists(functionPath))) {
    console.error('api/draw.js is missing. Run npm run build:api first.');
    process.exit(1);
  }
  const mod = await import(pathToFileURL(functionPath).href);
  if (typeof mod.POST !== 'function') {
    console.error('api/draw.js does not export POST.');
    process.exit(1);
  }

  // Count every upstream fetch the handler makes (a retry counts as a second
  // call), so --max-upstream stops before a request that could pass it.
  let upstreamCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...args) => {
    upstreamCalls += 1;
    return realFetch(...args);
  };

  const plan = buildPlan();
  const results = [];
  const saved = new Map();
  let stoppedByLimit = false;

  try {
    for (const item of plan) {
      const base = {
        id: item.id,
        kind: item.kind,
        purpose: item.purpose,
        input: item.input,
        pose: item.pose,
        servedModel: null,
        attempts: null,
        firstByteMs: null,
        totalMs: null,
        elementCount: null,
        replay: null,
        replayReason: null,
        replayFace: null,
        callsUsed: 0,
        svg: null,
        status: 'skipped',
        note: '',
      };

      if (
        !options.dryRun &&
        shouldStopBeforeRequest(upstreamCalls, options.maxUpstream)
      ) {
        base.note = `max upstream calls (${upstreamCalls} of ${options.maxUpstream} used)`;
        results.push(base);
        stoppedByLimit = true;
        continue;
      }
      if (stoppedByLimit) {
        base.note = 'not run after max upstream stop';
        results.push(base);
        continue;
      }

      let previousSvg = null;
      if (item.previousFrom) {
        previousSvg = saved.get(item.previousFrom) ?? null;
        if (!previousSvg) {
          base.note = `no complete drawing from ${item.previousFrom}`;
          results.push(base);
          continue;
        }
      }

      const body = item.previousFrom
        ? { input: item.input, previousSvg }
        : { input: item.input, pose: item.pose };
      const headers = { 'content-type': 'application/json' };
      if (options.dryRun) headers['x-doodle-replay'] = '1';

      const callsBefore = upstreamCalls;
      const started = performance.now();
      let response;
      try {
        response = await mod.POST(
          new Request('http://localhost/api/draw', {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
          }),
        );
      } catch (error) {
        base.status = 'error';
        base.note = error instanceof Error ? error.message : String(error);
        base.totalMs = performance.now() - started;
        base.callsUsed = upstreamCalls - callsBefore;
        results.push(base);
        continue;
      }

      let text = '';
      try {
        if (response.body) {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          const chunks = [];
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (base.firstByteMs === null) {
              base.firstByteMs = performance.now() - started;
            }
            chunks.push(decoder.decode(value, { stream: true }));
          }
          chunks.push(decoder.decode());
          text = chunks.join('');
        } else {
          text = await response.text();
        }
      } catch (error) {
        base.status = 'error';
        base.note = `stream failed: ${error instanceof Error ? error.message : String(error)}`;
      }
      base.totalMs = performance.now() - started;
      base.callsUsed = upstreamCalls - callsBefore;

      base.servedModel = response.headers.get('x-doodle-model');
      base.attempts = response.headers.get('x-doodle-attempts');
      base.replay = response.headers.get('x-doodle-replay');
      base.replayReason = response.headers.get('x-doodle-replay-reason');
      base.replayFace = response.headers.get('x-doodle-replay-face');

      if (response.status !== 200) {
        base.status = 'error';
        base.note = `HTTP ${response.status}${text ? `: ${text.slice(0, 160)}` : ''}`;
        results.push(base);
        continue;
      }

      base.elementCount = (text.match(SHAPE_RE) ?? []).length;
      const complete = text.trimStart().startsWith('<svg') && text.includes('</svg>');
      if (complete) {
        base.status = 'complete';
        base.svg = text;
        saved.set(item.id, text);
        await writeFile(join(outDir, `${item.id}.svg`), text, 'utf8');
      } else if (base.status !== 'error') {
        base.status = 'incomplete';
        base.note = 'stream ended before </svg>';
        if (text) {
          await writeFile(
            join(outDir, `${item.id}.partial.txt`),
            text,
            'utf8',
          );
        }
      }
      results.push(base);
    }
  } finally {
    globalThis.fetch = realFetch;
  }

  // Contact sheet: each fresh draw beside the pose sketch the handler sent.
  let contactNote = '';
  const freshResults = results.filter(
    (result) => result.kind === 'fresh' && result.svg,
  );
  if (freshResults.length > 0) {
    if (!(await exists(CHROME_PATH))) {
      contactNote = `contact.png skipped: Chrome not found at ${CHROME_PATH}`;
    } else {
      let server;
      try {
        server = await createServer({
          root,
          configFile: false,
          logLevel: 'error',
          appType: 'custom',
          server: { middlewareMode: true },
        });
        const rig = await server.ssrLoadModule('/src/server/rig.ts');
        const rows = freshResults.map((result) => {
          const sketch = rig.buildPoseSketch(
            result.pose,
            'grumpy',
            () => 0.5,
          );
          const replayLabel = result.replay ? ' (replay)' : '';
          return [
            { label: `${result.pose} pose sketch`, svg: sketch },
            {
              label: `${result.pose} live draw${replayLabel}`,
              svg: result.svg,
            },
          ];
        });
        const contactPath = join(outDir, 'contact.png');
        await renderContactSheet(rows, contactPath);
        const { size } = await stat(contactPath);
        contactNote = `contact.png written (${size} bytes)`;
      } catch (error) {
        contactNote = `contact.png failed: ${error instanceof Error ? error.message : String(error)}`;
      } finally {
        if (server) await server.close();
      }
    }
  } else {
    contactNote = 'contact.png skipped: no complete fresh draw';
  }

  const totalCalls = upstreamCalls;
  const modeLabel = options.dryRun
    ? 'dry-run (forced replay, no API call)'
    : 'live through api/draw.js POST';
  const summary = [
    `# Live check — ${date}`,
    '',
    `- Mode: ${modeLabel}`,
    `- Prompt: ${PROMPT}`,
    `- Upstream Fireworks calls: ${totalCalls} (max ${options.maxUpstream})`,
    `- Output directory: \`${relative(root, outDir) || '.'}\``,
    `- ${contactNote}`,
    '',
    summaryTable(results),
    '',
    '## Saved files',
    '',
    ...results
      .filter((result) => result.svg)
      .map((result) => `- \`${result.id}.svg\` (${result.elementCount} elements)`),
    ...(contactNote.startsWith('contact.png written') ? ['- `contact.png`'] : []),
    '',
    '## Notes',
    '',
    '- Every request went through the built `api/draw.js` `POST` handler.',
    '- The key was read from `FIREWORKS_API_KEY` only and never printed.',
    '- `x-doodle-attempts` counts upstream attempts (a retry is 2).',
    '',
  ].join('\n');
  await writeFile(join(outDir, 'summary.md'), summary, 'utf8');

  if (options.log) {
    const purposes = results
      .map((result) => {
        if (result.status === 'skipped') {
          return `${result.purpose} (not run: ${result.note})`;
        }
        const replay = result.replay ? `, replay ${result.replayReason || 'yes'}` : '';
        return `${result.purpose} (${result.callsUsed} call${result.callsUsed === 1 ? '' : 's'}${replay})`;
      })
      .join('; ');
    const entry = [
      `## ${date} — live check (scripts/live-check.mjs)`,
      '',
      `- Mode: ${modeLabel}`,
      `- Upstream Fireworks calls: ${totalCalls} (max ${options.maxUpstream})`,
      `- Purposes: ${purposes}`,
      `- Output: \`${relative(root, outDir) || '.'}\``,
      '',
    ].join('\n');
    await appendFile(join(root, 'NEXUS_LOG.md'), `\n${entry}\n`, 'utf8');
  }

  console.log(summary);
  console.log(`Wrote ${outDir}`);

  const allOk = results.every(
    (result) =>
      result.status === 'complete' &&
      (options.dryRun ? result.replay === '1' : !result.replay),
  );
  if (!allOk) process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
