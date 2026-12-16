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

## Session 4 — 2026-12-15 evening KST

Time: 2026-12-15 evening KST (Claude Code headless via Nexus, session 4)
Model: Nexus Auto router (auto[1m])

Finding (operator live test through `POST /api/draw` with model `auto`, served
by `deepseek-v4p1-flash-1017-ultrafast`): the model emits `reasoning_content`
("thinking") by default, and those reasoning tokens count against
`max_tokens`. The result was `finish_reason: "length"` with the SVG cut off
mid-element — 3 of 4 hero/follow-up outputs lacked `</svg>` and one follow-up
returned 0 chars. A direct request with `"reasoning_effort": "none"` produced
0 reasoning characters, `finish_reason: "stop"`, a complete `</svg>`, in ~2 s.
`"thinking": {"type": "disabled"}` also worked.

Done:
- `api/draw.ts`: sends `reasoning_effort: "none"` in the upstream body by
  default (`DEFAULT_REASONING_EFFORT`). New `getReasoningEffort()` reads
  `DRAW_REASONING_EFFORT`: unset/empty → `"none"`, the literal `default`
  (case-insensitive) → the parameter is omitted, any other value (e.g. `low`,
  `medium`) → sent as-is. `max_tokens` limits, the 200-character input cap,
  10 req/min/IP rate limit, replay mode, `previousSvg` and `x-doodle-model`
  are unchanged.
- `scripts/model-check.mjs`: same `reasoning_effort` handling (same env var,
  same default). Each run now records the final SSE chunk's `finish_reason`
  in `results.json` (`finishReason`) and the printed table (`finish` column),
  and runs with `finish_reason: "length"` are listed under a "Truncated"
  section so budget exhaustion is visible.
- Tests: 3 new cases in `tests/api-draw.test.ts` — default body includes
  `reasoning_effort: "none"`, `DRAW_REASONING_EFFORT=default` omits the key
  entirely, and `DRAW_REASONING_EFFORT=low` is forwarded. Fetch stays mocked;
  no live Fireworks request was made.

Verification:
- `npm test` — 43 passed (5 files).
- `npm run build` — `tsc --noEmit` and `vite build` pass.
- Live check not run in this session (no live API calls).


## 2026-12-15 — live test with `auto`, reasoning disabled

Time: Session 3 at 20:22 KST, Session 4 at 20:28 KST (Claude Code headless via the per-project Nexus settings; global harness stays off).
Model: Nexus Auto router (`auto[1m]`). Per `nexus claude usage`, Session 3 used deepseek-v4p1-flash-1017-ultrafast (17 calls) and glm-5p3 (16 calls). Session 4 used deepseek-v4p1-flash-1017-ultrafast (8 calls) and glm-5p3 (17 calls).

- Session 3: default model changed to `auto`; added `previousSvg` follow-up context; added the `x-doodle-model` served-model header; added model-check `--repeat`/`--follow-up`; added `scripts/render-png.mjs`. 40 tests passed.
- Operator live test (approved by Heebin, 20:21 KST): `auto` calls succeeded and were served by deepseek-v4p1-flash-1017-ultrafast. Outputs were truncated because reasoning tokens used up max_tokens.
- Session 4: `reasoning_effort: "none"` by default (override with `DRAW_REASONING_EFFORT`); model-check records finish_reason. 43 tests passed.
- Operator rerun: 4/4 outputs complete. Click→first shape 1.4–1.9 s, click→complete 1.9–2.4 s. Details are in docs/model-check.md and docs/live-test/.

## Session 5 — 2026-12-15 evening KST

Time: 2026-12-15 evening KST (Claude Code headless via Nexus, session 5)
Model: Nexus Auto router (auto[1m])

Context: after Session 4 the outputs were complete but inconsistent. Two fresh
hero generations produced different cat designs, the grumpy face was weak in
one, and the smirk follow-up changed the eyes to happy arcs. The live renders
are in `docs/live-test/after/`.

Done:
- `prompts/system.md` and `src/prompt.ts` (byte-identical, still checked by
  `tests/prompt.test.ts`):
  - Fixed the cat hero template: front view, centered, full body; head center
    around (256, 200), head x 140-372 / y 90-320, hood x 110-400, body
    y ~300-460. Yellow hooded raincoat with a visible hood rim behind/around
    the head, two pointed ears out of the top of the hood, gray face inside
    the hood, pink triangle nose, center zipper/button line, gray paws,
    optional tail, and a clearly grumpy face (furrowed brows angled down,
    narrowed half-closed eyes, frown).
  - Fixed palette: raincoat #f2c14e, hood rim/shading #e0a92e, fur #9aa0aa,
    outline #2b2b2b, nose #e58a8a. Non-cat characters keep the same style
    rules but take the requested shape.
  - Replaced "Use flat fills and clean strokes." with a hand-drawn style
    section: warm pencil-like outline, stroke widths 5-7, round caps/joins,
    hand-wobbled curves instead of perfect circles/lines, optional
    double-stroke accents or short hatch lines; fills stay flat.
  - Added an "Expression follow-ups" section: copy the previous SVG and edit
    only the elements in `<g id="eyes">` and `<g id="mouth">`; a smirk is an
    asymmetric one-sided mouth, half-lidded eyes and relaxed/raised brows.
  - Grammar unchanged: same root, allowed tags, 40-element cap (now with a
    "prefer 18-28" hint so output finishes within max_tokens), one element
    per line, five groups in order, forbidden tags/href, 512x512 bounds.
    `stroke-linecap`/`stroke-linejoin` were already on the sanitizer
    allowlist and are now named in the prompt.
- `api/draw.ts`: `CONTINUATION_INSTRUCTION` now tells the model to copy the
  previous SVG, keep identity/shapes/palette/positions/element count and
  order, change only `#eyes` and `#mouth`, and spells out the smirk edit.
  `scripts/model-check.mjs` mirrors the same string.
- Tests: 5 new cases — hero template phrases and palette, smirk/half-lidded
  wording, hand-drawn/round-cap wording (and no "clean strokes"), sanitizer
  keeps `stroke-linecap`/`stroke-linejoin`, and `CONTINUATION_INSTRUCTION`
  scopes the edit to `#eyes`/`#mouth`.

Verification:
- `npm test` — 48 passed (5 files).
- `npm run build` — `tsc --noEmit` and `vite build` pass.
- No live API call was made in this session.


## 2026-12-15 — prompt tuning for a consistent hand-drawn raincoat cat

Time: Session 5 at 20:33 KST (Claude Code headless via the per-project Nexus settings; global harness stays off).
Model: Nexus Auto router. Per `nexus claude usage`, it used deepseek-v4p1-flash-1017-ultrafast (23 calls) and glm-5p3 (2 calls).
- Tuned prompts/system.md and src/prompt.ts (raincoat-cat template, hand-drawn style, expression follow-up rules) and strengthened the follow-up instruction in api/draw.ts. 48 tests passed, build passed. Commit d529211.
- Note from the agent: it briefly created a stray file ~/hackathons/fireworks-placeholder by mistake and removed it right away.
- Operator live run: 5 calls. All 3 heroes were hooded yellow raincoat cats. Both smirk follow-ups changed only #eyes/#mouth. One follow-up was served by glm-5p3 and took 11.8 s. Details are in docs/model-check.md and docs/live-test/tuned/.

## 2026-12-15 — canonical hero cat: reference file, replay and generation anchor

Time: Session 6 at 21:13 KST (Claude Code headless, evening). No live API call was made in this session.
- Heebin picked docs/live-test/tuned/tuned-hero-1-smirk.svg as the canonical Doodle Live hero character (hooded yellow raincoat cat, rounded rabbit-like ears with pink insides, gray round face, half-lidded sideways eyes and one-sided sneering smirk, center seam with two buttons, gray feet, gray curled tail, small arm nub).
- Saved that exact SVG byte-for-byte as src/examples/hero-cat.svg and exported the identical text as HERO_CAT_SVG from src/examples/hero-cat.ts (tests compare the export to the .svg file and to the canonical docs file). raincoat-cat.ts stays in the repo.
- Replay mode (DRAW_REPLAY=1 / x-doodle-replay without a key) now streams HERO_CAT_SVG instead of RAINCOAT_CAT_SVG, so the judge-facing labelled replay shows the canonical character.
- Fresh generations whose prompt mentions a cat ("cat" case-insensitive or "고양이") are anchored on the reference: user message presenting the reference → assistant message with HERO_CAT_SVG → the user prompt plus "same design, fresh drawing, default sneering smirk" (CAT_REFERENCE_INSTRUCTION / CAT_ANCHOR_INSTRUCTION / buildFreshMessages in api/draw.ts). Non-cat prompts and follow-ups (previousSvg) are unchanged; limits, rate limit, reasoning_effort none and x-doodle-model untouched.
- Rewrote the cat hero template in prompts/system.md and src/prompt.ts to describe the reference exactly: rabbit-like ears with pink #e58a8a insides, #f2c14e hood ring with #e0a92e rim accents, round gray #9aa0aa face, pink triangle nose, default half-lidded sideways glance with one-sided sneering smirk, center seam + two side seams + two round buttons, gray feet, gray curled tail on the right, arm nub on the left, head/hood top ~60% and body bottom ~35%. The pointed-ears / grumpy-frown default wording is gone; a grumpy frown is now only a follow-up example, still confined to #eyes/#mouth.
- Tests: 59 passed (6 files) — hero export identity, replay equality and hero features, cat-anchor vs non-cat vs follow-up message shapes, prompt wording (rabbit-like ears, pink insides, smirk default). `npm run build` (tsc --noEmit + vite build) passed.


## 2026-12-15 — canonical hero character locked

Time: Session 6 at 21:12 KST (Claude Code headless via the per-project Nexus settings; global harness stays off).
- Canonical hero (Heebin's pick, tuned-hero-1-smirk) saved as src/examples/hero-cat.svg/.ts and used by the labelled replay. Fresh cat prompts are anchored on the reference. The system prompt describes the reference design. 59 tests passed, build passed. Commit cb05ce9.
- Operator live run: 3 fresh hero generations, all near-identical to the reference (same 38 elements, coordinates within ~0–4 px). Served by deepseek-v4p1-flash-1017-ultrafast (2.2 s, 2.0 s) and glm-5p3-flash (9.6 s). See docs/model-check.md and docs/live-test/hero-locked/.

## 2026-12-16 — Session 7 (Dec 16 KST)

Time: Session 7 at ~07:55 KST (Dec 16). No live API call was made in this session.
Model: Nexus Auto router (auto[1m]) restricted to Fireworks-hosted models
- Loosened the cat anchor: the system prompt cat template keeps the character-family identity (rabbit-like ears with #e58a8a insides, #f2c14e hooded raincoat with #e0a92e rim accents, round #9aa0aa face, pink triangle nose, center seam + buttons, gray feet/tail, #2b2b2b outline) but drops the fixed coordinates and fixed front-view layout wording; the request text wins over the default grumpy/sneering expression. Fresh cat prompts no longer get HERO_CAT_SVG as an assistant turn — it is sent only as a labelled STYLE/CHARACTER-FAMILY sheet in a user message with "do not copy its pose, proportions or coordinates", plus a fresh-composition instruction (different head tilt, body proportions).
- Added a server-side pose/composition director in api/draw.ts: 8 directives (three-quarter, sitting, walking, umbrella, peeking, leaning, looking-up, hugging-knees), chosen at random per fresh cat request with an injectable random source (`choosePose`, `resolvePose`), optional `pose` body field (index 0..N-1 or key) validated with 400 on bad values, response header `x-doodle-pose`. Non-cat prompts and follow-ups are unchanged.
- Follow-ups keep the face: system prompt and CONTINUATION_INSTRUCTION now say expression follow-ups (smirk, angry, happy, surprised, grumpy frown) change only #eyes/#mouth (brows live in #eyes) and motion follow-ups (waving, walking, jumping, holding an umbrella) change only #body/#limbs while keeping #head/#eyes/#mouth identical. hero-cat.svg replay unchanged. scripts/model-check.mjs mirrors the new instruction.
- Stronger smirk recipe in the prompt: one asymmetric mouth curve (left end flat/down, right end sharply up past the cheek with a cheek-crease tick), half-lidded eyes with a heavy straight upper-lid line and sideways pupils, one brow arched noticeably higher, no symmetric curves, plus two example mouth paths.
- Hand-drawn sketch style in the prompt: misregistered/overshooting outlines, variable stroke widths 3-8, 2-3 wobble control points on long curves, thin pencil pass stroke (width 2-3, opacity 0.45-0.6, offset 1-3px), short hatch lines on hood/under chin, round caps/joins, flat fills; prefer 24-34 elements (max 40). Sanitizer allowlist already passes opacity/stroke-linecap/stroke-linejoin/stroke-width (test added).
- Slow `auto` route handling in api/draw.ts: reroll once when the served model (from response headers or the first SSE event) matches DRAW_SLOW_MODELS (default "glm"); first-byte timeout DRAW_FIRST_BYTE_TIMEOUT_MS (6000) aborts and retries once; upstream 429/5xx before the first byte retries once; after streaming starts, DRAW_STALL_MS (5000) silence or DRAW_MAX_TOTAL_MS (20000) ends the response cleanly. Retries keep one rate-limit slot per click and respect request.signal aborts. Response headers: x-doodle-attempts (1|2) and x-doodle-model (final serving model). Env vars documented in .env.example and README.
- Tests: 73 passed (6 files; +14 new). Updated assertions that encoded the removed near-copy behaviour: tests/api-draw.test.ts anchor tests now assert the style-sheet user message / no assistant turn / pose directive and header (instead of CAT_REFERENCE_INSTRUCTION + assistant HERO_CAT_SVG + CAT_ANCHOR_INSTRUCTION), and tests/prompt.test.ts hero-template test now asserts the family identity and absence of fixed layout wording ("front view", "top ~60%", "bottom ~35%", coordinates, "arm nub"). New tests cover seeded pose chooser, pose override/invalid 400, non-cat unchanged, follow-up face rules, smirk/sketch prompt words, slow reroll (first glm then deepseek, attempts 2), second slow accepted, DRAW_SLOW_MODELS override, first-byte timeout retry, 429/5xx retry, stall clean end, rate limit once per click, and sanitizer opacity/pencil stroke.
- `npm test` — 73 passed. `npm run build` — tsc --noEmit + vite build pass.

## 2026-12-16 — Session 8 (Dec 16 KST)

Time: Session 8 at ~08:00 KST (Dec 16). No live API call was made in this session.
Model: Nexus Auto router (auto[1m]) restricted to Fireworks-hosted models
- Line boil (`src/boil/frames.ts`): pure `buildBoilFrames(svgMarkup, opts?)` returns exactly 3 SVG strings (512x512), each wrapping the sanitized character content in a `<g filter="url(#...)">` with `feTurbulence` (fractalNoise, baseFrequency 0.028, numOctaves 2, seeds 3 / 11 / 23) + `feDisplacementMap` (scale 6, xChannelSelector R, yChannelSelector G); filter ids unique per frame (`boil-f0-s3` etc.). Optional seeds/baseFrequency/numOctaves/scale/offsets/idPrefix/size. Filters are added AFTER sanitizing; the sanitizer allowlist is not weakened and `filter` was removed from the attribute allowlist so model-supplied `<defs>`, `<filter>`, filter primitives and `filter="url(...)"` are stripped (builder also defensively strips them). Stage "Boil" toggle cycles the 3 frames at 8 fps with cleanup on toggle/new generation/unmount.
- Sprite sheet export (`src/export/spritesheet.ts`): `composeSpriteSheetSvg(frames)` -> one 1536x512 SVG with 3 tiles at x=0/512/1024 (transparent default, optional white background, custom tile size); `rasterizeSvgToPng(svg, w, h)` via Image + canvas + Blob with decode wait; `exportSpriteSheet(svg)` -> `{ blob, tiles, sheetSvg, width, height }`. Page button "Export sprite sheet (PNG)" downloads `doodle-live-sheet.png`, disabled until a render exists.
- Boil proof: `?selftest=1` mode (no network/API) in `src/selftest.ts` loads HERO_CAT_SVG, builds frames, composes, runs the real export canvas path, diffs PNG tiles pixel by pixel (max RGBA delta > 16; % of union non-transparent pixels) and writes JSON + PNG data URL into `<pre id="selftest-result">`. `scripts/verify-boil.mjs` (Node 22 ESM, no deps) builds the app, serves `vite preview` on a free port, runs headless Chrome `--headless=new --dump-dom --virtual-time-budget=15000`, writes `docs/sprite-sheet-hero.png` and `docs/boil-verification.md`, retries if the DOM snapshot lands before the async export finishes, fails clearly if Chrome is missing, and exits non-zero if any tile is empty or any pair differs in < 0.5% of character pixels. Known risk noted in the doc: only Chrome verified; Safari/Firefox SVG-filter canvas rasterization may differ.
- Follow-ups and progress UX (`src/App.tsx`, `src/progress.ts`, `src/drawRequest.ts`): "Smirk" / "Grumpy" buttons POST `{ input: "same cat, now smirking" | "same cat, now grumpy", previousSvg }` using the last validated complete SVG; disabled unless a closed `</svg>` drawing exists; shared `runDraw()` with AbortController so a new click cancels the previous request. While busy: ticking elapsed seconds, phase label (waiting for first shape / drawing / finishing), served model from `x-doodle-model`, and "first route was slow - retried" when `x-doodle-attempts` is 2; pose from `x-doodle-pose` shown as a small stage label; replay badge kept. Stream ending without `</svg>` shows "Stopped early - kept the last good drawing." and allows Generate again. HUD keeps click->first shape and click->complete.
- Tests: 99 passed (11 files; +26 new). New tests cover the frame builder (3 distinct valid 512x512 SVGs, seeds 3/11/23, unique filter ids, R/G channels, options, defensive stripping, sanitizer stripping model defs/filters/filter attr), sprite sheet composition (3 tiles at x=0/512/1024, seeds preserved, background/tile size), pure progress/status helpers, follow-up request bodies, and jsdom App tests (meta labels, previousSvg on Smirk/Grumpy, abort-on-new-click, stopped-early status, boil toggle, disabled states).
- Verification: `npm test` — 99 passed. `npm run build` — tsc --noEmit + vite build pass. `node scripts/verify-boil.mjs` — PASS: tiles non-transparent 86142 / 86066 / 86031 px; diffs 0-1 9256/86865 px (10.656%), 0-2 9619/86879 px (11.072%), 1-2 9615/86732 px (11.086%); PNG written to docs/sprite-sheet-hero.png (117029 bytes).


## 2026-12-16 — operator live run and spend

Time: 08:02–08:04 KST. Live run of 8 calls through /api/draw (see docs/model-check.md). Served model for all 8: deepseek-v4p1-flash-1214-ultrafast.
Nexus usage (`nexus claude usage`): Session 7 used 18 calls on deepseek-v4p1-flash-1214-ultrafast (117,898 in / 43,158 out) and 7 calls on glm-5p3 (63,262 in / 863 out, about $0.17). Session 8 used 26 calls on deepseek-v4p1-flash-1214-ultrafast (118,551 in / 40,512 out). The CLI shows n/a for the cost of the 1214 model.

## 2026-12-16 — Nexus rebuild session 1: Vercel shape + labelled replay (server and page)

- Moved the draw handler to `src/server/draw.ts`, exporting named Web handlers `POST` and `GET` (no default export). The Vite dev plugin mounts the same named handlers. `api/draw.ts` is gone.
- Added `scripts/build-api.mjs` (uses Vite's library build) that bundles `src/server/draw.ts` into one committed, self-contained ES module `api/draw.js` exporting only `GET` and `POST`. New npm scripts `build:api` and `check:api`; `check:api` fails when `api/draw.js` is out of date.
- Added `vercel.json`: framework `vite`, output `dist`, `api/draw.js` with `maxDuration: 30` and `supportsCancellation: true`, and CSP / `X-Content-Type-Options: nosniff` / `Referrer-Policy` headers (CSP allows `data:` and `blob:` images for the PNG export).
- Server fallback: any failure before the first byte (missing key, rejected key 401/402/403 without retry, upstream 429/5xx after one retry, connect failure after one retry, first-byte timeout after one retry, slow-route reroll failure, per-IP limit, per-instance global cap) now streams the recorded hero example with `x-doodle-replay: 1` and `x-doodle-replay-reason` instead of an error. Bad input still answers 400; GET answers 405. Fallback logs carry only reason and upstream status, never the key.
- Per-instance limits: 10/min per IP (Vercel headers `x-vercel-forwarded-for`, `x-real-ip` first, then `x-forwarded-for`) and 30/min overall (`DRAW_GLOBAL_MAX_PER_MIN`). The global cap is checked first so a "busy" replay does not spend the caller's per-IP quota. `x-doodle-replay: 1` forces the replay even when a key is configured.
- Page side: new `src/drawStream.ts` (`openDrawStream`, `createRecordedResponse`, `replayReasonSentence`, `fallbackReasonForStatus`). When `/api/draw` answers 429/5xx or cannot be reached, the page plays the bundled recorded example, shows "Recorded example (replay)" plus the reason sentence, and keeps the label on the stage with the drawing until a new drawing replaces it. A 400 still shows its error. `readDrawMeta` now reads `x-doodle-replay-reason`.
- Tests: 136 passed (13 files; +37 new, several existing error-status expectations updated to the new replay behaviour). New `tests/draw-stream.test.ts` and `tests/vercel.test.ts`; added server fallback/rate-limit/logging tests in `tests/api-draw.test.ts` and page replay tests in `tests/app.test.ts`. `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — Nexus rebuild session 2: export pixel check + canvas boil bake

- Added `src/export/displace.ts`: seeded 2D value noise (`valueNoise`, `fbmNoise`) and `displaceImage()` which bakes the line boil directly on an RGBA buffer (nearest-neighbour sampling, edges move at most half the scale, ink colours preserved, empty tiles stay empty).
- Added `src/export/verify.ts`: `diffTiles` (moved from `selftest.ts`) and `verifySpriteSheetPixels()` — a sprite sheet passes only when every tile has character pixels and every pair of tiles differs in at least 0.5% of character pixels (max RGBA channel delta > 16).
- `src/export/spritesheet.ts`: `exportSpriteSheet()` now verifies the rasterized PNG pixels. If SVG filters were ignored (identical tiles), the filtered image cannot be decoded, or the canvas is unreadable, it draws the plain character (`buildPlainTile` / `composePlainSpriteSheetSvg`, no filters) and applies the boil in JavaScript per tile on canvas with the frame seeds [3,11,23]. SVG images fall back from `blob:` URLs to base64 `data:` URLs (`svgToDataUrl`). `mode: 'svg' | 'canvas'` forces one path with no fallback; the default `auto` returns `path: 'svg' | 'canvas'` and the pixel-check `verification`. Transparent by default, white background composited on request.
- Added `src/export/download.ts`: `downloadBlob()` delays `URL.revokeObjectURL` by 60 s (`DOWNLOAD_REVOKE_DELAY_MS`) so Safari can finish starting the download; `App.tsx` export button uses it.
- `src/selftest.ts`: runs the real `exportSpriteSheet()` path, reports which path produced the PNG (`path`), probes both forced paths (`paths.svg` / `paths.canvas`) and checks the decoded PNG pixels.
- `scripts/verify-boil.mjs` and `docs/boil-verification.md`: record the export path used and both probed paths (Chrome: `svg` 10.656–11.086%, `canvas` 14.109–15.446%), fail when the path is missing or the canvas fallback fails.
- Tests: 164 passed (16 files; +28 new in `tests/displace.test.ts`, `tests/export-verify.test.ts`, `tests/export-fallback.test.ts`). `npm run build`, `npm run check:api` and `node scripts/verify-boil.mjs` (headless Chrome, offline) pass.
- Live Fireworks calls: 0.

## 2026-12-16 — Nexus rebuild session 3: per-pose sketches + expression recipes, grumpy default, DRAW_POSE_SKETCH switch

- Added `src/server/rig.ts` (pure, offline): similarity transforms (`compose`, `similarityFromPoints`, `transformPath`, `transformElement` — path/circle only, refuses anything it cannot transform exactly); five expression recipes (grumpy, smirk, happy, surprised, angry) in a canonical face frame with brows, lids and two level pupils 72 px apart, and `readExpression` for English/Korean request text; eight per-pose sketches of the hero cat (three-quarter, sitting, walking, umbrella, peeking, leaning, looking-up, hugging-knees) with distinct head position/tilt and body/limb/prop layouts, jittered per draw with an injectable random source; `findFace` (nose + pupils) and `applyExpression` which replaces only `#eyes` and `#mouth` on the previous drawing's face without drifting.
- Fresh cat prompts in `src/server/draw.ts` now lead with the pose sketch for the chosen pose (`pose` body field by key or index, `x-doodle-pose` header unchanged) and use the expression read from the request text, defaulting to grumpy for cats. `DRAW_POSE_SKETCH=0` switches back to the Dec 16 hero style-sheet prompt.
- Follow-ups now send only the pressed expression's recipe, with its eyes/mouth elements placed on the previous drawing's face (`buildFollowUpInstruction`). The smirk recipe carries the exact example paths from `prompts/system.md`. `scripts/model-check.mjs` loads `buildFollowUpInstruction` from `src/server/draw.ts` via Vite's SSR loader instead of keeping a copy.
- Added optional `scripts/pose-sheet.mjs` (offline headless-Chrome contact sheets) and generated `docs/pose-rigs.png`, `docs/expression-rigs.png`, `docs/followup-dec16.png` (Dec 16 live drawing with Smirk/Grumpy placed on its face). Added `DRAW_POSE_SKETCH=1` to `.env.example`; rebuilt `api/draw.js`.
- Tests: 248 passed (17 files; +84: new `tests/rig.test.ts` with 78 tests and 6 new/updated cases in `tests/api-draw.test.ts`). `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — Nexus rebuild session 4: previousSvg rebuild + the 7 review fixes

- Added `src/server/previous.ts`: `canonicalizeDrawing()` rebuilds a previous drawing from an allowlist of SVG tags and typed attribute values (numbers, lengths, colours, path data, transform lists, identifiers, keywords, `url(#id)` refs), one element per line, using a single left-to-right scan with no backtracking regex. Text, comments, other tags and disallowed attributes are dropped; values are length-bounded and checked against what each attribute can mean (no sentences), attribute names are length-bounded and matched whole (`data-d` never yields `d`; `fill="x"stroke="y"` without a space parses like spaced attributes). Returns null for anything that is not one complete drawing. Hero and pose sketches round-trip unchanged and faces stay findable.
- `POST /api/draw` now canonicalizes `previousSvg` before it goes upstream and answers 400 without calling upstream when it is not a complete drawing; the assistant turn carries only the rebuilt drawing.
- Review fixes: (a) a 200 upstream response with no drawing content (role-only chunk, empty deltas, reasoning only, error event, empty body, non-SSE body) waits for the first drawing delta, retries once, then streams the labelled replay with reason `no-drawing`; (b) the first-byte timeout now also covers waiting for response headers (timer aborts the attempt and rejects the fetch race); (c) previousSvg attribute names/values bounded and typed (see above); (d) verified the instance-cap "busy" replay does not spend the caller's per-IP quota (global cap is checked first; test added); (e) `mentionsCat` matches the whole word `cat`/`cats`, not `caterpillar`, `catfish`, `cattle` or `tomcat`; (f) Smirk/Grumpy follow-up text is now "same character, now smirking/grumpy"; (g) an interrupted follow-up on the page restores the last complete drawing instead of leaving a half-drawn face.
- Page `src/drawStream.ts`: added `no-drawing` replay reason and sentence. Rebuilt `api/draw.js`.
- Tests: 269 passed (19 files; +21 new). New `tests/previous.test.ts` and `tests/review-fixes.test.ts`; added an interrupted follow-up test in `tests/app.test.ts`; updated follow-up text expectations in `tests/draw-request.test.ts`, `tests/app.test.ts` and canonical `previousSvg` expectations in `tests/api-draw.test.ts`. `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — Nexus rebuild session 5: Smirk/Grumpy in replay mode

- Added shared `src/server/replayDrawing.ts` (browser-safe, bundled into the page and the function): `buildReplayDrawing(body)` returns the recorded hero example for a fresh request, or for an expression follow-up (Smirk/Grumpy, English or Korean) the caller's previous drawing with the stored recipe placed on its face via `applyExpression` (only `#eyes` and `#mouth` change). Accepts browser-serialized SVG. When no face can be found (or the request names no expression) it returns the recorded example with `face: null`.
- Server `src/server/draw.ts`: every replay (forced, no-key, key-rejected, rate limit, upstream failures) now streams the shared replay drawing. Expression follow-ups stream the previous drawing with the stored recipe and carry `x-doodle-replay-face: <expression>`; fresh requests and face-less drawings carry no face header.
- Page `src/drawStream.ts`: `openDrawStream` fallbacks (network, 429, 5xx) build the same replay drawing from the request body, stream it with `x-doodle-replay-face` when a face was placed, and expose `replayFace`. `createRecordedResponse` accepts a custom `svg`/`face`. Added `replayFollowUpSentence` ("The live edit could not be made, so the stored <face> face was placed on your drawing instead." / "...so your drawing was kept as it is.").
- `src/progress.ts`: `DrawMeta` gains `replayFace`, read from `x-doodle-replay-face` only when `x-doodle-replay: 1`.
- `src/App.tsx`: a follow-up replay with a stored face shows the previous drawing with that face and the "Replay (stored face)" badge plus the follow-up sentence. A follow-up replay with no face keeps the visitor's drawing (cancels the recorded stream, leaves the stage and labels as they were, and says the drawing was kept plus why).
- Rebuilt `api/draw.js`.
- Tests: 284 passed (20 files; +15 new: new `tests/replay-face.test.ts` with 11 tests, 3 server replay-face tests in `tests/review-fixes.test.ts`, 3 App follow-up replay tests in `tests/app.test.ts`; updated `tests/progress.test.ts` for `replayFace`). `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — Nexus rebuild session 6: no regex lookbehind, deploy runbook, README disclosure, scripts/live-check.mjs

- Added `tests/no-lookbehind.test.ts`: scans every file under `src/` and fails if regex lookbehind syntax appears (Safari before 16.4 cannot parse it, and part of `src/server` is bundled for the page). Confirmed `src/` has none; the test also checks that its detector catches lookbehind in regex literals and `RegExp` strings.
- Added `docs/deploy-vercel.md`: local checks (`npm test`, `npm run build`, `npm run check:api`, `build:api` after server changes, offline `verify-boil` and `live-check --dry-run`), what gets deployed (`dist/` + committed `api/draw.js`), the environment variable table, deploying on Vercel, the one dashboard Vercel Firewall rate-limit rule for `/api/draw` (429 → page replay `http-429`), post-deploy function and page smoke tests, `/?selftest=1` on Safari (macOS/iOS) and Firefox with a results table to fill in, troubleshooting table for every replay reason, and emergency switches (`DRAW_REPLAY=1`, `DRAW_POSE_SKETCH=0`, rollback).
- Updated `README.md` to the current build: `api/draw.js` bundle, server and page replay fallback with `x-doodle-replay`/`-reason`/`-face`, pose sketches + expression recipes (grumpy default) and `DRAW_POSE_SKETCH=0`, `previousSvg` canonicalization, export pixel check + canvas boil bake + `data:` fallback + delayed revoke, per-instance limits (`DRAW_GLOBAL_MAX_PER_MIN`), `/?selftest=1` path reporting, live-check usage, and the deploy runbook link. Added the disclosure verbatim under "Built with Fireworks Nexus": "Fable 5.2 (Claude) reviewed the Dec 16 build and wrote the improvement plan in docs/duet-fable-review.md; the code on main was written through Fireworks Nexus".
- Added `scripts/live-check.mjs`: runs 6 requests through the built `api/draw.js` `POST` — 4 fresh draws of "우비 입은 심술쟁이 고양이" (poses sitting, walking, three-quarter, umbrella), Smirk on the sitting result, Grumpy on the smirking result. Options `--dry-run` (forced replay, no API call), `--max-upstream <n>` (default 10; stops before a request that could pass it, counting a retry as 2 via a fetch wrapper), `--out <dir>` (default `docs/live-test/<date>-live-check`), `--log` (appends call count and purposes to `NEXUS_LOG.md`). Writes each SVG, `summary.md` (served model, attempts, first-byte/total ms, element count, replay headers) and `contact.png` (each fresh draw beside its pose sketch from `src/server/rig.ts`, local headless Chrome). Reads the key only from `FIREWORKS_API_KEY` (the handler does), never prints it. Added `scripts/live-check.d.mts` types and `tests/live-check.test.ts` (option parsing, plan order, budget rule, and a full `--dry-run` subprocess run writing 6 SVGs + summary with 0 upstream calls).
- Verification: `node scripts/live-check.mjs --dry-run --out /tmp/doodle-live-check-dry` — all 6 requests complete via forced replay, 0 upstream calls, `contact.png` rendered; the repo default output directory was not written. `npm test` — 292 passed (22 files; +8 new). `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — live check (scripts/live-check.mjs)

- Mode: live through api/draw.js POST
- Upstream Fireworks calls: 6 (max 10)
- Purposes: fresh sitting (1 call); fresh walking (1 call); fresh three-quarter (1 call); fresh umbrella (1 call); smirk on sitting (1 call); grumpy on smirk (1 call)
- Output: `docs/live-test/2026-12-16-live-check`


## 2026-12-16 — Nexus pose-fix session

- Reworked three pose sketches in `src/server/rig.ts` (umbrella pose and all expression recipes unchanged; hero identity and pose sketches ON by default unchanged):
  - sitting: lowered hip (body bottom at y≈480), body seated on a ground line at y=492, two gray bent legs splayed out past the body sides with feet forward to left and right, curled tail and both arm nubs.
  - walking: real stride with the left leg reaching forward-left and the right leg pushing back-right, the opposite (right) arm swinging forward across the front of the body with the left arm trailing, and three short motion marks trailing behind the body.
  - three-quarter: head rotated -14° and shifted left; the far (right) ear outline, pink ear inside and hood rim are hidden; nose, eyes and mouth are shifted 20 px toward the near side (offset face centerline); narrower body offset behind the head, feet pointing left, tail out to the right.
- `PoseLayout` gains optional `faceOffset` (similarity applied to the face inside the head frame, including the nose element so `findFace`/`applyExpression` stay exact) and `headOmit` (hero head element indices left out). `buildPoseSketch` applies them; the nose element is transformed with `headTransform ∘ faceOffset`.
- Added 3 structural tests in `tests/rig.test.ts` (sitting: lowered body, ground line, splayed legs; walking: stride legs, opposite arm swing, motion marks; three-quarter: hidden far ear, offset face centerline, tilted pupil line, offset body). Regenerated `docs/pose-rigs.png` with `scripts/pose-sheet.mjs`. Rebuilt `api/draw.js`.
- Tests: 295 passed (22 files; +3 new). `npm run build` and `npm run check:api` pass.
- Live Fireworks calls: 0.

## 2026-12-16 — live check (scripts/live-check.mjs)

- Mode: live through api/draw.js POST
- Upstream Fireworks calls: 6 (max 10)
- Purposes: fresh sitting (1 call); fresh walking (1 call); fresh three-quarter (1 call); fresh umbrella (1 call); smirk on sitting (1 call); grumpy on smirk (1 call)
- Output: `docs/live-test/2026-12-16-posefix`

