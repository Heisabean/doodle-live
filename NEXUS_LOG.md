# Nexus Log

Running record of coding-agent sessions on Doodle Live, kept as build evidence
for the Fireworks Ultra-fast Buildathon.

## 2026-12-15 — scaffold and streaming core

Time: 2026-12-15 18:32-18:34 KST (Claude Code headless via Nexus, session b48434f1)
Model: Nexus Auto router (auto[1m]) restricted to Fireworks-hosted open-weight models (nexus auto --providers fireworks); routed to deepseek-v4p1-flash-1017-ultrafast (45 requests, per 'nexus claude usage')

Goal: real input → one complete shape rendered from a streamed SVG.

Done:
- Scaffolded Vite + React + TypeScript, added vitest, jsdom and DOMPurify.
- Wrote the SVG grammar contract in `prompts/system.md` and shared it from
  `src/prompt.ts`.
- Added `api/draw.ts`, a Web Request/Response streaming proxy to Fireworks with
  a 200-character input cap, `max_tokens` cap and a 10/minute per-IP limit, and
  mounted the same handler in Vite dev through `vite.config.ts`.
- Added the incremental SVG parser (`src/svg/stream.ts`) and the
  DOMPurify + allowlist sanitizer (`src/svg/sanitize.ts`).
- Built the minimal page (`src/App.tsx`) with one Generate button,
  AbortController cancellation, last-good-render fallback and the two-part HUD.
- Added `scripts/model-check.mjs` for the upcoming model comparison.
- Added 32 vitest tests covering the sanitizer, parser, prompt contract and API
  route (fetch mocked; no real network calls).

Verification:
- `npm test` — 32 passed.
- `npm run build` — `tsc --noEmit` and `vite build` pass.
- Dev check on port 5179: `GET /` returns HTML; `POST /api/draw` without a key
  returns the generic 500.

## 2026-12-15 — model check blocked, replay fallback

Time: 2026-12-15 18:40-18:41 KST (Claude Code headless via Nexus, session cf29dc8a)
Model: Nexus Auto router (auto[1m]) restricted to Fireworks-hosted open-weight models (nexus auto --providers fireworks); routed to deepseek-v4p1-flash-1017-ultrafast (33 requests, per 'nexus claude usage')

Goal: run the live model comparison and make the demo robust without a
serverless key.

Done:
- Attempted the live check with `scripts/model-check.mjs` against
  `glm-5p3-fast`, `deepseek-v4p1-flash-1214-ultrafast` and `gpt-oss-120b`.
  All 30 requests returned HTTP 403 in ~40–230 ms: the only available key is
  the Nexus coding-agent key, which is scoped to Nexus and lists only the
  `auto` router. The app needs a normal Fireworks serverless API key.
- Replaced the scratch `docs/model-check/` output with `docs/model-check.md`:
  method, the 403 attempt, the pending conclusion, five candidate models and
  the exact rerun command.
- `scripts/model-check.mjs` now reads the HTTP error body and prints a
  diagnostic message (200-character cap, `fw_…` values redacted).
- Added a labelled replay mode to `api/draw.ts`: `DRAW_REPLAY=1`, or no API key
  plus `x-doodle-replay: 1`, streams a hand-written grumpy cat in a raincoat
  (`src/examples/raincoat-cat.ts`) one element at a time with 30 ms delays.
  Replay responses carry `x-doodle-replay: 1`; `src/App.tsx` shows a
  "Recorded example (replay)" badge. Live mode stays the default with a key.
- Added a jsdom integration test (replay stream → parser → sanitizer) and unit
  tests for the replay trigger and the no-replay-when-keyed case.

Verification:
- `npm test` — 35 passed (5 files).
- `npm run build` — `tsc --noEmit` and `vite build` pass.
- Dev check on port 5179 with `DRAW_REPLAY=1`: `POST /api/draw` with
  `{"prompt":"우비 입은 심술쟁이 고양이"}` returned `x-doodle-replay: 1` and a
  2863-byte stream. The project parser counted 23 complete shapes; the first
  emitted element was `<g id="head">`.

## Session 3 — 2026-12-15 evening KST

Time: 2026-12-15 evening KST (Claude Code headless via Nexus, session 3)
Model: Nexus Auto router (auto[1m]) restricted to Fireworks-hosted models

Goal: make the API key usable (the Nexus Pro key accepts only `auto` at the
chat-completions endpoint) and add conversation context so a follow-up keeps
the same character.

Done:
- `api/draw.ts`: `DEFAULT_MODEL` is now `auto` (still overridable via
  `FIREWORKS_MODEL`). `max_tokens` default 2500 / hard cap 4000, the
  200-character input cap, 10 req/min/IP and replay mode are unchanged.
- Optional `previousSvg` (string, max 20 000 chars, longer → 400) in the JSON
  body: sent to the model as a prior assistant message followed by the user
  message plus a short instruction to keep the same character identity, shapes
  and palette. Only type/length checks are done; the value is never echoed.
- The response exposes the underlying model as `x-doodle-model` when the
  upstream SSE chunks carry a `model` field or upstream headers do
  (`x-model`, `x-fireworks-*model*`). The name is sanitized to
  `[A-Za-z0-9._/:-]`, max 120 chars. Upstream is buffered until the first SSE
  data event (or ~2 s) so the header can go out with the first byte; the rest
  still streams. No model → header omitted.
- `scripts/model-check.mjs`: defaults to model `auto`; new `--repeat N` runs
  the hero prompt "우비 입은 심술쟁이 고양이" N extra times; new `--follow-up`
  sends "same cat, now smirking" with the previous SVG as an assistant message
  after each hero run; per-run `servedModel` (stream `model` field or response
  headers) is recorded in `results.json` and the printed table. SVGs still go
  under `docs/model-check/<short>/`, `max_tokens` stays 1500, `fw_…` values
  stay redacted.
- New `scripts/render-png.mjs`: renders an SVG to a 512x512 PNG via headless
  Google Chrome (temporary HTML wrapper in the OS temp dir), falling back to
  ImageMagick `magick`. Usage: `node scripts/render-png.mjs in.svg out.png`.
- `.env.example`: `FIREWORKS_MODEL=auto`.
- Tests: 5 new cases (auto default, previousSvg forwarded as assistant
  message, too-long previousSvg → 400, `x-doodle-model` set from the stream
  model field, header omitted when no model). All fetch calls are mocked; no
  live Fireworks request was made.

Verification:
- `npm test` — 40 passed (5 files).
- `npm run build` — `tsc --noEmit` and `vite build` pass.
- `node scripts/render-png.mjs` on a local test SVG produced a 512x512 RGB PNG
  (7 144 bytes).
- `scripts/model-check.mjs` argument parsing checked without a key
  (`--repeat x` and `--bogus` exit 1 with usage; valid flags fall through to
  the key check). Live runs still pending a normal serverless key.
