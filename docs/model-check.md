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
