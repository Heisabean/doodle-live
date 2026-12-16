import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { SvgStreamParser } from './svg/stream';
import { sanitizeSvg } from './svg/sanitize';
import { BOIL_FPS, BOIL_FRAME_COUNT, buildBoilFrames } from './boil/frames';
import { exportSpriteSheet } from './export/spritesheet';
import { downloadBlob } from './export/download';
import {
  canFollowUp,
  completionStatus,
  countShapes,
  drawPhase,
  formatElapsed,
  phaseLabel,
  readDrawMeta,
  retryNote,
  type DrawMeta,
  type DrawPhase,
} from './progress';
import { FOLLOW_UPS, buildFollowUpBody, buildGenerateBody, type FollowUp } from './drawRequest';
import {
  openDrawStream,
  replayFollowUpSentence,
  replayReasonSentence,
} from './drawStream';
import { runSelftest, type SelftestResult } from './selftest';
import './App.css';

const DEFAULT_PROMPT = '우비 입은 심술쟁이 고양이';
const MAX_INPUT_CHARS = 200;
const BOIL_INTERVAL_MS = Math.round(1000 / BOIL_FPS);

type Hud = {
  firstShapeMs: number | null;
  completeMs: number | null;
};

const EMPTY_META: DrawMeta = {
  model: null,
  attempts: null,
  pose: null,
  replay: false,
  replayReason: null,
  replayFace: null,
};

function isSelftestMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('selftest') === '1';
}

function SelftestView() {
  const [result, setResult] = useState<SelftestResult | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runSelftest().then(setResult);
  }, []);

  return (
    <main className="app">
      <h1>Doodle Live — boil self-test</h1>
      {result ? (
        <pre id="selftest-result">{JSON.stringify(result)}</pre>
      ) : (
        <p id="selftest-pending">Running self-test…</p>
      )}
    </main>
  );
}

export default function App() {
  const selftest = useMemo(isSelftestMode, []);
  if (selftest) return <SelftestView />;

  return <DoodleApp />;
}

function DoodleApp() {
  const [input, setInput] = useState(DEFAULT_PROMPT);
  const [svg, setSvg] = useState('');
  const [status, setStatus] = useState('Ready.');
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState<DrawMeta>(EMPTY_META);
  const [phase, setPhase] = useState<DrawPhase>('waiting');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [hud, setHud] = useState<Hud>({
    firstShapeMs: null,
    completeMs: null,
  });
  const [boil, setBoil] = useState(false);
  const [boilFrame, setBoilFrame] = useState(0);
  const [lastCompleteSvg, setLastCompleteSvg] = useState('');
  const [exporting, setExporting] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const startedAtRef = useRef<number>(0);

  const boilFrames = useMemo(() => (svg ? buildBoilFrames(svg) : []), [svg]);

  // Elapsed timer while a request is in flight.
  useEffect(() => {
    if (!busy) return;
    setElapsedMs(performance.now() - startedAtRef.current);
    const id = setInterval(() => {
      setElapsedMs(performance.now() - startedAtRef.current);
    }, 200);
    return () => clearInterval(id);
  }, [busy]);

  // Boil preview: cycle the 3 frames at ~8 fps. Cleaned up on toggle, new
  // generation (svg change) or unmount.
  useEffect(() => {
    if (!boil || !svg) {
      setBoilFrame(0);
      return;
    }
    setBoilFrame(0);
    const id = setInterval(() => {
      setBoilFrame((frame) => (frame + 1) % BOIL_FRAME_COUNT);
    }, BOIL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [boil, svg]);

  const runDraw = useCallback(
    async (
      body: Record<string, unknown>,
      options: { clearComplete: boolean; restoreSvg?: string },
    ) => {
      // A new click cancels any request still in flight.
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const startedAt = performance.now();
      startedAtRef.current = startedAt;
      const parser = new SvgStreamParser();
      let firstShapeMs: number | null = null;
      let renderedAnything = false;

      setBusy(true);
      setStatus('Drawing…');
      setPhase('waiting');
      setElapsedMs(0);
      setHud({ firstShapeMs: null, completeMs: null });
      if (options.clearComplete) setLastCompleteSvg('');

      try {
        const opened = await openDrawStream(body, {
          signal: controller.signal,
        });
        const response = opened.response;
        if (!response.body) throw new Error('No stream returned.');

        // Response labels: replay, served model, attempts, pose. They are
        // applied with the drawing on the stage so the old badge stays until
        // a new drawing replaces it.
        const responseMeta = readDrawMeta(response.headers);

        // A follow-up replay with no stored face placed cannot replace the
        // visitor's drawing: keep the last complete drawing and say why.
        if (
          options.restoreSvg &&
          responseMeta.replay &&
          !responseMeta.replayFace
        ) {
          response.body.cancel().catch(() => {});
          setSvg(options.restoreSvg);
          const completeMs = Math.round(performance.now() - startedAt);
          setHud((current) => ({ ...current, completeMs }));
          setStatus(
            `${replayFollowUpSentence(null)} ${replayReasonSentence(
              responseMeta.replayReason,
            )}`,
          );
          return;
        }

        let metaCommitted = false;
        const commitMeta = () => {
          if (metaCommitted) return;
          metaCommitted = true;
          setMeta(responseMeta);
        };

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          const fresh = parser.push(decoder.decode(value, { stream: true }));
          setPhase(drawPhase(countShapes(parser.all), parser.finished));
          if (fresh.length === 0) continue;

          const safe = sanitizeSvg(parser.markup());
          if (safe) {
            setSvg(safe);
            renderedAnything = true;
            commitMeta();
          }

          if (firstShapeMs === null) {
            firstShapeMs = performance.now() - startedAt;
            setHud((current) => ({
              ...current,
              firstShapeMs: Math.round(firstShapeMs as number),
            }));
          }
        }

        commitMeta();

        const finished = parser.finished;
        if (finished) {
          const safe = sanitizeSvg(parser.markup());
          if (safe && /<\/svg>/i.test(safe)) {
            setLastCompleteSvg(safe);
          }
        }

        // An interrupted follow-up returns to the last complete drawing
        // instead of leaving a half-finished face on the stage.
        if (!finished && options.restoreSvg) {
          setSvg(options.restoreSvg);
        }

        const completeMs = Math.round(performance.now() - startedAt);
        setHud((current) => ({ ...current, completeMs }));
        setStatus(completionStatus({ finished, renderedAnything }));
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        if (options.restoreSvg && renderedAnything) {
          setSvg(options.restoreSvg);
        }
        setStatus(
          `Error: ${(error as Error).message} The last good render is kept.`,
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setBusy(false);
        }
      }
    },
    [],
  );

  const generate = useCallback(() => {
    const prompt = input.trim();
    if (!prompt) {
      setStatus('Type a character description first.');
      return;
    }
    void runDraw(buildGenerateBody(prompt), { clearComplete: true });
  }, [input, runDraw]);

  const followUp = useCallback(
    (item: FollowUp) => {
      if (!canFollowUp(lastCompleteSvg)) return;
      void runDraw(buildFollowUpBody(item, lastCompleteSvg), {
        clearComplete: false,
        restoreSvg: lastCompleteSvg,
      });
    },
    [lastCompleteSvg, runDraw],
  );

  const onExport = useCallback(async () => {
    if (!svg) return;
    setExporting(true);
    try {
      const { blob } = await exportSpriteSheet(svg);
      downloadBlob(blob, 'doodle-live-sheet.png');
      setStatus('Sprite sheet exported (doodle-live-sheet.png).');
    } catch (error) {
      setStatus(`Export failed: ${(error as Error).message}`);
    } finally {
      setExporting(false);
    }
  }, [svg]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    generate();
  };

  const displayedSvg = boil && boilFrames.length > 0 ? boilFrames[boilFrame] ?? svg : svg;
  const followUpsEnabled = canFollowUp(lastCompleteSvg);
  const retry = retryNote(meta.attempts);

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

      <div className="status" role="status">
        <span>{status}</span>
        {busy ? (
          <span className="progress">
            <span className="elapsed">{formatElapsed(elapsedMs)}</span>
            <span className="phase">{phaseLabel(phase)}</span>
            {meta.model ? <span className="model-label">{meta.model}</span> : null}
          </span>
        ) : null}
      </div>

      {retry ? <p className="retry-note">{retry}</p> : null}

      <div className="stage" aria-label="Generated character">
        {meta.replay ? (
          <>
            <span className="replay-badge">
              {meta.replayFace ? 'Replay (stored face)' : 'Recorded example (replay)'}
            </span>
            <span className="replay-reason">
              {meta.replayFace
                ? replayFollowUpSentence(meta.replayFace)
                : replayReasonSentence(meta.replayReason)}
            </span>
          </>
        ) : null}
        {meta.pose ? <span className="pose-label">Pose: {meta.pose}</span> : null}
        {displayedSvg ? (
          <div className="svg-host" dangerouslySetInnerHTML={{ __html: displayedSvg }} />
        ) : (
          <p className="placeholder">Your character appears here.</p>
        )}
      </div>

      <div className="controls">
        <button
          aria-pressed={boil}
          className={boil ? 'toggle active' : 'toggle'}
          disabled={!svg}
          onClick={() => setBoil((value) => !value)}
          type="button"
        >
          Boil
        </button>
        <button disabled={!svg || exporting} onClick={() => void onExport()} type="button">
          Export sprite sheet (PNG)
        </button>
        {FOLLOW_UPS.map((item) => (
          <button
            className="follow-up"
            disabled={!followUpsEnabled}
            key={item.key}
            onClick={() => followUp(item)}
            type="button"
          >
            {item.label}
          </button>
        ))}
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
        {meta.model ? (
          <div>
            <dt>model</dt>
            <dd>{meta.model}</dd>
          </div>
        ) : null}
        {meta.attempts ? (
          <div>
            <dt>attempts</dt>
            <dd>{meta.attempts}</dd>
          </div>
        ) : null}
      </dl>
    </main>
  );
}
