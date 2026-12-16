import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

type VercelConfig = {
  framework?: string;
  buildCommand?: string;
  outputDirectory?: string;
  functions?: Record<string, { maxDuration?: number; supportsCancellation?: boolean }>;
  headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  rewrites?: unknown;
  redirects?: unknown;
};

function readConfig(): VercelConfig {
  return JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as VercelConfig;
}

function allHeaders(config: VercelConfig): Map<string, string> {
  const map = new Map<string, string>();
  for (const group of config.headers ?? []) {
    for (const header of group.headers) {
      map.set(header.key.toLowerCase(), header.value);
    }
  }
  return map;
}

type FunctionModule = {
  GET?: (request: Request) => Promise<Response>;
  POST?: (request: Request) => Promise<Response>;
  default?: unknown;
};

async function loadFunction(): Promise<FunctionModule> {
  const url = pathToFileURL(join(root, 'api/draw.js')).href;
  return (await import(/* @vite-ignore */ `${url}?t=${Date.now()}`)) as FunctionModule;
}

function sseResponse(content: string): Response {
  const body =
    `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` +
    'data: [DONE]\n\n';
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

beforeEach(() => {
  process.env = { ...originalEnv };
  delete process.env.FIREWORKS_API_KEY;
  process.env.DRAW_REPLAY_DELAY_MS = '0';
});

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

describe('vercel.json', () => {
  it('builds the Vite app into dist', () => {
    const config = readConfig();
    expect(config.framework).toBe('vite');
    expect(config.outputDirectory).toBe('dist');
  });

  it('configures exactly the functions that exist under api/', () => {
    const config = readConfig();
    const files = readdirSync(join(root, 'api')).sort();
    const configured = Object.keys(config.functions ?? {}).sort();
    expect(configured).toEqual(files.map((file) => `api/${file}`));
    expect(configured).toEqual(['api/draw.js']);
  });

  it('gives the function more time than its own hard cap and enables cancellation', () => {
    const config = readConfig();
    const fn = config.functions?.['api/draw.js'];
    expect(fn?.maxDuration).toBe(30);
    // Handler's own total cap (DRAW_MAX_TOTAL_MS default) is 20 s.
    expect(fn?.maxDuration as number).toBeGreaterThan(20);
    expect(fn?.supportsCancellation).toBe(true);
  });

  it('does not rewrite /api away and keeps the export paths allowed by the CSP', () => {
    const config = readConfig();
    expect(config.rewrites).toBeUndefined();
    expect(config.redirects).toBeUndefined();
    const headers = allHeaders(config);
    const csp = headers.get('content-security-policy');
    expect(csp).toBeTruthy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    // PNG export loads SVG images from blob: or data: URLs.
    expect(csp).toMatch(/img-src[^;]*blob:/);
    expect(csp).toMatch(/img-src[^;]*data:/);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });
});

describe('api/draw.js (the deployed function)', () => {
  it('is a fresh build of src/server/draw.ts', () => {
    expect(() =>
      execFileSync(process.execPath, ['scripts/build-api.mjs', '--check'], {
        cwd: root,
        stdio: 'pipe',
      }),
    ).not.toThrow();
  });

  it('is one self-contained ES module with no TypeScript or relative imports', () => {
    const source = readFileSync(join(root, 'api/draw.js'), 'utf8');
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\brequire\s*\(/);
    expect(source).not.toMatch(/\bfrom\s+['"]\.\.?\//);
    expect(source).not.toMatch(/\binterface\s+\w+\s*\{/);
    expect(source).not.toMatch(/:\s*(string|number|boolean)\b/);
  });

  it('exports Web handlers the way the Vercel Node.js runtime expects', async () => {
    const mod = await loadFunction();
    expect(Object.keys(mod).sort()).toEqual(['GET', 'POST']);
    expect(typeof mod.POST).toBe('function');
    expect(typeof mod.GET).toBe('function');
    expect(mod.default).toBeUndefined();
  });

  it('POST takes a Web Request and returns a streaming Web Response', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const fetchMock = vi.fn(async () => sseResponse('<path d="M0 0 L5 5 Z"/>'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const mod = await loadFunction();

    const response = await mod.POST!(
      new Request('https://example.vercel.app/api/draw', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-vercel-forwarded-for': '203.0.113.201',
        },
        body: JSON.stringify({ input: 'a grumpy cat' }),
      }),
    );

    expect(response).toBeInstanceOf(Response);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    expect(response.body).toBeInstanceOf(ReadableStream);
    await expect(response.text()).resolves.toBe('<path d="M0 0 L5 5 Z"/>');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('proxies a live upstream stream through the built function', async () => {
    process.env.FIREWORKS_API_KEY = 'test-key';
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: '<g id="head">' } }] })}\n\n`,
          ),
        );
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ choices: [{ delta: { content: '</g>' } }] })}\n\n`,
          ),
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      },
    });
    globalThis.fetch = vi.fn(async () =>
      new Response(body, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    ) as unknown as typeof fetch;
    const mod = await loadFunction();

    const response = await mod.POST!(
      new Request('https://example.vercel.app/api/draw', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-vercel-forwarded-for': '203.0.113.202',
        },
        body: JSON.stringify({ input: 'a grumpy cat' }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe('<g id="head"></g>');
  });

  it('switches to the labelled replay when the key has expired', async () => {
    process.env.FIREWORKS_API_KEY = 'expired-key';
    globalThis.fetch = vi.fn(async () =>
      new Response('unauthorized', { status: 401 }),
    ) as unknown as typeof fetch;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mod = await loadFunction();

    const response = await mod.POST!(
      new Request('https://example.vercel.app/api/draw', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-vercel-forwarded-for': '203.0.113.203',
        },
        body: JSON.stringify({ input: 'a grumpy cat' }),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('x-doodle-replay')).toBe('1');
    expect(response.headers.get('x-doodle-replay-reason')).toBe('key-rejected');
    await expect(response.text()).resolves.toBe(HERO_CAT_SVG);
  });

  it('answers 400 for a bad body and 405 for GET', async () => {
    const mod = await loadFunction();

    const bad = await mod.POST!(
      new Request('https://example.vercel.app/api/draw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{not json',
      }),
    );
    expect(bad.status).toBe(400);

    const empty = await mod.POST!(
      new Request('https://example.vercel.app/api/draw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: '   ' }),
      }),
    );
    expect(empty.status).toBe(400);

    const get = await mod.GET!(
      new Request('https://example.vercel.app/api/draw', { method: 'GET' }),
    );
    expect(get.status).toBe(405);
  });
});
