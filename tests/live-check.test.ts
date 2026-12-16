import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildPlan,
  parseArgs,
  shouldStopBeforeRequest,
} from '../scripts/live-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('live-check options', () => {
  it('defaults to a live run with a budget of 10 upstream calls', () => {
    expect(parseArgs([])).toEqual({
      dryRun: false,
      maxUpstream: 10,
      out: null,
      log: false,
      help: false,
    });
  });

  it('reads --dry-run, --max-upstream, --out and --log', () => {
    expect(
      parseArgs([
        '--dry-run',
        '--max-upstream',
        '7',
        '--out=docs/out',
        '--log',
      ]),
    ).toEqual({
      dryRun: true,
      maxUpstream: 7,
      out: 'docs/out',
      log: true,
      help: false,
    });
    expect(parseArgs(['--max-upstream=4', '--out', 'tmp/out'])).toEqual({
      dryRun: false,
      maxUpstream: 4,
      out: 'tmp/out',
      log: false,
      help: false,
    });
  });

  it('rejects bad budgets and unknown options', () => {
    expect(() => parseArgs(['--max-upstream', '0'])).toThrow();
    expect(() => parseArgs(['--max-upstream', 'ten'])).toThrow();
    expect(() => parseArgs(['--max-upstream'])).toThrow();
    expect(() => parseArgs(['--nope'])).toThrow();
  });
});

describe('live-check plan and budget', () => {
  it('plans 4 fresh poses then Smirk and Grumpy chained follow-ups', () => {
    const plan = buildPlan();
    expect(plan.map((item) => item.id)).toEqual([
      'fresh-1-sitting',
      'fresh-2-walking',
      'fresh-3-three-quarter',
      'fresh-4-umbrella',
      'followup-1-smirk',
      'followup-2-grumpy',
    ]);
    expect(plan.slice(0, 4).map((item) => item.pose)).toEqual([
      'sitting',
      'walking',
      'three-quarter',
      'umbrella',
    ]);
    expect(plan.slice(0, 4).every((item) => item.input === '우비 입은 심술쟁이 고양이')).toBe(true);
    expect(plan[4]?.previousFrom).toBe('fresh-1-sitting');
    expect(plan[5]?.previousFrom).toBe('followup-1-smirk');
  });

  it('stops before a request that could pass the upstream budget', () => {
    // Each request can use 2 upstream calls (the retry is the second one).
    expect(shouldStopBeforeRequest(0, 2)).toBe(false);
    expect(shouldStopBeforeRequest(1, 2)).toBe(true);
    expect(shouldStopBeforeRequest(8, 10)).toBe(false);
    expect(shouldStopBeforeRequest(9, 10)).toBe(true);
  });
});

describe('live-check --dry-run', () => {
  it('runs all 6 requests as forced replays without a key', () => {
    const outDir = mkdtempSync(join(tmpdir(), 'doodle-live-check-test-'));
    try {
      const result = spawnSync(
        process.execPath,
        [
          'scripts/live-check.mjs',
          '--dry-run',
          '--max-upstream',
          '2',
          '--out',
          outDir,
        ],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            ...process.env,
            FIREWORKS_API_KEY: '',
            CHROME_PATH: join(outDir, 'no-such-chrome'),
          },
        },
      );

      expect(result.status, result.stderr).toBe(0);
      const files = readdirSync(outDir).sort();
      expect(files.filter((file) => file.endsWith('.svg'))).toHaveLength(6);
      expect(files).toContain('summary.md');

      const summary = readFileSync(join(outDir, 'summary.md'), 'utf8');
      expect(summary).toContain('Mode: dry-run (forced replay, no API call)');
      expect(summary).toContain('Upstream Fireworks calls: 0 (max 2)');
      expect(summary).toContain('yes (forced) face=smirk');
      expect(summary).toContain('yes (forced) face=grumpy');
      expect(summary).toContain('contact.png skipped');
      expect(summary).not.toContain('FIREWORKS_API_KEY=');
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
