#!/usr/bin/env node
/**
 * Verify that the line boil survives into the exported PNG sprite sheet.
 *
 * 1. Builds the app (vite build).
 * 2. Serves dist/ with `vite preview` on a free port.
 * 3. Launches headless Google Chrome at /?selftest=1 (no network, no API) and
 *    dumps the DOM. The page runs the real exportSpriteSheet() path (SVG
 *    filters with a JavaScript canvas-bake fallback), reports which path was
 *    used and probes both paths, measures the pixel difference between tiles
 *    0/1, 1/2, 0/2 and writes JSON (including the PNG data URL) into
 *    <pre id="selftest-result">.
 * 4. Writes docs/sprite-sheet-hero.png and docs/boil-verification.md.
 * 5. Exits non-zero if any tile is empty or any pair differs in fewer than
 *    0.5% of the character pixels.
 *
 * Node 22 ESM, no dependencies beyond Node itself. No API key involved.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME_PATH =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MIN_DIFF_PCT = 0.5;

const scriptDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(scriptDir, '..');
const docsDir = join(projectRoot, 'docs');
const pngOut = join(docsDir, 'sprite-sheet-hero.png');
const mdOut = join(docsDir, 'boil-verification.md');

class VerifyError extends Error {}

function fail(message) {
  throw new VerifyError(message);
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function decodeEntities(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Preview server did not respond at ${url}`);
}

function runChrome(url) {
  return new Promise((resolveRun, reject) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--dump-dom',
      '--virtual-time-budget=15000',
      '--no-first-run',
      '--no-default-browser-check',
      url,
    ];
    const child = spawn(CHROME_PATH, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolveRun(stdout);
      else reject(new Error(`Chrome exited with code ${code}: ${stderr.trim().slice(0, 400)}`));
    });
  });
}

async function main() {
  if (!existsSync(CHROME_PATH)) {
    fail(
      `Google Chrome not found at ${CHROME_PATH}. Install Chrome or set up a compatible browser; cannot verify the boil rasterization.`,
    );
  }

  console.log('Building app (npm run build)…');
  const build = spawnSync('npm', ['run', 'build'], {
    cwd: projectRoot,
    stdio: 'inherit',
  });
  if (build.status !== 0) fail('npm run build failed.');

  const port = await freePort();
  const previewBin = join(projectRoot, 'node_modules', '.bin', 'vite');
  const preview = spawn(
    previewBin,
    ['preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
    { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let previewLog = '';
  preview.stdout.on('data', (chunk) => {
    previewLog += chunk;
  });
  preview.stderr.on('data', (chunk) => {
    previewLog += chunk;
  });

  try {
    const base = `http://127.0.0.1:${port}/`;
    await waitForServer(base);
    const url = `${base}?selftest=1`;
    console.log(`Running headless Chrome selftest at ${url}…`);

    // Headless --dump-dom can occasionally snapshot before the async canvas
    // export finishes; retry a couple of times before giving up.
    let dom = '';
    let match = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      dom = await runChrome(url);
      match = /<pre id="selftest-result">([\s\S]*?)<\/pre>/.exec(dom);
      if (match) break;
      console.log(`  selftest did not finish on attempt ${attempt}; retrying…`);
    }
    if (!match) {
      const pending = dom.includes('selftest-pending');
      fail(
        pending
          ? 'Selftest did not finish before Chrome dumped the DOM.'
          : 'Could not find #selftest-result in the dumped DOM.',
      );
    }

    let result;
    try {
      result = JSON.parse(decodeEntities(match[1]));
    } catch (error) {
      fail(`Could not parse selftest JSON: ${error.message}`);
    }

    if (!result.ok && result.error) {
      fail(`Selftest error: ${result.error}`);
    }
    if (typeof result.pngDataUrl !== 'string' || !result.pngDataUrl.startsWith('data:image/png;base64,')) {
      fail('Selftest did not return a PNG data URL.');
    }

    await mkdir(docsDir, { recursive: true });
    const pngBase64 = result.pngDataUrl.slice('data:image/png;base64,'.length);
    const pngBytes = Buffer.from(pngBase64, 'base64');
    await writeFile(pngOut, pngBytes);
    const { size } = await stat(pngOut);

    const pairs = result.pairs ?? [];
    const tiles = result.tilesNonTransparent ?? [];
    const exportPath = result.path;
    const pathResults = result.paths ?? {};
    const failures = [];
    if (exportPath !== 'svg' && exportPath !== 'canvas') {
      failures.push(`selftest did not report which export path was used (got ${JSON.stringify(exportPath)})`);
    }
    if (tiles.length !== 3 || tiles.some((count) => count <= 0)) {
      failures.push(`empty tile: non-transparent pixels = ${JSON.stringify(tiles)}`);
    }
    for (const pair of pairs) {
      if (!(pair.diffPct >= MIN_DIFF_PCT)) {
        failures.push(
          `pair ${pair.pair} differs in only ${pair.diffPct}% of character pixels (< ${MIN_DIFF_PCT}%)`,
        );
      }
    }
    if (pathResults.canvas && !pathResults.canvas.ok) {
      failures.push(
        `canvas boil fallback failed: ${pathResults.canvas.error ?? 'pixel check did not pass'}`,
      );
    }

    const pathLabel = (path) =>
      path === 'svg'
        ? '`svg` (SVG feTurbulence + feDisplacementMap filters)'
        : '`canvas` (JavaScript boil baked on canvas)';

    const lines = [];
    lines.push('# Line boil verification');
    lines.push('');
    lines.push(
      `Generated by \`scripts/verify-boil.mjs\` on ${new Date().toISOString()} with headless Google Chrome (--headless=new) on macOS.`,
    );
    lines.push('');
    lines.push(
      'The page ran in `?selftest=1` mode (no network, no API): it loaded `src/examples/hero-cat.svg`, built the 3 boil frames with `feTurbulence` seeds ' +
        `${JSON.stringify(result.seeds)} (baseFrequency/numOctaves/scale defaults in src/boil/frames.ts), composed the 1536x512 sprite sheet, exported it through the real \`exportSpriteSheet()\` path, and compared the exported PNG tiles pixel by pixel (threshold: max RGBA channel delta > ${result.threshold}).`,
    );
    lines.push('');
    lines.push(`- PNG: \`docs/sprite-sheet-hero.png\` (${result.width}x${result.height}, ${size} bytes)`);
    lines.push(`- Export path used: ${pathLabel(exportPath)}`);
    lines.push(`- Non-transparent pixels per tile (512x512): ${tiles.join(' / ')}`);
    lines.push(`- Pass threshold: each pair must differ in at least ${MIN_DIFF_PCT}% of character pixels`);
    lines.push('');
    lines.push('| Pair | Differing pixels | Character pixels (union) | Diff % | Pass |');
    lines.push('| --- | ---: | ---: | ---: | --- |');
    for (const pair of pairs) {
      lines.push(
        `| ${pair.pair} | ${pair.diffPixels} | ${pair.unionNonTransparent} | ${pair.diffPct}% | ${pair.pass ? 'yes' : 'NO'} |`,
      );
    }
    lines.push('');
    lines.push('## Export paths probed by `?selftest=1`');
    lines.push('');
    lines.push('The exporter checks the PNG pixels after drawing the sheet on canvas. Every tile must be non-empty and every pair of tiles must differ. If SVG filters were ignored, the image could not be decoded, or the canvas is unreadable, the boil is baked in JavaScript on canvas (seeded value-noise displacement).');
    lines.push('');
    lines.push('| Path | Result | Detail |');
    lines.push('| --- | --- | --- |');
    for (const path of ['svg', 'canvas']) {
      const probe = pathResults[path];
      if (!probe) {
        lines.push(`| ${pathLabel(path)} | not reported | — |`);
        continue;
      }
      const detail = probe.ok
        ? `diffs ${(probe.pairs ?? []).map((pair) => `${pair.pair}: ${pair.diffPct}%`).join(', ')}`
        : probe.error ?? 'pixel check did not pass';
      lines.push(`| ${pathLabel(path)} | ${probe.ok ? 'PASS' : 'not usable in this browser'} | ${detail} |`);
    }
    lines.push('');
    lines.push(`Result: ${failures.length === 0 ? `PASS — the boil is visible in the exported PNG (path: ${exportPath}).` : `FAIL — ${failures.join('; ')}`}`);
    lines.push('');
    lines.push('## Known risk');
    lines.push('');
    lines.push(
      'Only Chrome was verified. Canvas rasterization of SVG filters (feTurbulence + feDisplacementMap) can differ in Safari and Firefox. The page now checks the exported pixels and bakes the boil on canvas when the filters are ignored or the image/canvas path fails, and falls back from `blob:` to `data:` SVG URLs; Safari and Firefox still need a real browser run of `/?selftest=1` to confirm which path they take.',
    );
    lines.push('');
    await writeFile(mdOut, lines.join('\n'), 'utf8');

    console.log(`Wrote ${pngOut} (${size} bytes)`);
    console.log(`Wrote ${mdOut}`);
    for (const pair of pairs) {
      console.log(
        `  tile ${pair.pair}: ${pair.diffPixels}/${pair.unionNonTransparent} px differ (${pair.diffPct}%) ${pair.pass ? 'PASS' : 'FAIL'}`,
      );
    }
    console.log(`  non-transparent pixels per tile: ${tiles.join(' / ')}`);
    console.log(`  export path used: ${exportPath}`);

    if (failures.length > 0) fail(failures.join('; '));
    console.log('verify-boil: PASS');
  } finally {
    preview.kill('SIGTERM');
    await new Promise((resolveExit) => {
      if (preview.exitCode !== null) {
        resolveExit();
        return;
      }
      const timer = setTimeout(() => {
        preview.kill('SIGKILL');
        resolveExit();
      }, 1500);
      preview.once('exit', () => {
        clearTimeout(timer);
        resolveExit();
      });
    });
    if (previewLog && process.env.VERIFY_BOIL_DEBUG) console.error(previewLog);
  }
}

main().catch((error) => {
  console.error(
    `verify-boil: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
