# Nexus Log

Running record of coding-agent sessions on Doodle Live, kept as build evidence
for the Fireworks Ultra-fast Buildathon.

## 2026-12-15 — scaffold and streaming core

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
