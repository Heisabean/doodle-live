import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'src');

/** Regex lookbehind syntax: `(?<=...)` or `(?<!...)`. */
const LOOKBEHIND_MARKERS = ['(?<=', '(?<!'] as const;

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) files.push(...collectSourceFiles(path));
    else if (info.isFile()) files.push(path);
  }
  return files.sort();
}

/** Line numbers where regex lookbehind syntax appears, for a readable failure. */
function findLookbehind(source: string): number[] {
  const lines = source.split('\n');
  const hits: number[] = [];
  lines.forEach((line, index) => {
    if (LOOKBEHIND_MARKERS.some((marker) => line.includes(marker))) {
      hits.push(index + 1);
    }
  });
  return hits;
}

describe('source the page may load', () => {
  it('has no regex lookbehind', () => {
    const files = collectSourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(0);

    const offenders: string[] = [];
    for (const file of files) {
      const hits = findLookbehind(readFileSync(file, 'utf8'));
      if (hits.length > 0) {
        offenders.push(`${relative(root, file)}:${hits.join(',')}`);
      }
    }

    // Safari before 16.4 cannot parse lookbehind in page code, and part of
    // src/server is bundled for the page (the replay drawing).
    expect(offenders).toEqual([]);
  });

  it('catches lookbehind in regex literals and RegExp strings', () => {
    expect(findLookbehind("const re = /(?<=a)b/;")).toEqual([1]);
    expect(findLookbehind("new RegExp('(?<!x)y')")).toEqual([1]);
    expect(findLookbehind('const re = /(?:a)(?=b)/;')).toEqual([]);
  });
});
