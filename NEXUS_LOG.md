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
