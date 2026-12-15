import { useCallback, useRef, useState, type FormEvent } from 'react';
import { SvgStreamParser } from './svg/stream';
import { sanitizeSvg } from './svg/sanitize';
import './App.css';

const DEFAULT_PROMPT = '우비 입은 심술쟁이 고양이';
const MAX_INPUT_CHARS = 200;

type Hud = {
  firstShapeMs: number | null;
  completeMs: number | null;
};

export default function App() {
  const [input, setInput] = useState(DEFAULT_PROMPT);
  const [svg, setSvg] = useState('');
  const [status, setStatus] = useState('Ready.');
  const [busy, setBusy] = useState(false);
  const [replay, setReplay] = useState(false);
  const [hud, setHud] = useState<Hud>({
    firstShapeMs: null,
    completeMs: null,
  });

  const abortRef = useRef<AbortController | null>(null);

  const generate = useCallback(async () => {
    const prompt = input.trim();
    if (!prompt) {
      setStatus('Type a character description first.');
      return;
    }

    // A new Generate click cancels any request still in flight.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const startedAt = performance.now();
    const parser = new SvgStreamParser();
    let firstShapeMs: number | null = null;
    let renderedAnything = false;

    setBusy(true);
    setStatus('Drawing…');
    setReplay(false);
    setHud({ firstShapeMs: null, completeMs: null });

    try {
      const response = await fetch('/api/draw', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: prompt }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let message = 'Request failed.';
        try {
          const data = (await response.json()) as { error?: unknown };
          if (typeof data?.error === 'string') message = data.error;
        } catch {
          // Keep the generic message.
        }
        throw new Error(message);
      }

      if (!response.body) throw new Error('No stream returned.');

      // The server labels replay responses so the page can say so honestly.
      setReplay(response.headers.get('x-doodle-replay') === '1');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const fresh = parser.push(decoder.decode(value, { stream: true }));
        if (fresh.length === 0) continue;

        const safe = sanitizeSvg(parser.markup());
        if (safe) {
          setSvg(safe);
          renderedAnything = true;
        }

        if (firstShapeMs === null) {
          firstShapeMs = performance.now() - startedAt;
          setHud((current) => ({
            ...current,
            firstShapeMs: Math.round(firstShapeMs as number),
          }));
        }
      }

      const completeMs = Math.round(performance.now() - startedAt);
      setHud((current) => ({ ...current, completeMs }));
      setStatus(renderedAnything ? 'Complete.' : 'The model returned no shapes.');
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
      setStatus(
        `Error: ${(error as Error).message} The last good render is kept.`,
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, [input]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void generate();
  };

  return (
    <main className="app">
      <header>
        <h1>Doodle Live</h1>
        <p className="tagline">
          Type a character. Watch it draw itself, shape by shape.
        </p>
      </header>

      <form className="prompt" onSubmit={onSubmit}>
        <input
          aria-label="Character description"
          maxLength={MAX_INPUT_CHARS}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Describe a character"
          type="text"
          value={input}
        />
        <button disabled={busy} type="submit">
          Generate
        </button>
      </form>

      <p className="status" role="status">
        {status}
      </p>

      <div className="stage" aria-label="Generated character">
        {replay ? (
          <span className="replay-badge">Recorded example (replay)</span>
        ) : null}
        {svg ? (
          <div className="svg-host" dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          <p className="placeholder">Your character appears here.</p>
        )}
      </div>

      <dl className="hud">
        <div>
          <dt>click → first shape</dt>
          <dd>{hud.firstShapeMs === null ? '—' : `${hud.firstShapeMs} ms`}</dd>
        </div>
        <div>
          <dt>click → complete</dt>
          <dd>{hud.completeMs === null ? '—' : `${hud.completeMs} ms`}</dd>
        </div>
      </dl>
    </main>
  );
}
