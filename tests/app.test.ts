// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import App from '../src/App';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type FetchCall = { body: Record<string, unknown>; signal: AbortSignal };
type Responder = (call: FetchCall, index: number) => Response;

let calls: FetchCall[];
let responder: Responder;
let container: HTMLDivElement;
let root: Root;

function completeResponse(
  headers: Record<string, string> = {},
  svg = HERO_CAT_SVG,
): Response {
  const encoder = new TextEncoder();
  const mid = Math.floor(svg.length / 2);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(svg.slice(0, mid)));
      controller.enqueue(encoder.encode(svg.slice(mid)));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers });
}

function partialResponse(chunk: string, headers: Record<string, string> = {}): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers });
}

function hangingResponse(signal: AbortSignal): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encoder.encode(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="head"><path d="M0 0 L5 5 Z"/></g>',
        ),
      );
      signal.addEventListener('abort', () => {
        try {
          controller.error(new DOMException('Aborted', 'AbortError'));
        } catch {
          // already closed
        }
      });
    },
  });
  return new Response(stream, { status: 200 });
}

/** A 200 response whose body the test feeds and closes by hand. */
function controlledResponse(): {
  response: Response;
  send: (text: string) => void;
  close: () => void;
} {
  const encoder = new TextEncoder();
  let streamController: ReadableStreamDefaultController<Uint8Array> | null =
    null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
    },
  });
  return {
    response: new Response(stream, { status: 200 }),
    send: (text) => streamController?.enqueue(encoder.encode(text)),
    close: () => streamController?.close(),
  };
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(
    (item) => item.textContent === label,
  );
  if (!found) throw new Error(`Button not found: ${label}`);
  return found as HTMLButtonElement;
}

async function settle(ms = 10): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

async function submitPrompt(): Promise<void> {
  const form = container.querySelector('form')!;
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await settle();
}

async function click(label: string): Promise<void> {
  await act(async () => {
    button(label).click();
  });
  await settle();
}

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 4000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await settle(20);
  }
}

beforeEach(async () => {
  calls = [];
  responder = () => completeResponse();
  globalThis.fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const signal = init?.signal as AbortSignal;
    const call = { body, signal };
    calls.push(call);
    return responder(call, calls.length - 1);
  }) as unknown as typeof fetch;

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(App));
  });
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

describe('App follow-ups', () => {
  it('shows pose/model/retry meta and sends previousSvg for Smirk and Grumpy', async () => {
    responder = () =>
      completeResponse({
        'x-doodle-pose': 'sitting',
        'x-doodle-model': 'accounts/fireworks/models/deepseek-v4',
        'x-doodle-attempts': '2',
      });

    // Before any render: export and follow-ups are disabled.
    expect(button('Export sprite sheet (PNG)').disabled).toBe(true);
    expect(button('Smirk').disabled).toBe(true);
    expect(button('Grumpy').disabled).toBe(true);

    await submitPrompt();

    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({ input: '우비 입은 심술쟁이 고양이' });
    expect(container.textContent).toContain('Complete.');
    expect(container.textContent).toContain('Pose: sitting');
    expect(container.textContent).toContain('first route was slow - retried');
    expect(container.textContent).toContain('accounts/fireworks/models/deepseek-v4');
    expect(button('Export sprite sheet (PNG)').disabled).toBe(false);
    expect(button('Smirk').disabled).toBe(false);
    expect(button('Grumpy').disabled).toBe(false);

    await click('Smirk');
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body.input).toBe('same character, now smirking');
    const previous = calls[1]!.body.previousSvg;
    expect(typeof previous).toBe('string');
    expect(previous as string).toContain('<svg');
    expect(previous as string).toContain('id="head"');
    expect((previous as string).trim().endsWith('</svg>')).toBe(true);

    await click('Grumpy');
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body.input).toBe('same character, now grumpy');
    expect(calls[2]!.body.previousSvg).toBe(previous);
  });

  it('aborts the previous follow-up request when a new click arrives', async () => {
    responder = () => completeResponse();
    await submitPrompt();

    responder = (call) => hangingResponse(call.signal);
    await click('Smirk');
    expect(calls).toHaveLength(2);
    const firstSignal = calls[1]!.signal;
    expect(firstSignal.aborted).toBe(false);

    await click('Grumpy');
    expect(calls).toHaveLength(3);
    expect(firstSignal.aborted).toBe(true);
    expect(calls[2]!.signal.aborted).toBe(false);
    expect(calls[2]!.body.input).toBe('same character, now grumpy');
  });

  it('keeps the last good drawing and shows a stopped-early status', async () => {
    responder = () =>
      partialResponse(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="head"><path d="M0 0 L5 5 Z"/></g>',
      );

    await submitPrompt();

    expect(container.textContent).toContain('Stopped early - kept the last good drawing');
    expect(button('Generate').disabled).toBe(false);
    expect(button('Smirk').disabled).toBe(true);
    expect(button('Grumpy').disabled).toBe(true);
    expect(container.querySelector('.svg-host svg')).not.toBeNull();
  });

  it('toggles the boil preview on and off in the stage', async () => {
    responder = () => completeResponse();
    await submitPrompt();

    expect(container.querySelector('.svg-host')!.innerHTML).not.toContain('feTurbulence');

    await click('Boil');
    expect(button('Boil').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('feTurbulence');

    await click('Boil');
    expect(button('Boil').getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.svg-host')!.innerHTML).not.toContain('feTurbulence');
  });
});

describe('App replay fallback', () => {
  it('labels a server replay and says why', async () => {
    responder = () =>
      completeResponse({
        'x-doodle-replay': '1',
        'x-doodle-replay-reason': 'no-key',
      });

    await submitPrompt();

    expect(container.textContent).toContain('Recorded example (replay)');
    expect(container.querySelector('.replay-reason')!.textContent).toContain(
      'not configured',
    );
    expect(container.querySelector('.svg-host svg')).not.toBeNull();
  });

  it('shows no replay label for a live drawing', async () => {
    responder = () => completeResponse({ 'x-doodle-model': 'auto' });

    await submitPrompt();

    expect(container.textContent).not.toContain('Recorded example (replay)');
    expect(container.querySelector('.replay-reason')).toBeNull();
  });

  it('plays the bundled recorded example when /api/draw answers 429', async () => {
    responder = () => new Response('rate limited', { status: 429 });

    await submitPrompt();
    await waitFor(() => container.textContent!.includes('Complete.'));

    expect(container.textContent).toContain('Recorded example (replay)');
    expect(container.querySelector('.replay-reason')!.textContent).toContain('429');
    expect(container.querySelector('.svg-host svg')).not.toBeNull();
  });

  it('plays the bundled recorded example when /api/draw answers 5xx', async () => {
    responder = () => new Response('broken', { status: 503 });

    await submitPrompt();
    await waitFor(() => container.textContent!.includes('Complete.'));

    expect(container.textContent).toContain('Recorded example (replay)');
    expect(container.querySelector('.replay-reason')!.textContent).toContain(
      'server error',
    );
    expect(container.querySelector('.svg-host svg')).not.toBeNull();
  });

  it('plays the bundled recorded example when the request cannot connect', async () => {
    responder = () => {
      throw new TypeError('Failed to fetch');
    };

    await submitPrompt();
    await waitFor(() => container.textContent!.includes('Complete.'));

    expect(container.textContent).toContain('Recorded example (replay)');
    expect(container.querySelector('.replay-reason')!.textContent).toContain(
      'could not be reached',
    );
    expect(container.querySelector('.svg-host svg')).not.toBeNull();
  });

  it('shows the error, not a replay, when the request itself is invalid', async () => {
    responder = () =>
      new Response(JSON.stringify({ error: 'Input is required.' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });

    await submitPrompt();

    expect(container.textContent).toContain('Error: Input is required.');
    expect(container.textContent).not.toContain('Recorded example (replay)');
    expect(container.querySelector('.svg-host svg')).toBeNull();
  });

  it('keeps the replay label on the stage until a new drawing replaces it', async () => {
    responder = () =>
      completeResponse({
        'x-doodle-replay': '1',
        'x-doodle-replay-reason': 'no-key',
      });
    await submitPrompt();
    expect(container.textContent).toContain('Recorded example (replay)');

    // A second request that has not produced a drawing yet: the badge stays.
    const pending = controlledResponse();
    responder = () => pending.response;
    await click('Smirk');
    await settle();
    expect(container.textContent).toContain('Recorded example (replay)');
    expect(container.textContent).toContain('not configured');

    // A live complete drawing replaces the badge.
    pending.send(HERO_CAT_SVG);
    pending.close();
    await waitFor(() => container.textContent!.includes('Complete.'));
    expect(container.textContent).not.toContain('Recorded example (replay)');
  });

  it('returns to the previous complete drawing when a follow-up stops early', async () => {
    responder = () => completeResponse();
    await submitPrompt();
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M256 92');

    responder = () =>
      partialResponse(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="eyes"><circle cx="1" cy="1" r="2"/></g>',
      );
    await click('Smirk');
    await waitFor(() => container.textContent!.includes('Stopped early'));

    const html = container.querySelector('.svg-host')!.innerHTML;
    expect(html).toContain('M256 92');
    expect(html).not.toContain('cx="1"');
    expect(button('Smirk').disabled).toBe(false);

    // The next follow-up still starts from the last complete drawing.
    await click('Grumpy');
    expect(calls).toHaveLength(3);
    expect(calls[2]!.body.previousSvg).toContain('M256 92');
  });
});

describe('App follow-ups when no live edit can be made', () => {
  it('keeps the drawing when a follow-up comes back as a plain recorded example', async () => {
    responder = () => completeResponse();
    await submitPrompt();
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M256 92');

    responder = () =>
      completeResponse({
        'x-doodle-replay': '1',
        'x-doodle-replay-reason': 'no-key',
      });
    await click('Smirk');
    await waitFor(() => container.textContent!.includes('kept'));

    // The recorded example must not replace the visitor's drawing.
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M256 92');
    expect(container.textContent).toContain('your drawing was kept');
    expect(container.textContent).toContain('not configured');
    expect(container.textContent).not.toContain('Recorded example (replay)');
    expect(button('Smirk').disabled).toBe(false);
  });

  it('shows the last drawing with the stored face when the firewall answers 429', async () => {
    responder = () => completeResponse();
    await submitPrompt();
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M256 92');

    const beforeHtml = container.querySelector('.svg-host')!.innerHTML;
    responder = () => new Response('rate limited', { status: 429 });
    await click('Smirk');
    await waitFor(() => container.textContent!.includes('Complete.'));

    expect(container.querySelector('.svg-host svg')).not.toBeNull();
    expect(container.textContent).toContain('Replay (stored face)');
    expect(container.querySelector('.replay-reason')!.textContent).toContain(
      'stored smirk face',
    );
    const afterHtml = container.querySelector('.svg-host')!.innerHTML;
    // The face changed and the rest of the visitor's drawing is unchanged.
    expect(afterHtml).not.toBe(beforeHtml);
    expect(afterHtml).toContain('M256 92');
    expect(afterHtml).not.toContain('Recorded example (replay)');
  });

  it('keeps a faceless drawing instead of playing the recorded example', async () => {
    const faceless =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g id="head"><path d="M10 10 L20 20 Z"/></g><g id="body"><path d="M30 30 L40 40 Z"/></g><g id="eyes"></g><g id="mouth"></g><g id="limbs"><path d="M50 50 L60 60 Z"/></g></svg>';
    responder = () => completeResponse({}, faceless);
    await submitPrompt();
    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M10 10');

    responder = () => {
      throw new TypeError('Failed to fetch');
    };
    await click('Smirk');
    await waitFor(() => container.textContent!.includes('kept'));

    expect(container.querySelector('.svg-host')!.innerHTML).toContain('M10 10');
    expect(container.textContent).toContain('your drawing was kept');
    expect(container.textContent).toContain('could not be reached');
    expect(container.querySelector('.svg-host')!.innerHTML).not.toContain('M256 92');
  });
});
