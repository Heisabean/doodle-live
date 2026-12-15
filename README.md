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
| `FIREWORKS_MODEL`  | `accounts/fireworks/routers/glm-5p3-fast`      | Model id sent upstream.        |
| `DRAW_MAX_TOKENS`  | `2500`                                         | Clamped to the hard max 4000.  |
| `DRAW_REPLAY`      | —                                              | `1` always streams the recorded example. |
| `DRAW_REPLAY_DELAY_MS` | `30`                                       | Delay between replay chunks.   |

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
