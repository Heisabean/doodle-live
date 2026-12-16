# Doodle Live

Type a one-line character description and a fast open-weight model on
[Fireworks](https://fireworks.ai) streams back an SVG character. The page draws
the character shape by shape as the stream arrives, then reports how long the
first shape and the completed drawing took.

Default prompt: **우비 입은 심술쟁이 고양이** (a grumpy cat in a raincoat).

## Run locally

```bash
npm install
cp .env.example .env      # then put your Fireworks key in FIREWORKS_API_KEY
npm run dev               # http://localhost:5173
```

`npm run dev` serves the Vite app and mounts the same `/api/draw` handler that
deploys as a Vercel function, so no separate backend process is needed.

```bash
npm test                  # vitest (no network calls)
npm run build             # tsc --noEmit + vite build
npm run build:api         # bundle src/server/draw.ts into api/draw.js
npm run check:api         # fail when api/draw.js is out of date
```

Environment variables (see `.env.example`):

| Name | Default | Notes |
| --- | --- | --- |
| `FIREWORKS_API_KEY` | — | Server-only. Required for live draws. |
| `FIREWORKS_MODEL` | `auto` | Model id sent upstream. Keep `auto`. |
| `DRAW_MAX_TOKENS` | `2500` | Clamped to the hard max 4000. |
| `DRAW_REASONING_EFFORT` | `none` | `default` omits the parameter. |
| `DRAW_SLOW_MODELS` | `glm` | Comma-separated substrings of served-model names that trigger a one-time reroll. |
| `DRAW_FIRST_BYTE_TIMEOUT_MS` | `6000` | Covers response headers and the first drawing chunk; aborts and retries once. |
| `DRAW_STALL_MS` | `5000` | Silence after the stream started ends it cleanly. |
| `DRAW_MAX_TOTAL_MS` | `20000` | Hard cap; ends the stream cleanly. |
| `DRAW_REPLAY` | — | `1` always streams the recorded example. |
| `DRAW_REPLAY_DELAY_MS` | `30` | Delay between replay chunks. |
| `DRAW_GLOBAL_MAX_PER_MIN` | `30` | Per-instance cap across all callers. |
| `DRAW_POSE_SKETCH` | `1` | `0` switches back to the Dec 16 hero style-sheet prompt. |

## Function bundle, replay fallback and limits

- The handler lives in `src/server/draw.ts` and exports named Web handlers
  `POST` and `GET` (no default export). `scripts/build-api.mjs` bundles it into
  one committed, self-contained ES module `api/draw.js`; `npm run check:api`
  (and `tests/vercel.test.ts`) fails if the bundle is stale. Rebuild it after
  changing anything the handler imports (`src/server/*`, `src/prompt.ts`,
  `src/examples/hero-cat.ts`).
- Any failure before the first byte streams the recorded example instead of an
  error: missing key, rejected key (401/402/403, no retry), upstream 429/5xx
  (after one retry), connection failure, first-byte timeout, a 200 with no
  drawing content (`no-drawing`), slow-route reroll failure, the per-IP limit
  and the per-instance cap. Replay responses carry `x-doodle-replay: 1` and
  `x-doodle-replay-reason`; logs carry only the reason and status, never the
  key. Bad input still answers `400`; `GET` answers `405`.
- When `/api/draw` answers 429/5xx or cannot be reached, the page plays the
  bundled recorded example and shows "Recorded example (replay)" plus the
  reason sentence until a new drawing replaces it. A 400 shows its error.
- In replay mode, **Smirk**/**Grumpy** follow-ups still work: the server (or
  the page's own fallback) returns the caller's previous drawing with the
  stored recipe placed on its face (`x-doodle-replay-face`) via the shared
  `src/server/replayDrawing.ts`. If no face can be found, the page keeps the
  visitor's drawing as it is.
- Limits are per instance in memory: 10 requests/min per IP (Vercel IP headers
  first) and 30/min overall (`DRAW_GLOBAL_MAX_PER_MIN`). The instance cap is
  checked first so a `busy` replay does not spend the caller's per-IP quota.
  The durable limit is one Vercel Firewall rate-limit rule; see
  [`docs/deploy-vercel.md`](./docs/deploy-vercel.md).

## Pose sketches, expressions and response headers

Fresh cat prompts (English "cat" or Korean "고양이", no `previousSvg`) lead
with a per-pose sketch built in `src/server/rig.ts`: 8 poses (three-quarter,
sitting, walking, umbrella, peeking, leaning, looking-up, hugging-knees) with
different head position/tilt and body/limb layouts, jittered per draw. The
sketch carries the requested expression (grumpy default, plus smirk, happy,
surprised, angry; read from English/Korean request text). The optional request
body field `pose` (an index `0..7` or a pose key) overrides the random pick;
an invalid value is a `400`. `DRAW_POSE_SKETCH=0` returns to the Dec 16 hero
style-sheet prompt. Non-cat prompts and follow-ups do not use the pose
sketches.

Expression follow-ups send only the pressed expression's recipe, with its eyes
and mouth placed on the previous drawing's face (`findFace` / `applyExpression`
in `src/server/rig.ts`). Only `#eyes` and `#mouth` change.

Response headers:

- `x-doodle-pose`: the chosen pose key (fresh cat draws only).
- `x-doodle-model`: the model that served the final response.
- `x-doodle-attempts`: `1` or `2` (a slow-route reroll, first-byte timeout or
  upstream 429/5xx before the first byte retries once).
- `x-doodle-replay`, `x-doodle-replay-reason`, `x-doodle-replay-face`: set on
  replay responses.

For local testing without a key, send `x-doodle-replay: 1` or start the dev
server with `DRAW_REPLAY=1 npm run dev`.

## How it works

1. `prompts/system.md` (mirrored in `src/prompt.ts`) defines a strict SVG
   grammar: `viewBox 0 0 512 512`, at most 40 elements, only
   `path/circle/ellipse/rect/polygon/polyline/line/g`, one element per line,
   and groups `#head #body #eyes #mouth #limbs` in that order.
2. `api/draw.js` (built from `src/server/draw.ts`) proxies the Fireworks Chat
   Completions API with `stream: true` and forwards content deltas as a
   plain-text stream. `previousSvg` is rebuilt from allowed SVG tags and typed
   attribute values (`src/server/previous.ts`) before it goes upstream; anything
   that is not one complete drawing is a `400`.
3. `src/svg/stream.ts` parses the stream incrementally and emits only complete
   elements. A partially received path is never rendered.
4. `src/svg/sanitize.ts` runs DOMPurify's SVG profile plus a strict allowlist
   pass before anything reaches the DOM.
5. `src/App.tsx` renders the sanitized drawing, cancels stale requests with
   `AbortController`, keeps the last complete render on error, and shows the
   HUD. An interrupted follow-up returns to the last complete drawing.

## Line boil, follow-ups and sprite sheet export

- **Line boil** (`src/boil/frames.ts`): `buildBoilFrames(svg)` wraps the
  sanitized character in 3 frames, each with an `feTurbulence` +
  `feDisplacementMap` filter (seeds 3 / 11 / 23, baseFrequency 0.028,
  numOctaves 2, scale 6). The filters are added by the app *after*
  sanitizing; model-supplied `<defs>`/`<filter>`/`filter="url(...)"` are still
  stripped. The stage's **Boil** toggle cycles the 3 frames at 8 fps.
- **Follow-ups**: once a complete drawing exists (`</svg>` seen), **Smirk** and
  **Grumpy** POST `{ input: "same character, now smirking" | "same character,
  now grumpy", previousSvg }` to `/api/draw`, streaming into the same stage
  with the same last-good-render and abort-on-new-click behaviour. They stay
  disabled for partial/stopped streams.
- **Sprite sheet export** (`src/export/spritesheet.ts`): `composeSpriteSheetSvg`
  builds a 1536x512 SVG with 3 tiles at x = 0 / 512 / 1024 (transparent by
  default, optional white background); `exportSpriteSheet(svg)` rasterizes it
  through the browser Image + canvas path and checks the PNG pixels
  (`src/export/verify.ts`): every tile must be non-empty and every pair must
  differ. If SVG filters were ignored, the image cannot be decoded, or the
  canvas is unreadable, it draws the plain character and bakes the boil in
  JavaScript on canvas (`src/export/displace.ts`); SVG images fall back from
  `blob:` to `data:` URLs. `src/export/download.ts` delays revoking the
  download URL by 60 s for Safari. The **Export sprite sheet (PNG)** button
  downloads `doodle-live-sheet.png`.
- **Progress UX**: while busy the page shows elapsed seconds, a phase label,
  the served model (`x-doodle-model`), a "first route was slow - retried" note
  when `x-doodle-attempts` is 2, and the pose (`x-doodle-pose`). If the stream
  ends without `</svg>` the page keeps the last good render and says "Stopped
  early - kept the last good drawing."

### Boil verification (real browser)

```bash
node scripts/verify-boil.mjs
```

Builds the app, serves it with `vite preview`, opens `/?selftest=1` in headless
Google Chrome (no network, no API), runs the real export canvas path on
`src/examples/hero-cat.svg`, writes `docs/sprite-sheet-hero.png` and
`docs/boil-verification.md`, and fails if any tile is empty or any tile pair
differs in fewer than 0.5% of character pixels. `?selftest=1` reports which
export path was used (`svg` or `canvas`) and probes both paths. Chrome has been
verified; Safari (macOS/iOS) and Firefox still need a real browser run — see
`docs/boil-verification.md` and the deploy runbook.

## Safety and cost limits

- The API key is read from `process.env.FIREWORKS_API_KEY` on the server only.
  It is never logged, never sent to the browser, and never committed.
- Input is capped at 200 characters.
- `max_tokens` defaults to 2500 and cannot exceed 4000.
- `/api/draw` allows 10 requests per minute per IP and 30 per minute per
  instance (in-memory, best effort), plus the Vercel Firewall rule described in
  `docs/deploy-vercel.md`.
- All model output is treated as untrusted: only complete, allowlisted SVG
  elements are rendered, and `script`, `foreignObject`, `image`, `use`, `href`,
  `on*` handlers and `style` with `url()` are stripped. `previousSvg` is
  canonicalized to allowlisted tags and typed attribute values before it is
  sent upstream.
- Page code under `src/` contains no regex lookbehind (older Safari cannot
  parse it); `tests/no-lookbehind.test.ts` guards this.

## Deploying and live check

See [`docs/deploy-vercel.md`](./docs/deploy-vercel.md) for the Vercel runbook:
local checks, environment variables, the dashboard firewall rate-limit rule,
smoke tests, `/?selftest=1` on Safari/Firefox, and troubleshooting.

`scripts/live-check.mjs` runs the final live confirmation through the built
`api/draw.js` `POST`: 4 fresh draws of "우비 입은 심술쟁이 고양이" (poses
sitting, walking, three-quarter, umbrella), then Smirk on the sitting result
and Grumpy on the smirking result. It writes each SVG, `summary.md` and
`contact.png` (each fresh draw beside its pose sketch, headless Chrome), and
stops before a request that could pass `--max-upstream` (default 10; a retry
counts as 2). `--dry-run` forces the replay with no API call.

```bash
node scripts/live-check.mjs --dry-run
FIREWORKS_API_KEY=... node scripts/live-check.mjs --log
```

## Model check

`scripts/model-check.mjs` runs 10 fixed character prompts against one or more
model ids, measures time to first complete element and total time, validates
the SVG contract, and writes results under `docs/model-check/`. It uses no
dependencies beyond Node 22 and requires `FIREWORKS_API_KEY` in the shell:

```bash
FIREWORKS_API_KEY=... node scripts/model-check.mjs accounts/fireworks/models/<model-id>
```

## Built with Fireworks Nexus

This project is built during the Fireworks Ultra-fast Buildathon with Fireworks
Nexus as the coding agent. Session notes and what each session produced are
recorded in [NEXUS_LOG.md](./NEXUS_LOG.md).

Fable 5.2 (Claude) reviewed the Dec 16 build and wrote the improvement plan in docs/duet-fable-review.md; the code on main was written through Fireworks Nexus
