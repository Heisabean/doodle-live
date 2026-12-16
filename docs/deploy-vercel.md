# Deploying Doodle Live on Vercel

Doodle Live deploys as a static Vite site (`dist/`) plus one Vercel Function,
`api/draw.js`. The function file is a committed, self-contained ES module
bundled from `src/server/draw.ts`; Vercel runs it without compiling
TypeScript. `vercel.json` sets the Vite build, the function's 30 s limit with
cancellation on client disconnect, and the security headers (CSP,
`X-Content-Type-Options: nosniff`, `Referrer-Policy`).

The app's run-time model is Fireworks `auto` with `reasoning_effort: "none"`.

## 1. Before you deploy (local checks)

Run these on `main` and make sure they pass:

```bash
npm install
npm test                 # vitest, stubbed fetch, no network calls
npm run build            # tsc --noEmit + vite build into dist/
npm run check:api        # fails if api/draw.js is out of date
```

If you changed anything under `src/server/`, `src/prompt.ts`,
`src/examples/hero-cat.ts` (or any module the function imports), rebuild the
bundle and commit it:

```bash
npm run build:api        # rewrites api/draw.js
npm run check:api        # should now print "api/draw.js is up to date."
```

Optional offline checks:

```bash
node scripts/verify-boil.mjs          # headless Chrome, no network
node scripts/live-check.mjs --dry-run # forced replay through api/draw.js POST, no API call
```

Optional live check (real Fireworks calls, at most 10 by default):

```bash
FIREWORKS_API_KEY=... node scripts/live-check.mjs --log
```

It sends 4 fresh draws of "우비 입은 심술쟁이 고양이" (poses sitting, walking,
three-quarter, umbrella), then Smirk on the sitting result and Grumpy on the
smirking result, all through the built `api/draw.js` `POST`. It stops before a
request that could pass `--max-upstream` (default 10; a retry counts as 2).
Outputs (SVGs, `summary.md`, `contact.png`) go to
`docs/live-test/<date>-live-check/` unless `--out <dir>` is given. The key is
read from `FIREWORKS_API_KEY` only and is never printed.

## 2. What gets deployed

| Path | Purpose |
| --- | --- |
| `dist/` | Vite build of the page (created by `npm run build`). |
| `api/draw.js` | Committed function bundle exporting only `GET` and `POST` (Web handlers). Do not edit by hand; run `npm run build:api`. |
| `vercel.json` | Framework `vite`, output `dist`, function `maxDuration: 30`, `supportsCancellation: true`, security headers. |

`vercel.json` must not rewrite or redirect `/api/*`, and the CSP must keep
`img-src` allowing `data:` and `blob:` so the PNG sprite-sheet export works.

## 3. Environment variables

Set these in the Vercel project (Project → Settings → Environment Variables)
for Production (and Preview if you use it). Do **not** prefix the key with
`VITE_` or `NEXT_PUBLIC_`; it must stay server-side only. Never commit `.env`.

| Name | Required | Default | Notes |
| --- | --- | --- | --- |
| `FIREWORKS_API_KEY` | yes for live | — | Server-only. Mark as sensitive. Without it every request streams the labelled replay (`no-key`). |
| `FIREWORKS_MODEL` | no | `auto` | Keep `auto`. |
| `DRAW_MAX_TOKENS` | no | `2500` | Clamped to the hard max 4000. |
| `DRAW_REASONING_EFFORT` | no | `none` | Keep `none`; `default` omits the parameter. |
| `DRAW_SLOW_MODELS` | no | `glm` | Comma-separated substrings of served-model names that trigger a one-time reroll. |
| `DRAW_FIRST_BYTE_TIMEOUT_MS` | no | `6000` | Covers waiting for response headers and the first drawing chunk. |
| `DRAW_STALL_MS` | no | `5000` | Silence after the stream started ends it cleanly. |
| `DRAW_MAX_TOTAL_MS` | no | `20000` | Hard cap; must stay under the function's 30 s limit. |
| `DRAW_GLOBAL_MAX_PER_MIN` | no | `30` | Per-instance cap across all callers (in-memory). |
| `DRAW_REPLAY` | no | — | Leave unset in production. `1` forces the recorded replay for everyone (emergency switch). |
| `DRAW_REPLAY_DELAY_MS` | no | `30` | Delay between replay chunks in ms. |
| `DRAW_POSE_SKETCH` | no | `1` | `0` switches back to the Dec 16 hero style-sheet prompt. |

If the key is missing or rejected (expired, 401/402/403), the function does
not error out: it streams the recorded example with `x-doodle-replay: 1` and a
reason, and the page labels it "Recorded example (replay)". Smirk/Grumpy
follow-ups then show the visitor's own drawing with the stored expression
placed on its face (`x-doodle-replay-face`); if no face can be found the page
keeps the visitor's drawing as it is.

## 4. Deploy

Import the repository in Vercel (or run `vercel --prod` from the repo root).
The build settings come from `vercel.json`:

- Framework preset: Vite
- Build command: `npm run build`
- Output directory: `dist`
- Function: `api/draw.js`, `maxDuration: 30`, `supportsCancellation: true`

No build-time environment variables are needed for the page itself; the key is
read at request time inside the function.

## 5. Vercel Firewall rate-limit rule (dashboard, one rule)

The in-function limits live in instance memory only, so they are a backstop:
10 requests/min per IP and 30 requests/min per instance
(`DRAW_GLOBAL_MAX_PER_MIN`). A real limit in front of the function has to be
made once in the Vercel dashboard, because `vercel.json` cannot create
rate-limit rules (its `mitigate` only does `challenge`/`deny`).

In the Vercel dashboard for the project:

1. Open **Firewall** → **Rules** → **New Rule**.
2. Add a **Rate Limit** rule:
   - Path: `/api/draw` (or a condition matching `/api/draw`)
   - Method: `POST` (optional; GET already answers 405)
   - Count by: IP address
   - Limit: `10` requests per `60` seconds (adjust if needed)
   - Action: respond with `429` (the firewall's default rate-limit response)
3. Save and enable the rule.

Notes:

- Hobby includes one firewall rule and a monthly allowance of allowed requests;
  check the current plan limits in the dashboard before relying on more rules.
- WAF rate-limit counters are per region, so the effective limit is roughly
  this value times the number of regions serving traffic.
- Blocked requests receive `429` before reaching the function. The page turns
  that into the recorded replay with reason `http-429`; an expression follow-up
  keeps the visitor's drawing with the stored face placed on it.
- The in-function limits stay in place as a second layer.

## 6. Post-deploy checks

### Function smoke tests

```bash
URL=https://<your-deployment>

# Live request: expect 200, text/plain stream ending in </svg>
curl -i -sS -X POST "$URL/api/draw" \
  -H 'content-type: application/json' \
  -d '{"input":"우비 입은 심술쟁이 고양이","pose":"sitting"}' | head -40

# Bad body: expect 400 JSON
curl -i -sS -X POST "$URL/api/draw" \
  -H 'content-type: application/json' -d '{not json'

# GET: expect 405
curl -i -sS "$URL/api/draw"
```

On a live response, check the headers:

- `x-doodle-model`: the served model (e.g. a deepseek/glm route).
- `x-doodle-attempts`: `1` or `2` (2 means a reroll/retry happened).
- `x-doodle-pose`: the chosen pose key for fresh cat draws.
- No `x-doodle-replay` header. If it is present, the function fell back to
  the replay: `x-doodle-replay-reason` says why (`no-key`, `key-rejected`,
  `upstream-429`, `upstream-5xx`, `connect-failed`, `first-byte-timeout`,
  `no-drawing`, `slow-model`, `rate-limit`, `busy`, `forced`, `upstream-error`).

To force a replay on demand without changing the key, send the header
`x-doodle-replay: 1` on a POST; it should return the recorded hero SVG with
`x-doodle-replay-reason: forced`.

### Page checks

1. Open the deployment, click **Generate** with the default prompt. The cat
   draws shape by shape; the HUD shows click→first shape and click→complete;
   the pose label matches the pose sketch used for that draw.
2. Press **Smirk**, then **Grumpy**. Only the eyes and mouth change on the same
   drawing; the response is a live edit unless the key/limits are unavailable.
3. Press **Export sprite sheet (PNG)** and confirm the downloaded 1536×512 PNG
   has 3 visibly different boil frames.
4. Open the page with a broken/removed key (or send `x-doodle-replay: 1` via a
   proxy) to confirm the "Recorded example (replay)" badge, the reason
   sentence, and that Smirk/Grumpy in replay mode show the stored face on the
   visitor's drawing (`x-doodle-replay-face`).

### Export self-test on real browsers

`/?selftest=1` runs the real PNG export path offline (no network, no API) and
reports which path produced the sheet (`svg` SVG-filter path or `canvas`
JavaScript boil baked on canvas), both probed paths, and the pixel-diff
percentages.

Chrome has already been recorded in `docs/boil-verification.md`. Still to do
on the deployed URL (or `npm run preview` locally):

| Browser | URL | Date | Path used (`svg`/`canvas`) | Diff % (min pair) | Result |
| --- | --- | --- | --- | --- | --- |
| Chrome (macOS) | local `verify-boil.mjs` | 2026-12-16 | `svg` | 10.656% | PASS (recorded) |
| Safari (macOS) | `https://<deployment>/?selftest=1` | | | | |
| Safari (iOS) | `https://<deployment>/?selftest=1` | | | | |
| Firefox | `https://<deployment>/?selftest=1` | | | | |

Record the results in the table in `docs/boil-verification.md` (and here if
you like). On a browser that ignores SVG filters in `<img>` rasterization the
page is expected to report path `canvas` and still PASS; a FAIL or an error
message means the export fallback needs a look. Also check the PNG download
itself on Safari and Firefox (the download URL is revoked after 60 s so Safari
can start the save).

## 7. When something goes wrong

| Symptom | What to check |
| --- | --- |
| Everyone sees "Recorded example (replay)" with `no-key` | `FIREWORKS_API_KEY` is missing from the Vercel environment (Production scope) or the deployment was built before it was added; redeploy after adding it. |
| Replay reason `key-rejected` (401/402/403) | Key expired or revoked (the Nexus key expires 2026-12-22). Set a new key in Vercel and redeploy. The page keeps working in replay mode, including Smirk/Grumpy stored-face follow-ups. |
| Replay reason `upstream-429` / `upstream-5xx` | Fireworks is rate-limiting or failing; the function already retries once. Check Fireworks status/usage; the page stays usable via replay. |
| Replay reason `first-byte-timeout` / `no-drawing` / `connect-failed` | Upstream is slow, returning empty 200s, or unreachable. Check Vercel function logs; raise `DRAW_FIRST_BYTE_TIMEOUT_MS` only if the route is reliably slower than 6 s. |
| Replay reason `rate-limit` / `busy` | In-function per-IP or per-instance limit hit. Adjust `DRAW_GLOBAL_MAX_PER_MIN` or the Vercel Firewall rule; wait a minute and retry. |
| Page shows replay reason `http-429` | The Vercel Firewall rule answered 429. Check the rule's path/method/limit in the dashboard; the page fallback is expected behaviour. |
| Page shows replay reason `http-5xx` / `network` | The function crashed or did not respond. Check Vercel → Project → Logs and the deployment build; verify `api/draw.js` is the current bundle (`npm run check:api` locally). |
| Poses look like the front-facing hero again | The model is not following the pose sketch; set `DRAW_POSE_SKETCH=0` in Vercel to return to the Dec 16 style-sheet prompt and redeploy, or inspect the live-check `contact.png`. |
| `api/draw.js` stale / function runs old code | Run `npm run build:api`, commit `api/draw.js`, and redeploy. `npm run check:api` and `tests/vercel.test.ts` catch drift. |
| Export PNG has 3 identical tiles | Open `/?selftest=1` and check the reported path; see `docs/boil-verification.md`. |
| Need to take the site off live calls immediately | Set `DRAW_REPLAY=1` in Vercel (everyone gets the labelled recorded replay, no upstream calls), or redeploy the previous deployment from Vercel → Deployments → Promote/Rollback. |

Function logs only carry `[draw] fallback replay reason=<reason>
status=<upstream status>`; the key, the prompt and the request body are never
logged. Use Vercel → Project → Logs to see fallback reasons in production.

## 8. After the final live check

The operator's one-command live check (at most 10 upstream calls):

```bash
FIREWORKS_API_KEY=... node scripts/live-check.mjs --log
```

Review `docs/live-test/<date>-live-check/summary.md` and `contact.png`, then
commit the output directory and the `NEXUS_LOG.md` entry.
