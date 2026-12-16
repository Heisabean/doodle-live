#!/usr/bin/env node
/**
 * Render offline contact sheets for the character rig (no network, no key):
 *
 *   docs/pose-rigs.png       8 per-pose sketches (one per pose, grumpy face)
 *   docs/expression-rigs.png the 5 expression recipes applied to the hero face
 *   docs/followup-dec16.png  the Dec 16 live drawing with Smirk and Grumpy
 *                            placed on its own face (when the sample exists)
 *
 * The sketches and recipes come from src/server/rig.ts via Vite's SSR loader,
 * and the sheets are screenshotted with local headless Chrome.
 *
 * Usage: node scripts/pose-sheet.mjs
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsDir = join(root, 'docs');
const CHROME_PATH =
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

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
      else
        reject(
          new Error(
            `${command} exited with code ${code}: ${stderr.trim().slice(0, 300)}`,
          ),
        );
    });
  });
}

async function renderSheet(tiles, columns, tileSize, outPath) {
  const rows = Math.ceil(tiles.length / columns);
  const width = columns * tileSize;
  const height = rows * (tileSize + 28);
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; font-family: -apple-system, sans-serif; }
  .grid { display: grid; grid-template-columns: repeat(${columns}, ${tileSize}px); }
  .cell { width: ${tileSize}px; height: ${tileSize + 28}px; box-sizing: border-box; padding: 4px; }
  .cell svg { display: block; width: ${tileSize - 8}px; height: ${tileSize - 8}px; background: #fbfbf8; border-radius: 6px; }
  .label { font-size: 13px; text-align: center; padding-top: 3px; color: #222; }
</style>
</head>
<body>
<div class="grid">
${tiles
  .map(
    (tile) =>
      `<div class="cell">${tile.svg}<div class="label">${tile.label}</div></div>`,
  )
  .join('\n')}
</div>
</body>
</html>`;

  const htmlPath = join(tmpdir(), `doodle-pose-sheet-${randomUUID()}.html`);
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
  const { size } = await stat(outPath);
  console.log(`Wrote ${outPath} (${size} bytes)`);
}

async function main() {
  if (!(await exists(CHROME_PATH))) {
    console.error(`Chrome not found at ${CHROME_PATH}`);
    process.exit(1);
  }
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true },
  });
  try {
    const rig = await server.ssrLoadModule('/src/server/rig.ts');
    const hero = await server.ssrLoadModule('/src/examples/hero-cat.ts');
    const noJitter = () => 0.5;

    const poseTiles = Object.keys(rig.POSE_SKETCHES).map((key) => ({
      label: key,
      svg: rig.buildPoseSketch(key, 'grumpy', noJitter),
    }));
    await renderSheet(poseTiles, 4, 280, join(docsDir, 'pose-rigs.png'));

    const expressionTiles = rig.EXPRESSIONS.map((key) => ({
      label: key,
      svg: rig.applyExpression(hero.HERO_CAT_SVG, key) ?? hero.HERO_CAT_SVG,
    }));
    await renderSheet(
      expressionTiles,
      5,
      260,
      join(docsDir, 'expression-rigs.png'),
    );

    const samplePath = join(docsDir, 'live-test', 'dec16', 'first-1.svg');
    if (await exists(samplePath)) {
      const sample = (await readFile(samplePath, 'utf8')).trim();
      if (rig.findFace(sample)) {
        const tiles = [
          { label: 'Dec 16 live drawing', svg: sample },
          {
            label: 'Smirk on its face',
            svg: rig.applyExpression(sample, 'smirk') ?? sample,
          },
          {
            label: 'Grumpy on its face',
            svg: rig.applyExpression(sample, 'grumpy') ?? sample,
          },
        ];
        await renderSheet(
          tiles,
          3,
          300,
          join(docsDir, 'followup-dec16.png'),
        );
      } else {
        console.log('Skipped follow-up sheet: sample has no findable face.');
      }
    } else {
      console.log('Skipped follow-up sheet: docs/live-test/dec16/first-1.svg missing.');
    }
  } finally {
    await server.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
