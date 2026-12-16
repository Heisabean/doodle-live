#!/usr/bin/env node
/**
 * Bundle src/server/draw.ts into one self-contained ES module, api/draw.js.
 *
 * The deployed file exports only the Web handlers GET and POST, has no
 * relative imports and no TypeScript, so Vercel runs it without compiling.
 *
 *   node scripts/build-api.mjs          write api/draw.js
 *   node scripts/build-api.mjs --check  fail when api/draw.js is out of date
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entryFile = join(root, 'src/server/draw.ts');
const outFile = join(root, 'api/draw.js');
const check = process.argv.includes('--check');

async function bundle(outDir) {
  const entryDir = await mkdtemp(join(tmpdir(), 'doodle-api-entry-'));
  try {
    const entryPath = join(entryDir, 'entry.mjs');
    await writeFile(
      entryPath,
      `export { GET, POST } from ${JSON.stringify(entryFile)};\n`,
      'utf8',
    );
    await build({
      root,
      configFile: false,
      logLevel: 'error',
      build: {
        outDir,
        emptyOutDir: false,
        minify: false,
        target: 'node20',
        lib: {
          entry: entryPath,
          formats: ['es'],
          fileName: () => 'draw.js',
        },
      },
    });
  } finally {
    await rm(entryDir, { recursive: true, force: true });
  }
  return readFile(join(outDir, 'draw.js'), 'utf8');
}

if (check) {
  const dir = await mkdtemp(join(tmpdir(), 'doodle-api-check-'));
  try {
    const fresh = await bundle(dir);
    if (!existsSync(outFile)) {
      console.error('api/draw.js is missing. Run npm run build:api.');
      process.exitCode = 1;
    } else {
      const current = await readFile(outFile, 'utf8');
      if (current !== fresh) {
        console.error('api/draw.js is out of date. Run npm run build:api.');
        process.exitCode = 1;
      } else {
        console.log('api/draw.js is up to date.');
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
} else {
  const bundled = await bundle(join(root, 'api'));
  // bundle() already wrote api/draw.js; read it back to confirm the path.
  const written = await readFile(outFile, 'utf8');
  if (written !== bundled) {
    await writeFile(outFile, bundled, 'utf8');
  }
  console.log(`wrote api/draw.js (${bundled.length} bytes)`);
}
