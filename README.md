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
```

Environment variables:

| Name               | Default                                        | Notes                          |
| ------------------ | ---------------------------------------------- | ------------------------------ |
| `FIREWORKS_API_KEY`| —                                              | Server-only. Required for live.|
| `FIREWORKS_MODEL`  | `auto`                                         | Model id sent upstream.        |
| `DRAW_MAX_TOKENS`  | `2500`                                         | Clamped to the hard max 4000.  |
| `DRAW_REASONING_EFFORT` | `none`                                     | `default` omits the parameter. |
| `DRAW_SLOW_MODELS` | `glm`                                          | Comma-separated substrings of served-model names that trigger a one-time reroll. |
| `DRAW_FIRST_BYTE_TIMEOUT_MS` | `6000`                                 | No first SSE event in time → abort and retry once. |
| `DRAW_STALL_MS`    | `5000`                                         | Silence after the stream started ends it cleanly. |
| `DRAW_MAX_TOTAL_MS` | `20000`                                        | Hard cap; ends the stream cleanly. |
| `DRAW_REPLAY`      | —                                              | `1` always streams the recorded example. |
| `DRAW_REPLAY_DELAY_MS` | `30`                                       | Delay between replay chunks.   |

### Pose director and response headers

Fresh cat prompts (English "cat" or Korean "고양이", no `previousSvg`) get a
random pose/composition directive from a fixed list of 8, and the hero SVG is
sent only as a labelled STYLE/CHARACTER-FAMILY sheet in a user message (never
as an assistant turn). The optional request body field `pose` (an index
`0..7` or a directive key) overrides the random pick; an invalid value is a
`400`. Non-cat prompts and follow-ups do not use the pose director.

- `x-doodle-pose`: the chosen pose key (cat fresh draws only).
- `x-doodle-model`: the model that served the final response.
- `x-doodle-attempts`: `1` or `2` (a slow-route reroll, first-byte timeout or
  upstream 429/5xx before the first byte retries once; rate limit is charged
  once per click).

### Replay fallback

For local testing without a key, or when the judges' key hits a limit, the
server can stream a recorded example instead of calling Fireworks. Start the
dev server with `DRAW_REPLAY=1 npm run dev`, or send the header
`x-doodle-replay: 1` when no API key is configured. Replay responses carry
`x-doodle-replay: 1` and the page shows a "Recorded example (replay)" badge.
A configured key keeps live mode the default.

## How it works

1. `prompts/system.md` (mirrored in `src/prompt.ts`) defines a strict SVG
   grammar: `viewBox 0 0 512 512`, at most 40 elements, only
   `path/circle/ellipse/rect/polygon/polyline/line/g`, one element per line, and
   groups `#head #body #eyes #mouth #limbs` in that order.
2. `api/draw.ts` proxies the Fireworks Chat Completions API with `stream: true`
   and forwards content deltas as a plain-text stream.
3. `src/svg/stream.ts` parses the stream incrementally and emits only complete
   elements. A partially received path is never rendered.
4. `src/svg/sanitize.ts` runs DOMPurify's SVG profile plus a strict allowlist
   pass before anything reaches the DOM.
5. `src/App.tsx` renders the sanitized drawing, cancels stale requests with
   `AbortController`, keeps the last good render on error, and shows the HUD.

## Line boil, follow-ups and sprite sheet export

- **Line boil** (`src/boil/frames.ts`): `buildBoilFrames(svg)` wraps the
  sanitized character in 3 frames, each with an `feTurbulence` +
  `feDisplacementMap` filter (seeds 3 / 11 / 23, baseFrequency 0.028,
  numOctaves 2, scale 6). The filters are added by the app *after*
  sanitizing; model-supplied `<defs>`/`<filter>`/`filter="url(...)"` are still
  stripped. The stage's **Boil** toggle cycles the 3 frames at 8 fps.
- **Follow-ups**: once a complete drawing exists (`</svg>` seen), **Smirk** and
  **Grumpy** POST `{ input: "same cat, now smirking" | "same cat, now grumpy",
  previousSvg }` to `/api/draw`, streaming into the same stage with the same
  last-good-render and abort-on-new-click behaviour. They stay disabled for
  partial/stopped streams.
- **Sprite sheet export** (`src/export/spritesheet.ts`):
  `composeSpriteSheetSvg(frames)` builds a 1536x512 SVG with 3 tiles at
  x = 0 / 512 / 1024 (transparent by default, optional white background);
  `exportSpriteSheet(svg)` rasterizes it through the browser Image + canvas
  path and returns `{ blob, tiles, sheetSvg }`. The **Export sprite sheet
  (PNG)** button downloads `doodle-live-sheet.png`.
- **Progress UX**: while busy the page shows elapsed seconds, a phase label
  ("waiting for first shape" / "drawing" / "finishing"), the served model
  (`x-doodle-model`) and a "first route was slow - retried" note when
  `x-doodle-attempts` is 2. The chosen pose (`x-doodle-pose`) appears as a
  small stage label. If the stream ends without `</svg>` the page keeps the
  last good render and says "Stopped early - kept the last good drawing."

### Boil verification (real browser)

```bash
node scripts/verify-boil.mjs
```

Builds the app, serves it with `vite preview`, opens `/?selftest=1` in headless
Google Chrome (no network, no API), runs the real export canvas path on
`src/examples/hero-cat.svg`, writes `docs/sprite-sheet-hero.png` and
`docs/boil-verification.md`, and fails if any tile is empty or any tile pair
differs in fewer than 0.5% of character pixels. Current result: 10.7–11.1% of
character pixels differ between tile pairs. Known risk: only Chrome was
verified; Safari/Firefox canvas rasterization of SVG filters may differ.

## Safety and cost limits

- The API key is read from `process.env.FIREWORKS_API_KEY` on the server only.
  It is never logged, never sent to the browser, and never committed.
- Input is capped at 200 characters.
- `max_tokens` defaults to 2500 and cannot exceed 4000.
- `/api/draw` allows 10 requests per minute per IP (in-memory, best effort).
- All model output is treated as untrusted: only complete, allowlisted SVG
  elements are rendered, and `script`, `foreignObject`, `image`, `use`, `href`,
  `on*` handlers and `style` with `url()` are stripped.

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
