# Nexus rebuild spec (Dec 16, 2026)

This file tells the Nexus-connected Claude Code sessions what to build on `main`.

## Where the design comes from (disclosed)

Claude Fable 5.2 reviewed the Dec 16 build and wrote the improvement plan in `docs/duet-fable-review.md` (sections 1-6 are the plan, section 7 records what a reference implementation on a separate branch achieved). Fable's work is credited as review and design only. **All code on `main` must be written in these Nexus sessions.**

## Hard rules for every session

- Work on branch `main` only. Commit locally with clear messages. No push, no remotes, no merge, no branch switching.
- Do **not** open, diff, show, cherry-pick, check out or copy anything from the `duet-fable` branch (no `git show duet-fable:...`, no `git diff ...duet-fable`, no `git checkout duet-fable -- ...`). Write the code yourself from this spec and the memo. Reading `docs/duet-fable-review.md` and this file is allowed and expected.
- Do not read `.env` or any `.env*` file except `.env.example`. Do not read or modify `../.nexus-claude/` or `~/.claude/settings.json`. Never print, log or commit any API key. Do not touch anything under `~/WorkSpace`.
- No live Fireworks calls in sessions 1-6 (tests must stub `fetch`). The one live check happens in a separate final session.
- Keep the app's run-time model Fireworks `auto` with `reasoning_effort: "none"`.
- Do not end your turn to wait for background tasks; run everything in the foreground.
- At the end of each session: `npm test` and `npm run build` pass (plus `npm run check:api` once it exists), append a `NEXUS_LOG.md` entry titled `## 2026-12-16 — Nexus rebuild session N: <topic>` (what changed, test count, live calls: 0), then commit on `main`.

## Session plan (in order)

1. **Vercel shape + labelled replay.** Move the handler to `src/server/draw.ts` exporting named Web handlers `POST` and `GET` (no default export). Add `scripts/build-api.mjs` that bundles it into one committed JavaScript file `api/draw.js` (npm scripts `build:api` and `check:api`; `check:api` fails when `api/draw.js` is out of date, and a test checks it). Add `vercel.json` (framework vite, output dist, functions api/draw.js maxDuration 30 + supportsCancellation, CSP / nosniff / referrer headers). Any failure before the first byte (no key, 401/402/403, upstream 429/5xx after one retry, connect failure, first-byte timeout, own rate limit) streams the recorded example instead, with headers `x-doodle-replay: 1` and `x-doodle-replay-reason`. Bad input still answers 400. Logs carry only reason and status, never the key. Page side: when `/api/draw` answers 429/5xx or cannot be reached, play the bundled recorded example; show "Recorded example (replay)" plus the reason until a new drawing replaces it. Per-instance rate limits: 10/min per IP (Vercel IP headers first), 30/min overall (`DRAW_GLOBAL_MAX_PER_MIN`).
2. **Export safety.** After drawing the sprite sheet on canvas, check the PNG pixels (tiles non-empty and actually different from each other). If SVG filters were not applied, or the image/canvas path fails, bake the boil in JavaScript on canvas (displacement from seeded noise). Delay `URL.revokeObjectURL` until after the download starts. `?selftest=1` reports which path was used. Update `scripts/verify-boil.mjs` and `docs/boil-verification.md`.
3. **Pose sketches + expressions.** In `src/server/rig.ts`, build 8 per-pose sketches of the hero cat (three-quarter, sitting, walking, umbrella, peeking, leaning, looking-up, hugging-knees) with different head position/tilt and body/limb layout, jittered per draw with an injectable random source. Fresh cat requests lead with the sketch for the chosen pose (body field `pose` by key or index, header `x-doodle-pose`). Expression recipes (grumpy default, smirk, happy, surprised, angry) as eye/mouth shapes; read the expression from the request text, default grumpy for cats. Follow-ups send only the pressed expression's recipe, placed on the previous drawing's face. `DRAW_POSE_SKETCH=0` switches back to the Dec 16 style-sheet prompt. Optional: `scripts/pose-sheet.mjs` renders an offline contact sheet of the sketches.
4. **previousSvg + review fixes.** Rebuild `previousSvg` from allowed SVG tags and typed attribute values before it goes upstream (no free text, linear-time scan). Then the 7 review fixes: (a) a 200 with no drawing in it (role-only chunk, error event, empty/non-SSE body, reasoning only) waits for the first drawing piece, retries once, then replays; (b) the first-byte timeout also covers waiting for response headers; (c) previousSvg attribute names length-bounded and values checked against what the attribute can mean; (d) a "busy" replay must not use up the caller's per-IP quota; (e) 'caterpillar', 'catfish', 'cattle' are not cat prompts; (f) Smirk/Grumpy request text must not say "cat" for non-cat characters; (g) an interrupted follow-up goes back to the last complete drawing.
5. **Replay follow-ups.** When no live edit can be made, an expression follow-up returns the caller's previous drawing with the stored recipe placed on its face (header `x-doodle-replay-face`), from the function and from the page's own fallback (shared module, e.g. `src/server/replayDrawing.ts`). If no face can be found, the page keeps the visitor's drawing.
6. **Polish + docs + live-check script.** No regex lookbehind anywhere under `src/` (older Safari) with a guard test. `docs/deploy-vercel.md` runbook (local checks, env vars, one Vercel Firewall rate-limit rule made in the dashboard, post-deploy checks incl. `?selftest=1` on Safari/Firefox). README update with this disclosure verbatim: "Fable 5.2 (Claude) reviewed the Dec 16 build and wrote the improvement plan in docs/duet-fable-review.md; the code on main was written through Fireworks Nexus". Add `scripts/live-check.mjs`: runs through the built `api/draw.js` `POST`; plan = 4 fresh draws of "우비 입은 심술쟁이 고양이" with poses sitting, walking, three-quarter, umbrella, then Smirk on sitting and Grumpy on the smirking result; options `--dry-run` (forced replay, no API call), `--max-upstream <n>` (default 10; stop before a request that could pass it, counting a retry as 2), `--out <dir>` (default `docs/live-test/<date>-live-check`), `--log` (append call count and purposes to NEXUS_LOG.md); writes each SVG, `summary.md` (served model, attempts, first-byte/total ms, element count) and `contact.png` (each fresh draw beside its pose sketch, rendered with local headless Chrome). It reads the key only from `FIREWORKS_API_KEY` and never prints it. Verify only with `--dry-run`.

## Reference: commit messages from the design branch (behaviour descriptions only)

- **add duet-fable review memo**


- **move the draw handler to src/server and fall back to labelled replay**

Export POST/GET Web handlers (no default export) and replace the error
responses before the first byte with the recorded example: missing key,
rejected key (401/402/403), upstream 429/5xx, connection failures,
first-byte timeouts, the per-IP limit and a new per-instance cap. Each
replay carries x-doodle-replay-reason; bad input still answers 400.


- **ship /api/draw as a built JavaScript function with vercel.json**

api/draw.js is bundled from src/server/vercel.ts and committed, so the
deploy needs no TypeScript compile and has no relative imports. Tests
check the bundle is fresh, self-contained and exports only GET/POST, and
exercise it with Web Requests. vercel.json sets the Vite build, a 30 s
function limit, cancellation on disconnect and security headers.


- **play the recorded example on the page when /api/draw cannot answer**

A 429 (platform firewall), any 5xx or an unreachable function now plays
the bundled recorded example with the replay badge and one sentence that
says why; a 400 still shows its error. The badge and pose label stay with
the drawing on the stage, a follow-up that stops early returns to the
previous complete drawing, follow-ups say "same character", and
?replay=1 asks the server for the recorded example.


- **check exported sprite sheet pixels and bake the boil on canvas when SVG filters fail**

The PNG export drew an SVG with feTurbulence filters into a canvas and
trusted the result, which is only verified in Chrome. It now reads the
pixels back, and when the image fails, the canvas is unreadable, a tile is
empty or the tiles are identical it draws the plain character and applies
the boil in JavaScript. SVG images fall back from blob: to data: URLs and
the download URL is revoked late for Safari.

?selftest=1 reports all three paths; Safari and Firefox still need a real
browser run (listed in docs/boil-verification.md).


- **draw fresh cats from per-pose sketches and place expression recipes on the face**

The live model redrew the front-facing hero it was shown as a style sheet
for every pose, and that hero already smirks. Fresh cat requests now lead
with a pose sketch built in src/server/rig.ts: the hero's own head moved
into the pose, a body, limbs and props laid out for it, and the eyes and
mouth of the expression the request names (grumpy by default).

Expression follow-ups name one recipe instead of always the smirk, and the
recipe is placed on the previous drawing's face (nose and pupils) so Smirk
and Grumpy each give a clearly different face without moving anything else.

DRAW_POSE_SKETCH=0 switches back to the earlier style-sheet prompt.
Checked offline only: docs/pose-rigs.png, docs/expression-rigs.png and
docs/followup-dec16.png (scripts/pose-sheet.mjs). scripts/live-check.mjs
runs the final live confirmation in at most 10 upstream calls.


- **rebuild previousSvg from allowed SVG tags before replaying it to the model**

previousSvg was only checked for type and length and then sent upstream as
the model's own earlier answer, so a caller could put 20,000 characters of
free text into that turn. It is now rebuilt from the tags and attributes
the page sanitizer allows, one element per line; text, comments, other tags
and sentence-like attribute values are dropped, and anything that is not a
complete drawing is a 400.


- **add the Vercel deploy runbook and bring the README up to date**

docs/deploy-vercel.md: pre-deploy checks, environment variables, the
firewall rate-limit rule that has to be made in the dashboard, smoke tests,
the Safari/Firefox selftest still to run, and what to do when something
goes wrong. README and .env.example cover the function bundle, replay
fallback, pose sketches, export fallback and the new variables.


- **fix review findings and make Smirk/Grumpy work without a live call**

Findings from an independent read of 047a6ad..HEAD:
- A 200 from upstream with no drawing in it (role-only chunk, error event,
  empty or non-SSE body, reasoning only) became an empty live stream. The
  handler now waits for the first piece of drawing, retries once and then
  falls back to the labelled replay.
- fetch() had no timeout before the response headers. The first-byte budget
  now covers the headers too.
- The previousSvg scan was quadratic on hostile input and let sentence-like
  attribute values through. Names are length-bounded and every value is
  checked against what its attribute can mean.
- A 'busy' replay used up the caller's own per-IP quota.
- 'caterpillar', 'catfish' and 'cattle' counted as cat prompts.

Replay follow-ups: when no live edit can be made, an expression follow-up
returns the caller's previous drawing with the stored recipe on its face
(x-doodle-replay-face), from the function and from the page's own fallback.
With no face to place, the page keeps the visitor's drawing instead of
replacing it with the recorded example.


- **keep regex lookbehind out of src so older Safari can load the page**

Safari before 16.4 cannot parse a lookbehind, and part of src/server is
bundled for the page (the replay drawing). The attribute scan in
previous.ts reads the same input the same way: a leading group stands in
for the lookbehind and the closing quote is looked at, not consumed. A
test fails if a lookbehind comes back anywhere under src/.


- **record the results, the live-call count and replay follow-ups in the docs**

NEXUS_LOG.md: 0 live Fireworks calls in this session, why, and the one
command left for the operator. docs/duet-fable-review.md: results
section. README and the deploy runbook: Smirk/Grumpy in replay mode and
the x-doodle-replay-face header.


- **record the Dec 16 live check of the pose-sketch prompts**

7 upstream calls for 6 requests, all complete; layout match 0.94-0.95
against the pose sketches and follow-ups kept all 29 non-face elements.



## Reference: test names from the design branch

Write your own tests; these names describe the behaviour to cover.

#### tests/api-draw.test.ts (new cases in existing file)
  - continuation rules limit the edit to eyes and mouth
  - spells out the requested expression and places it on the previous face
  - model-check uses the same follow-up instruction instead of a copy
  - draws the default grumpy face unless the request names another expression
  - jitters the pose sketch per draw, repeatably for one random source
  - switches back to the hero style sheet with DRAW_POSE_SKETCH=0
  - falls back to the labelled replay when the API key is missing
  - falls back to the labelled replay when upstream keeps answering 429
  - falls back to the labelled replay when upstream keeps answering 5xx
  - falls back to the labelled replay without a retry when the key is rejected
  - falls back to the labelled replay when the upstream request fails to connect
  - logs only the reason and status of a fallback, never the key
  - forces the replay when the caller sends x-doodle-replay: 1, even with a key
  - still answers 400 for bad input instead of masking it with a replay
  - caps live calls per instance and replays beyond the cap
  - reads the client IP from the Vercel headers first
  - leads a fresh cat prompt with a pose sketch for the chosen pose
  - falls back to the labelled replay when both attempts time out before the first event

#### tests/app.test.ts (new cases in existing file)
- **App replay fallback**
  - labels a server replay and says why
  - shows no replay label for a live drawing
  - plays the bundled recorded example when /api/draw answers 429
  - plays the bundled recorded example when /api/draw answers 5xx
  - plays the bundled recorded example when the request cannot connect
  - shows the error, not a replay, when the request itself is invalid
  - keeps the replay label on the stage until a new drawing replaces it
  - returns to the previous complete drawing when a follow-up stops early
- **App follow-ups when no live edit can be made**
  - keeps the drawing when a follow-up comes back as a plain recorded example
  - shows the last drawing with the stored face when the firewall answers 429

#### tests/displace.test.ts (new file)
- **value noise**
  - stays in [0, 1) and is deterministic
  - is continuous across lattice cells
  - changes with the seed
  - keeps the octave sum in [0, 1) and is flat without octaves
- **displaceImage**
  - rejects a buffer that does not match the size
  - leaves an empty tile empty
  - returns the source unchanged when the scale is 0
  - is deterministic per seed and differs between seeds
  - moves edges by at most half the scale and keeps the ink colour
  - gives three tiles that pass the sprite sheet pixel check

#### tests/draw-stream.test.ts (new file)
- **recorded example on the page**
  - streams the canonical hero one complete line at a time
  - stops when the request is aborted
  - maps statuses to a fallback reason, except for bad requests
  - has a sentence for every reason and a default
- **openDrawStream**
  - returns the live stream and its labels
  - falls back to the recorded example on 429, 5xx and network errors
  - throws a readable error for a bad request
  - passes an abort through instead of replaying
  - asks the server for the replay when forced

#### tests/export-fallback.test.ts (new file)
- **exportSpriteSheet fallback**
  - uses the SVG filter path when the tiles come out different
  - bakes the boil on the canvas when the browser ignores the filters
  - bakes the boil on the canvas when the filtered image taints the canvas
  - loads the SVG from a data: URL when blob: images are refused
  - reports an error when no SVG image can be decoded
  - reports an error when the page cannot read even the plain drawing
  - does not fall back when one path is asked for by name
  - keeps the sheet transparent by default and fills it on request
- **export helpers**
  - builds a plain tile without any filter
  - encodes an SVG as a data: URL that decodes back
  - keeps the download URL alive until well after the click

#### tests/export-verify.test.ts (new file)
- **sprite sheet pixel check**
  - passes when every tile has the character and every pair differs
  - fails when the tiles are identical (filters were ignored)
  - fails when one tile is empty
  - fails on a fully transparent sheet
  - ignores channel differences up to the threshold
  - needs at least the minimum share of changed pixels

#### tests/no-lookbehind.test.ts (new file)
- **source the page may load**
  - has no regex lookbehind

#### tests/previous.test.ts (new file)
- **canonicalizeDrawing**
  - returns the recorded hero and every pose sketch unchanged
  - puts a browser-serialized drawing on one element per line
  - drops text, comments, other tags and unsafe attributes
  - does not let attribute values carry sentences
  - checks every value against what its attribute can mean
  - stays fast on input built to make the scan backtrack
  - returns null for anything that is not a complete drawing
  - keeps the face findable after canonicalizing
- **POST /api/draw previousSvg**
  - answers 400 without calling upstream when previousSvg is not a drawing
  - sends the model only the drawing, never text around it
- **attribute names and the characters around them**
  - reads attributes written without a space between them like spaced ones
  - does not read an attribute out of the middle of a longer name

#### tests/replay-face.test.ts (new file)
- **replayDrawing**
  - shows the recorded example for a fresh request
  - puts the stored face on the previous drawing for an expression follow-up
  - accepts the drawing the way a browser serializes it
  - gives the recorded example and no face when it cannot place one
- **replay messages**
  - says what is shown instead of a live edit
  - reads the stored face from the response headers only for a replay
- **page-side replay of a follow-up**
  - puts the stored face on the drawing when the function cannot be reached
  - does the same when the firewall answers 429
  - still plays the recorded example for a fresh request

#### tests/review-fixes.test.ts (new file)
- **upstream answers 200 without a drawing**
  - draws live when the retry has a drawing
  - waits past a role-only first chunk for the drawing
- **upstream never sends response headers**
  - gives up after the first-byte budget on both attempts
- **rate limit accounting**
  - does not charge a caller for requests the full instance turned away
- **cat prompts**
  - matches the word cat, not words that start with it
- **replay for an expression follow-up**
  - puts the stored face on the previous drawing
  - does the same when the key is no longer accepted
  - answers with the plain recorded example when it cannot place a face

#### tests/rig.test.ts (new file)
- **transforms**
  - builds a similarity that moves one point onto another
  - composes inner first, then outer
  - bakes a transform into path and circle coordinates
  - refuses shapes it cannot transform exactly
- **expression recipes**
  - %s has brows, lids and two level pupils 72 px apart
  - draws grumpy with the mouth corners down and smirk with one corner up
  - shares no element between any two expressions
  - matches the example paths in the system prompt
  - reads the expression in "%s"
- **pose sketches**
  - covers exactly the poses the handler can pick
  - %s follows the drawing grammar for every expression
  - %s stays inside the canvas under any jitter
  - %s survives the page sanitizer with every element
  - lays every pose out differently from the front-facing hero and from each other
  - keeps the jitter small
- **face frame**
  - finds the face of the recorded hero
  - recovers the face of the %s sketch
  - places a new expression where the %s sketch would draw it
  - does not drift when Smirk and Grumpy are pressed again and again
  - applies a stored expression to the %s sketch and nothing else
  - does not apply an expression without a face or without both groups
  - gives up instead of guessing

#### tests/vercel.test.ts (new file)
- **vercel.json**
  - builds the Vite app into dist
  - configures exactly the functions that exist under api/
  - gives the function more time than its own hard cap and enables cancellation
  - does not rewrite /api away and keeps the export paths allowed by the CSP
- **api/draw.js (the deployed function)**
  - is a fresh build of src/server/vercel.ts
  - is one self-contained ES module with no TypeScript or relative imports
  - exports Web handlers the way the Vercel Node.js runtime expects
  - POST takes a Web Request and returns a streaming Web Response
  - proxies a live upstream stream through the built function
  - switches to the labelled replay when the key has expired
  - answers 400 for a bad body and 405 for GET