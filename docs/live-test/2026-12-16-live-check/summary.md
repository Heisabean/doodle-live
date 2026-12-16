# Live check — 2026-12-16

- Mode: live through api/draw.js POST
- Prompt: 우비 입은 심술쟁이 고양이
- Upstream Fireworks calls: 6 (max 10)
- Output directory: `docs/live-test/2026-12-16-live-check`
- contact.png written (186750 bytes)

| # | Request | Pose | Status | Served model | Attempts | First byte (ms) | Total (ms) | Elements | Replay |
| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | fresh-1-sitting | sitting | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1585 | 2741 | 38 | — |
| 2 | fresh-2-walking | walking | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1428 | 2548 | 34 | — |
| 3 | fresh-3-three-quarter | three-quarter | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1087 | 2187 | 33 | — |
| 4 | fresh-4-umbrella | umbrella | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1174 | 2328 | 33 | — |
| 5 | followup-1-smirk | — | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 935 | 1914 | 38 | — |
| 6 | followup-2-grumpy | — | complete | deepseek-v4p1-flash-1214-ultrafast | 1 | 1457 | 2435 | 38 | — |

## Saved files

- `fresh-1-sitting.svg` (38 elements)
- `fresh-2-walking.svg` (34 elements)
- `fresh-3-three-quarter.svg` (33 elements)
- `fresh-4-umbrella.svg` (33 elements)
- `followup-1-smirk.svg` (38 elements)
- `followup-2-grumpy.svg` (38 elements)
- `contact.png`

## Notes

- Every request went through the built `api/draw.js` `POST` handler.
- The key was read from `FIREWORKS_API_KEY` only and never printed.
- `x-doodle-attempts` counts upstream attempts (a retry is 2).
