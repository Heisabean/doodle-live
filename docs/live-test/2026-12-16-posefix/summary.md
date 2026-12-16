# Live check — 2026-12-16

- Mode: live through api/draw.js POST
- Prompt: 우비 입은 심술쟁이 고양이
- Upstream Fireworks calls: 6 (max 10)
- Output directory: `docs/live-test/2026-12-16-posefix`
- contact.png written (201796 bytes)

| # | Request | Pose | Status | Served model | Attempts | First byte (ms) | Total (ms) | Elements | Replay |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | fresh-1-sitting | sitting | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1222 | 2447 | 36 | — |
| 2 | fresh-2-walking | walking | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1643 | 2920 | 37 | — |
| 3 | fresh-3-three-quarter | three-quarter | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1062 | 2218 | 32 | — |
| 4 | fresh-4-umbrella | umbrella | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1483 | 2779 | 36 | — |
| 5 | followup-1-smirk | — | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1244 | 2216 | 36 | — |
| 6 | followup-2-grumpy | — | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1970 | 2214 | 36 | — |

## Saved files

- `fresh-1-sitting.svg` (36 elements)
- `fresh-2-walking.svg` (37 elements)
- `fresh-3-three-quarter.svg` (32 elements)
- `fresh-4-umbrella.svg` (36 elements)
- `followup-1-smirk.svg` (36 elements)
- `followup-2-grumpy.svg` (36 elements)
- `contact.png`

## Notes

- Every request went through the built `api/draw.js` `POST` handler.
- The key was read from `FIREWORKS_API_KEY` only and never printed.
- `x-doodle-attempts` counts upstream attempts (a retry is 2).
