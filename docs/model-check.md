# Model check

How the candidate Fireworks models are compared for Doodle Live's streamed SVG
characters. The harness is `scripts/model-check.mjs`.

## Method

Each model receives the same strict SVG grammar from `prompts/system.md` as the
system prompt and these 10 fixed character prompts, one request each:

1. 우비 입은 심술쟁이 고양이
2. a grumpy cat in a yellow raincoat
3. a sleepy fox wearing a scarf
4. a tiny robot holding an umbrella
5. a happy frog knight with a leaf shield
6. a shy ghost with a lantern
7. an angry penguin chef
8. a cheerful witch girl on a broom
9. a round blue slime monster
10. an old wizard owl with glasses

Requests are streamed (`stream: true`, `max_tokens: 1500`, `temperature: 0.7`).
For every prompt the script records:

- **first element (ms)** — time from request to the first complete drawing
  element, using the same incremental scanner as `src/svg/stream.ts`.
- **total (ms)** — time to the end of the stream.
- **chars / tokens** — response length and completion tokens, when reported.
- **valid** — the final SVG parses against the contract: `viewBox 0 0 512 512`,
  at least 3 shape elements, all five group ids (`head`, `body`, `eyes`,
  `mouth`, `limbs`), balanced `<g>` tags, a closing `</svg>`, and no
  `script`/`foreignObject`/`image`/`use`.

Per-run SVGs and raw measurements are written under `docs/model-check/`; only a
summary table is printed. The folder is a scratch artifact and is not committed.

## Attempt — 2026-12-15

The only available key was the Fireworks Nexus coding-agent key. All 30
requests (3 models × 10 prompts) returned HTTP 403 in roughly 40–230 ms; the
key's model catalog lists only the `auto` router, so it is scoped to Nexus
coding use rather than the app's serverless inference.

| model | requests | result |
| --- | --- | --- |
| `accounts/fireworks/routers/glm-5p3-fast` | 10 | HTTP 403, 0 chars, invalid |
| `accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast` | 10 | HTTP 403, 0 chars, invalid |
| `accounts/fireworks/models/gpt-oss-120b` | 10 | HTTP 403, 0 chars, invalid |

**Conclusion: live check pending a standard Fireworks API key.**

## Candidate models for the next run

- `accounts/fireworks/routers/glm-5p3-fast`
- `accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast`
- `accounts/fireworks/models/gpt-oss-120b`
- `accounts/fireworks/routers/kimi-k3-fast`
- `accounts/fireworks/models/minimax-m3p1-flash`

## Rerun

```bash
FIREWORKS_API_KEY=... node scripts/model-check.mjs \
  accounts/fireworks/routers/glm-5p3-fast \
  accounts/fireworks/routers/deepseek-v4p1-flash-1214-ultrafast \
  accounts/fireworks/models/gpt-oss-120b \
  accounts/fireworks/routers/kimi-k3-fast \
  accounts/fireworks/models/minimax-m3p1-flash
```

The key is read from the environment only. On a non-2xx response the script now
prints the upstream error message (truncated to 200 characters, with `fw_…`
values redacted) so a scoping failure is diagnosable.


## Live test with model `auto` (Dec 15, 2026, ~20:26–20:31 KST)

Approved by Heebin at 20:21 KST: local live test using the Nexus Pro key with model `auto`.
The key was injected inline from the per-project Nexus settings file into the dev server / script environment only. It was never printed or written to the repo.

Route under test: real `POST /api/draw` on the Vite dev server, port 5179. Prompts: hero "우비 입은 심술쟁이 고양이", then follow-up "same cat, now smirking" sent with the previous SVG as an assistant message (`previousSvg`).

### Run A — before the fix (default reasoning on)

| request | served model | status | first shape ms | complete ms | chars | complete elements | ends with </svg> |
|---|---|---|---|---|---|---|---|
| hero-1 | deepseek-v4p1-flash-1017-ultrafast | 200 | 3519 | 3829 | 1300 | 17 | no (cut off) |
| hero-1 → smirk | deepseek-v4p1-flash-1017-ultrafast | 200 | 2386 | 2763 | 1843 | 27 | yes |
| hero-2 | deepseek-v4p1-flash-1017-ultrafast | 200 | 4246 | 4464 | 822 | 9 | no (cut off) |
| hero-2 → smirk | deepseek-v4p1-flash-1017-ultrafast | 200 | — | 3622 | 0 | 0 | no (empty) |
| hero-2 → smirk (retry) | deepseek-v4p1-flash-1017-ultrafast | 200 | n/a | 3263 | 2160 | 28 | no (cut off) |
| hero (curl) | deepseek-v4p1-flash-1017-ultrafast | 200 | n/a | 4111 | 1013 | — | no (cut off) |

Cause: the served model thinks by default. Its `reasoning_content` tokens count against `max_tokens`, so generation ends with `finish_reason: "length"` and the SVG is cut mid-element. A direct capture showed about 4.7k chars of reasoning vs about 2.2k chars of SVG. A direct call with `reasoning_effort: "none"` gave 0 reasoning chars, `stop`, a complete `</svg>`, in about 2 s.

### Run B — after the fix (`reasoning_effort: "none"` sent by default, Nexus session 4)

| request | served model | status | first shape ms | complete ms | chars | complete elements | ends with </svg> |
|---|---|---|---|---|---|---|---|
| live-hero-1 | deepseek-v4p1-flash-1017-ultrafast | 200 | 1936 | 2426 | 1655 | 25 | yes |
| live-hero-1 → smirk | deepseek-v4p1-flash-1017-ultrafast | 200 | 1588 | 2004 | 1741 | 25 | yes |
| live-hero-2 | deepseek-v4p1-flash-1017-ultrafast | 200 | 1578 | 2330 | 2576 | 35 | yes |
| live-hero-2 → smirk | deepseek-v4p1-flash-1017-ultrafast | 200 | 1442 | 1945 | 2620 | 36 | yes |

### Quality (rendered PNGs in docs/live-test/)
- Run B pair 1: a gray cat face with gray pointed ears and yellow raincoat sleeves/hood sides, on a yellow raincoat body. Readable as a cat in a raincoat, but the "grumpy" look is weak (small triangle eyes, tiny mouth). The smirk follow-up keeps the same shapes, colors and pose and changes the eyes to happy closed arcs and the mouth to a smile. It is clearly the same character, but the expression reads as happy rather than a smirk.
- Run B pair 2: a different design. Gray round head, yellow ears, blue jacket over a yellow body. Grumpy look comes from angled brows. The smirk follow-up keeps the design and adds a one-sided smirk mouth plus half-lidded eyes. Same character within the pair.
- Across runs the hero design varies a lot (run A gave a hooded yellow raincoat; run B pair 1 and pair 2 differ). Identity is kept well within a pair through `previousSvg`, but not across fresh generations.
- Style is clean flat vector, but generic. It does not look hand-drawn yet (line boil not implemented).

### Recommendation
Keep `auto` for now, since it is the only model the Pro key accepts, and keep reasoning off. Next: tighten the prompt for a consistent raincoat-cat design and a real smirk, and test whether `auto` ever routes to other models.


## Tuned prompts (Dec 15, 2026, ~20:35 KST)

Nexus session 5 (20:33 KST) rewrote prompts/system.md and src/prompt.ts. Changes: a fixed raincoat-cat template (yellow hood framing a gray face, ears out of the hood, fixed palette, layout anchors, furrowed brows, frown), hand-drawn style rules (round caps and joins, stroke widths 5–7, wobbled curves), and a follow-up rule to copy the previous SVG and edit only #eyes and #mouth. CONTINUATION_INSTRUCTION in api/draw.ts was strengthened to match.

Live run: real `POST /api/draw` on dev port 5179, 3 fresh hero generations, with smirk follow-ups for heroes 1 and 2. 5 calls.

| request | served model | first shape ms | complete ms | chars | elements | complete |
|---|---|---|---|---|---|---|
| tuned-hero-1 | deepseek-v4p1-flash-1017-ultrafast | 1721 | 2430 | 4325 | 38 | yes |
| tuned-hero-1 → smirk | deepseek-v4p1-flash-1017-ultrafast | 1025 | 1937 | 4325 | 38 | yes |
| tuned-hero-2 | deepseek-v4p1-flash-1017-ultrafast | 1615 | 2388 | 3773 | 33 | yes |
| tuned-hero-2 → smirk | **glm-5p3** | 1930 | **11803** | 3773 | 33 | yes |
| tuned-hero-3 | deepseek-v4p1-flash-1017-ultrafast | 1699 | 2401 | 3279 | 31 | yes |

Assessment:
- Consistency is better than the previous run. All 3 heroes are now a yellow hooded raincoat around a gray cat face, with the same palette and composition. Before, the designs varied (no hood, blue jacket, ears outside).
- Remaining variation: hero 1 has rounded ears with pink insides and a small tail. Heroes 2 and 3 have pointed gray ears and a curled tail on the right. Hero 2 has a pink nose and sleepy-looking eyes. Hero 3's face sits lower and its frown is the clearest.
- Grumpiness: hero 1 is clearly grumpy (angled brows, frown). Hero 3 is grumpy (frown, narrowed eyes). Hero 2 reads more sleepy or sad than grumpy.
- Smirk follow-ups: in both pairs the SVG diff shows only the #eyes and #mouth elements changed, so everything else is identical. The eyes became half-lidded with pupils shifted sideways. The mouth became a gently slanted or asymmetric curve. It reads as a mild smirk, not a bold one-sided grin.
- Style: still mostly clean, smooth vector shapes. Round line caps are present, but there is little wobble, hatching or sketch texture. The hand-drawn goal is only partly met.
- Risk: `auto` routed one follow-up to glm-5p3, which took 11.8 s. That breaks the "ultra-fast" story for that request.


## Canonical hero lock (Dec 15, 2026, ~21:14 KST)

Heebin chose docs/live-test/tuned/tuned-hero-1-smirk.svg as the canonical hero. Nexus session 6 (21:12 KST):
- Saved it byte-for-byte as src/examples/hero-cat.svg, exported as HERO_CAT_SVG.
- Replay mode now streams this character (checked locally: the DRAW_REPLAY=1 response equals hero-cat.svg).
- Fresh prompts that mention a cat (cat / 고양이) get the reference SVG as an anchor turn.
- The cat template in the system prompt now describes the reference.

Live run: 3 fresh "우비 입은 심술쟁이 고양이" generations through the real /api/draw on dev port 5179.

| request | served model | first shape ms | complete ms | elements | complete |
|---|---|---|---|---|---|
| locked-hero-1 | deepseek-v4p1-flash-1017-ultrafast | 1311 | 2236 | 38 | yes |
| locked-hero-2 | deepseek-v4p1-flash-1017-ultrafast | 1087 | 1968 | 38 | yes |
| locked-hero-3 | glm-5p3-flash | 1997 | 9582 | 38 | yes |

Result: all 3 are near-copies of the reference. Each has the same 38 elements in the same order, the same palette, and the same features: rabbit-like ears with pink insides, hood ring, gray face, half-lidded sideways eyes, sneering smirk, button raincoat, feet, tail on the right, arm nub on the left. Coordinates differ from the reference by only about 0–4 px, which is invisible at normal size. The contact sheet (reference first) looks identical across all four.
Caveat: because the anchor is so strong, fresh generations are effectively redraws of the reference. Other prompts that mention a cat will also be pulled toward this design.
Latency: glm-5p3-flash took 9.6 s, the second slow `auto` route after glm-5p3 (11.8 s) last time.


## Dec 16 live run after sessions 7–8 (08:02–08:04 KST)

Real `POST /api/draw` on dev port 5179, model `auto`, reasoning off, 8 calls (6 fresh cat drawings, 2 smirk follow-ups). No slow-route reroll triggered (all attempts = 1).

| sample | pose directive | served model | first shape ms | complete ms | elements |
|---|---|---|---|---|---|
| first-1 | sitting | deepseek-v4p1-flash-1214-ultrafast | 1507 | 3729 | 43 |
| first-2 | umbrella | deepseek-v4p1-flash-1214-ultrafast | 1229 | 3554 | 46 |
| first-3 | sitting | deepseek-v4p1-flash-1214-ultrafast | 1756 | 3365 | 40 |
| first-4 | three-quarter | deepseek-v4p1-flash-1214-ultrafast | 2003 | 4207 | 42 |
| first-5 (EN prompt) | walking | deepseek-v4p1-flash-1214-ultrafast | 2035 | 4126 | 41 |
| first-6 | looking-up | deepseek-v4p1-flash-1214-ultrafast | 3591 | 5844 | 43 |
| smirk of first-1 | n/a | deepseek-v4p1-flash-1214-ultrafast | 1869 | 3843 | 42 |
| smirk of first-2 | n/a | deepseek-v4p1-flash-1214-ultrafast | 1763 | 4016 | 46 |

(Element counts include the g tokens. Drawings run longer than before, about 5 KB, so total time is 3.4–5.8 s instead of about 2 s.)

Assessment:
- Same character family in all 6: rabbit-like ears with pink insides, yellow hood ring, gray face, two-button coat, gray feet and tail.
- Variation is real but modest: tail side and shape, arm and umbrella, head size and hood shape, face placement. Body silhouette and front-facing layout are still similar, and the sitting / walking / three-quarter directives are barely visible in the drawings.
- Sketch style is clearly better than the Dec 15 output: wobbly doubled outlines, pencil-pass strokes and hatch lines on the hood.
- Fresh draws already default to a smirk, so the smirk follow-up changes little. The smirk itself is stronger (raised corner, heavy lids, one brow higher), and the follow-ups kept everything else, including the umbrella.
- "심술쟁이" (grumpy) does not show as furrowed brows or a frown on the first draw.

Sprite sheet from a live drawing (first-3): docs/live-test/dec16/sprite-sheet-live.png. 1536x512, rendered by headless Chrome from the project's composeSpriteSheetSvg. Tile-to-tile differing pixels at 8% fuzz: 0–1 8503 (3.2%), 1–2 8770 (3.3%), 0–2 8853 (3.4%) of the 262144-pixel tile, so the boil is visible.
Browser-canvas export self-test (hero cat, real exportSpriteSheet path): 10.7–11.1% of character pixels differ per pair (docs/boil-verification.md).
