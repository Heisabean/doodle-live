#!/usr/bin/env node
/**
 * Render an SVG file to a 512x512 PNG.
 *
 * Usage: node scripts/render-png.mjs in.svg out.png
 *
 * Prefers headless Google Chrome (accurate SVG rendering) via a temporary
 * HTML wrapper in the OS temp dir; falls back to ImageMagick `magick` when
 * Chrome is not available. No network access, no key involved.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const CHROME_PATH =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SIZE = 512;

const USAGE = 'Usage: node scripts/render-png.mjs in.svg out.png';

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

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function renderWithChrome(svgText, outPng) {
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: ${SIZE}px; height: ${SIZE}px; overflow: hidden; background: #ffffff; }
  svg { display: block; width: ${SIZE}px; height: ${SIZE}px; }
</style>
</head>
<body>
${svgText}
</body>
</html>
`;

  const htmlPath = join(tmpdir(), `doodle-render-${randomUUID()}.html`);
  await writeFile(htmlPath, html, 'utf8');

  try {
    await run(CHROME_PATH, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--screenshot=${outPng}`,
      `--window-size=${SIZE},${SIZE}`,
      '--default-background-color=FFFFFFFF',
      `file://${htmlPath}`,
    ]);
  } finally {
    await rm(htmlPath, { force: true });
  }
}

async function renderWithMagick(inSvg, outPng) {
  await run('magick', [
    inSvg,
    '-background',
    'white',
    '-resize',
    `${SIZE}x${SIZE}`,
    outPng,
  ]);
}

async function main() {
  const [inArg, outArg] = process.argv.slice(2);
  if (!inArg || !outArg || process.argv.length > 4) {
    console.error(USAGE);
    process.exit(1);
  }

  const inSvg = resolve(inArg);
  const outPng = resolve(outArg);

  if (!(await exists(inSvg))) {
    console.error(`Input not found: ${inSvg}`);
    process.exit(1);
  }

  const svgText = await readFile(inSvg, 'utf8');
  if (!svgText.includes('<svg')) {
    console.error(`Input does not look like an SVG file: ${inSvg}`);
    process.exit(1);
  }

  const outDir = dirname(outPng);
  await mkdir(outDir, { recursive: true });

  const chromeAvailable = await exists(CHROME_PATH);

  if (chromeAvailable) {
    try {
      await renderWithChrome(svgText, outPng);
    } catch (error) {
      console.error(`Chrome render failed: ${error.message}`);
      console.error('Falling back to ImageMagick.');
      await renderWithMagick(inSvg, outPng);
    }
  } else {
    await renderWithMagick(inSvg, outPng);
  }

  if (!(await exists(outPng))) {
    console.error(`Renderer reported success but no output at ${outPng}`);
    process.exit(1);
  }

  const { size } = await stat(outPng);
  console.log(`Wrote ${outPng} (${size} bytes, ${SIZE}x${SIZE})`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
