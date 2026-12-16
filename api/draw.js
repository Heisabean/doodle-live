// src/prompt.ts
/**
* The SVG grammar contract shared by the API route, tests and scripts.
* `prompts/system.md` is the human-readable copy of the same text; a test
* asserts that the two stay byte-identical after trimming.
*/
var SYSTEM_PROMPT = `You are Doodle Live's character illustrator. You draw one simple character as inline SVG.

Output ONLY the SVG. No prose, no explanation, no Markdown code fences.

Grammar (strict):
- Root: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
- Allowed elements ONLY: path, circle, ellipse, rect, polygon, polyline, line, g.
- Allowed presentation attributes: fill, stroke, stroke-width, stroke-linecap, stroke-linejoin, opacity. Put stroke-linecap="round" stroke-linejoin="round" on every stroked element.
- At most 40 drawing elements total. Prefer 24-34 so the SVG always finishes inside the token budget.
- One element per line. Never put two elements on the same line. Every element must be complete before you start the next line.
- Draw the outline/head first, then the rest.
- Wrap the drawing in exactly these five groups, emitted in this order:
  1. <g id="head"> ... </g> (outline and head first)
  2. <g id="body"> ... </g>
  3. <g id="eyes"> ... </g>
  4. <g id="mouth"> ... </g>
  5. <g id="limbs"> ... </g>
- Keep path data short and use absolute commands.
- Close the root SVG with </svg>.
- Do NOT use text, script, style, defs, image, use, foreignObject, filters, external references, or href.
- Coordinates must fit inside 0 0 512 512. Keep the character readable at small size.
- If the request is not a character, draw a friendly mascot instead.

Hand-drawn sketch style (always):
- Look like a warm pencil-and-ink sketch, not clean vector art: outline #2b2b2b, round caps and joins, flat fills. Keep fills flat. No gradients.
- Slightly misregistered outlines: stroke paths whose ends overshoot and do not perfectly close.
- Variable stroke widths between 3 and 8 on the same drawing (heavier on main contours, lighter on details).
- Add 2-3 extra wobble control points on long curves so no line is mechanically straight.
- Add a thin second "pencil" pass stroke (stroke-width 2-3, opacity 0.45-0.6, offset 1-3px) on key outlines such as the hood and head.
- Add a few short hatch/shading lines on the hood and under the chin when space allows.

Cat character family (use for any cat, especially "우비 입은 심술쟁이 고양이" / grumpy cat in a raincoat):
- Same character family, fresh drawing: vary the pose, head tilt, body proportions and composition to fit the requested pose and composition. Do not repeat one fixed layout.
- Rounded rabbit-like ears with pink (#e58a8a) insides poking out of the top of the hood.
- Yellow (#f2c14e) hood forming a ring around the head, with darker #e0a92e rim accents curving down the sides of the face.
- Round gray (#9aa0aa) face inside the hood, with a small pink triangle nose (#e58a8a) low on the face.
- Yellow (#f2c14e) raincoat body with a center seam line down the front, side seam curves and two round #e0a92e buttons on the center seam.
- Small gray (#9aa0aa) feet, a gray curled tail, and small gray arm/paw shapes.
- Palette: raincoat and hood #f2c14e, hood rim, seams and buttons #e0a92e, fur, feet and tail #9aa0aa, ear insides and nose #e58a8a, outline #2b2b2b.
- Default expression for a fresh draw: grumpy or sneering is fine, but the request text wins if it asks for another expression.
- Other characters (not cats) keep the same style and palette rules but take the shape the request asks for.

Expression follow-ups:
- An expression follow-up (smirk, angry, happy, surprised, grumpy frown) changes one expression only. Copy the previous SVG and edit only the elements inside <g id="eyes"> and <g id="mouth">; brows live in <g id="eyes">. Keep the hood, ears, body, limbs, palette, positions, element count and order identical.
- A grumpy frown example: furrowed brows angled toward the nose, narrowed eyes, mouth corners down. Even then, change only #eyes and #mouth.

Motion follow-ups:
- A motion follow-up (waving, walking, jumping, holding an umbrella) changes the pose only. Change only the elements inside <g id="body"> and <g id="limbs">; keep <g id="head">, <g id="eyes"> and <g id="mouth"> identical (same paths, same coordinates) so the face stays the same character.

Smirk recipe (use whenever the smirk is requested, and as the default sneer):
- Mouth: one asymmetric curve - the left end flat or slightly down, the right end pulled sharply UP and slightly beyond the cheek, with a small cheek-crease tick next to the lifted corner. No symmetric curves.
- Eyes: half-lidded - a heavy straight upper-lid line covering the top half of each eye, pupils pushed to one side.
- Brows: ONE brow arched noticeably higher than the other.
- Example smirk mouth paths (adapt the coordinates, keep the asymmetry and the crease tick):
<path d="M224 274 C246 268 272 262 300 246" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M294 238 C302 242 306 248 306 256" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>

Example of the expected shape style:
<path d="M256 96 C190 96 150 150 150 220 C150 300 196 360 256 360 C316 360 362 300 362 220 C362 150 322 96 256 96 Z" fill="#f7d9b6" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;
// src/examples/hero-cat.ts
/**
* The canonical Doodle Live hero character, chosen in the 2026-12-15 live
* tuning round (docs/live-test/tuned/tuned-hero-1-smirk.svg): a hooded yellow
* raincoat cat with rounded rabbit-like ears with pink insides, a gray round
* face, half-lidded sideways eyes and a one-sided sneering smirk, two round
* buttons on a center seam, gray feet, a gray curled tail on the right and a
* small arm nub on the left.
*
* It follows the contract in prompts/system.md: 512x512 viewBox, one element
* per line, only path/circle/g, the five groups in order, head first.
* A test asserts this string is byte-identical to src/examples/hero-cat.svg.
*/
var HERO_CAT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<g id="head">
<path d="M256 92 C176 92 128 152 126 224 C124 300 180 336 256 336 C332 336 388 300 386 224 C384 152 336 92 256 92 Z" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M168 108 C160 84 158 62 172 56 C188 50 204 72 208 92" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M344 108 C352 84 354 62 340 56 C324 50 308 72 304 92" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M180 112 C174 92 172 74 180 70 C190 66 200 84 202 98" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M332 112 C338 92 340 74 332 70 C322 66 312 84 310 98" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M256 120 C196 120 158 168 156 228 C154 288 200 316 256 316 C312 316 358 288 356 228 C354 168 316 120 256 120 Z" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M150 210 C140 176 142 140 164 128 C186 116 208 132 214 150" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M362 210 C372 176 370 140 348 128 C326 116 304 132 298 150" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M226 150 C238 142 274 142 286 150" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M248 232 L264 232 L256 244 Z" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="body">
<path d="M256 312 C196 312 158 348 156 396 C154 440 196 462 256 462 C316 462 358 440 356 396 C354 348 316 312 256 312 Z" fill="#f2c14e" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M256 318 L256 458" fill="none" stroke="#e0a92e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M226 340 C220 380 220 420 226 452" fill="none" stroke="#e0a92e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M286 340 C292 380 292 420 286 452" fill="none" stroke="#e0a92e" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="356" r="7" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="256" cy="398" r="7" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="eyes">
<path d="M196 200 C208 194 226 194 236 200" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M276 196 C288 188 304 188 316 194" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M202 214 C212 210 224 210 232 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M280 214 C288 210 300 210 310 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="222" cy="212" r="6" fill="#2b2b2b"/>
<circle cx="302" cy="212" r="6" fill="#2b2b2b"/>
</g>
<g id="mouth">
<path d="M228 270 C244 262 268 264 284 256" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M240 280 C250 276 262 274 272 276" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g id="limbs">
<path d="M196 448 C190 468 196 486 210 486 C224 486 228 470 226 452" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M316 448 C322 468 316 486 302 486 C288 486 284 470 286 452" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M356 400 C390 404 404 428 396 448 C390 462 376 460 372 448" fill="#9aa0aa" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M158 372 C142 380 140 396 150 402" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
</g>
</svg>`;
// src/server/draw.ts
/**
* POST /api/draw — streams a character SVG from Fireworks Chat Completions.
*
* Vercel-function shape: named Web handlers `POST` and `GET`, no default
* export. `scripts/build-api.mjs` bundles this file into `api/draw.js`, and
* the Vite dev plugin mounts the same handlers in vite.config.ts.
*
* Any failure before the first byte (no key, rejected key, upstream 429/5xx,
* connect failure, first-byte timeout, own rate limit) streams the recorded
* example with `x-doodle-replay: 1` and `x-doodle-replay-reason`. Bad input
* still answers 400.
*
* The API key is read from process.env.FIREWORKS_API_KEY only. It is never
* logged, echoed, or included in any response.
*/
var FIREWORKS_CHAT_URL = "https://api.fireworks.ai/inference/v1/chat/completions";
/**
* Reasoning models behind the 'auto' router emit reasoning_content ("thinking")
* by default, and those tokens count against max_tokens — which truncated the
* SVG mid-element (finish_reason "length"). Disabling reasoning by default
* keeps the whole output budget for the SVG itself.
*/
var DEFAULT_REASONING_EFFORT = "none";
var DEFAULT_MAX_TOKENS = 2500;
var HARD_MAX_TOKENS = 4e3;
var MAX_PREVIOUS_SVG_CHARS = 2e4;
var RATE_LIMIT_WINDOW_MS = 6e4;
/** Replay mode: a recorded example streamed for local testing / judge fallback. */
var REPLAY_HEADER = "x-doodle-replay";
var REPLAY_REASON_HEADER = "x-doodle-replay-reason";
var REPLAY_MAX_DELAY_MS = 1e3;
/** Response header naming the underlying model that served the request. */
var MODEL_HEADER = "x-doodle-model";
/** Response header naming how many upstream attempts were made (1 or 2). */
var ATTEMPTS_HEADER = "x-doodle-attempts";
/** Response header naming the pose/composition directive chosen for a cat. */
var POSE_HEADER = "x-doodle-pose";
var DEFAULT_FIRST_BYTE_TIMEOUT_MS = 6e3;
var DEFAULT_STALL_MS = 5e3;
var DEFAULT_MAX_TOTAL_MS = 2e4;
/**
* Appended to the user message when previousSvg is provided, so a follow-up
* keeps the same character instead of drawing a new one. Expression edits
* touch only #eyes/#mouth; motion edits touch only #body/#limbs and keep the
* face groups identical.
*/
var CONTINUATION_INSTRUCTION = "This is a follow-up to your previous drawing. Copy the previous SVG and keep the exact same character identity, palette, element count and element order. Expression follow-ups (smirk, angry, happy, surprised, grumpy frown) change ONLY the elements inside <g id=\"eyes\"> and <g id=\"mouth\">; brows live in <g id=\"eyes\">. Motion follow-ups (waving, walking, jumping, holding an umbrella) change ONLY the elements inside <g id=\"body\"> and <g id=\"limbs\"> and keep <g id=\"head\">, <g id=\"eyes\"> and <g id=\"mouth\"> identical. For a smirk: one asymmetric mouth curve with the left end flat or slightly down and the right end pulled sharply up past the cheek with a small cheek-crease tick, half-lidded eyes with a heavy straight upper-lid line and pupils pushed to one side, and one brow arched noticeably higher than the other; no symmetric curves. Do not redraw, reorder or add anything else. Return the complete updated SVG.";
/**
* Fresh cat prompts get the hero SVG only as a labelled STYLE / CHARACTER
* FAMILY sheet in a user message — never as an assistant turn to continue.
*/
var CAT_STYLE_SHEET_INSTRUCTION = "Here is the canonical hero character as a STYLE / CHARACTER-FAMILY sheet only. Use it for the design language and palette only: do not copy its pose, proportions or coordinates.";
/** Appended to a fresh cat prompt after the pose/composition directive. */
var CAT_FRESH_INSTRUCTION = "Draw this cat as a fresh original composition with a different head tilt and different body proportions, keeping the same character-family design language and the same face design. Default expression may be grumpy or sneering, but the request text wins if it asks for another expression.";
var POSES = [
	{
		key: "three-quarter",
		directive: "standing in a three-quarter view, looking left"
	},
	{
		key: "sitting",
		directive: "sitting on the ground with the tail wrapped around the body"
	},
	{
		key: "walking",
		directive: "walking mid-step with one foot raised"
	},
	{
		key: "umbrella",
		directive: "holding a small umbrella over the head"
	},
	{
		key: "peeking",
		directive: "crouched and peeking, face large in the frame"
	},
	{
		key: "leaning",
		directive: "leaning sideways with one hand on the hip"
	},
	{
		key: "looking-up",
		directive: "looking up at the rain with the mouth slightly open"
	},
	{
		key: "hugging-knees",
		directive: "hugging the knees, body small and the hood large"
	}
];
/** Pick a pose with an injectable random source (seedable in tests). */
function choosePose(random = Math.random) {
	const value = random();
	return POSES[Math.floor((Number.isFinite(value) ? Math.min(Math.max(value, 0), .999999) : 0) * POSES.length)] ?? POSES[0];
}
/** Safe header value for a pose key: lowercase letters, digits and dashes. */
function sanitizePoseKey(value) {
	if (typeof value !== "string") return null;
	const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
	return cleaned.length > 0 ? cleaned.slice(0, 40) : null;
}
/**
* Resolve the optional request body `pose` field: an index 0..N-1 or a
* directive key overrides the random pick; anything else is a 400 error.
*/
function resolvePose(value, random = Math.random) {
	if (value === void 0 || value === null) return {
		ok: true,
		pose: choosePose(random)
	};
	if (typeof value === "number") {
		if (!Number.isInteger(value) || value < 0 || value >= POSES.length) return {
			ok: false,
			error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`
		};
		return {
			ok: true,
			pose: POSES[value]
		};
	}
	if (typeof value === "string") {
		const trimmed = value.trim();
		const byKey = POSES.find((pose) => pose.key === trimmed);
		if (byKey) return {
			ok: true,
			pose: byKey
		};
		if (/^\d+$/.test(trimmed)) {
			const index = Number(trimmed);
			if (Number.isInteger(index) && index >= 0 && index < POSES.length) return {
				ok: true,
				pose: POSES[index]
			};
		}
		return {
			ok: false,
			error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`
		};
	}
	return {
		ok: false,
		error: `pose must be an index from 0 to ${POSES.length - 1} or a directive key.`
	};
}
/** True when the prompt mentions a cat in English or Korean. */
function mentionsCat(input) {
	return /\bcat/i.test(input) || input.includes("고양이");
}
/**
* Fresh (no previousSvg) cat prompts get a style sheet in a user message and
* a random pose directive; every other prompt keeps the plain two-message
* shape with no reference and no pose director.
*/
function buildFreshMessages(input, pose = null) {
	if (!mentionsCat(input)) return [{
		role: "system",
		content: SYSTEM_PROMPT
	}, {
		role: "user",
		content: input
	}];
	const chosen = pose ?? choosePose();
	return [{
		role: "system",
		content: SYSTEM_PROMPT
	}, {
		role: "user",
		content: [
			`${CAT_STYLE_SHEET_INSTRUCTION}\n\n${HERO_CAT_SVG}`,
			input,
			`Pose and composition: ${chosen.directive}.`,
			CAT_FRESH_INSTRUCTION
		].join("\n\n")
	}];
}
var rateBuckets = /* @__PURE__ */ new Map();
var GLOBAL_BUCKET_KEY = "global";
function consumeLimit(key, max, now) {
	if (rateBuckets.size > 1e4) rateBuckets.clear();
	const windowStart = now - RATE_LIMIT_WINDOW_MS;
	const recent = (rateBuckets.get(key) ?? []).filter((timestamp) => timestamp > windowStart);
	if (recent.length >= max) {
		rateBuckets.set(key, recent);
		return false;
	}
	recent.push(now);
	rateBuckets.set(key, recent);
	return true;
}
/** Returns true when the caller is under the per-key limit. */
function checkRateLimit(key, now = Date.now()) {
	return consumeLimit(key, 10, now);
}
/** Per-instance cap across all callers; DRAW_GLOBAL_MAX_PER_MIN overrides 30. */
function getGlobalRateLimitMax() {
	const raw = Number(process.env.DRAW_GLOBAL_MAX_PER_MIN);
	if (!Number.isFinite(raw) || raw <= 0) return 30;
	return Math.max(1, Math.floor(raw));
}
function checkGlobalRateLimit(now = Date.now()) {
	return consumeLimit(GLOBAL_BUCKET_KEY, getGlobalRateLimitMax(), now);
}
function getModel() {
	return process.env.FIREWORKS_MODEL?.trim() || "auto";
}
function getMaxTokens() {
	const raw = Number(process.env.DRAW_MAX_TOKENS);
	if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MAX_TOKENS;
	return Math.min(Math.floor(raw), HARD_MAX_TOKENS);
}
/**
* reasoning_effort sent upstream. DRAW_REASONING_EFFORT overrides the default;
* the literal value "default" (case-insensitive) omits the parameter entirely,
* and an empty value falls back to the default. Returns null when omitted.
*/
function getReasoningEffort() {
	const configured = process.env.DRAW_REASONING_EFFORT?.trim();
	if (!configured) return DEFAULT_REASONING_EFFORT;
	if (configured.toLowerCase() === "default") return null;
	return configured;
}
/** Substrings of served-model names that trigger a reroll (default "glm"). */
function getSlowModels() {
	const configured = process.env.DRAW_SLOW_MODELS;
	return (configured === void 0 ? "glm" : configured).split(",").map((part) => part.trim().toLowerCase()).filter((part) => part.length > 0);
}
/** True when a served-model name matches one of the configured slow substrings. */
function isSlowModel(model, slowModels = getSlowModels()) {
	const lower = model.toLowerCase();
	return slowModels.some((part) => lower.includes(part));
}
function readPositiveMs(name, fallback) {
	const raw = Number(process.env[name]);
	if (!Number.isFinite(raw) || raw <= 0) return fallback;
	return Math.floor(raw);
}
function getFirstByteTimeout() {
	return readPositiveMs("DRAW_FIRST_BYTE_TIMEOUT_MS", DEFAULT_FIRST_BYTE_TIMEOUT_MS);
}
function getStallMs() {
	return readPositiveMs("DRAW_STALL_MS", DEFAULT_STALL_MS);
}
function getMaxTotalMs() {
	return readPositiveMs("DRAW_MAX_TOTAL_MS", DEFAULT_MAX_TOTAL_MS);
}
/**
* Replay is explicit: DRAW_REPLAY=1 always replays, and the caller can force
* it with `x-doodle-replay: 1` even when a key is configured.
*/
function shouldReplay(request) {
	if (process.env.DRAW_REPLAY === "1") return true;
	return request.headers.get(REPLAY_HEADER) === "1";
}
/** Delay between replay chunks; DRAW_REPLAY_DELAY_MS=0 makes tests instant. */
function getReplayDelay() {
	const raw = Number(process.env.DRAW_REPLAY_DELAY_MS);
	if (!Number.isFinite(raw) || raw < 0) return 30;
	return Math.min(Math.floor(raw), REPLAY_MAX_DELAY_MS);
}
function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
/**
* Log a fallback with only the reason and upstream status. Never log the key,
* the prompt or the request body.
*/
function logFallback(reason, status) {
	console.warn(`[draw] fallback replay reason=${reason} status=${status}`);
}
/**
* Stream the recorded example one line (one complete element) at a time, so
* the outline/head arrives first just like a live model stream.
*/
function replayResponse(request, reason) {
	const chunks = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\" width=\"512\" height=\"512\">\n<g id=\"head\">\n<path d=\"M256 92 C176 92 128 152 126 224 C124 300 180 336 256 336 C332 336 388 300 386 224 C384 152 336 92 256 92 Z\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M168 108 C160 84 158 62 172 56 C188 50 204 72 208 92\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M344 108 C352 84 354 62 340 56 C324 50 308 72 304 92\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M180 112 C174 92 172 74 180 70 C190 66 200 84 202 98\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M332 112 C338 92 340 74 332 70 C322 66 312 84 310 98\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M256 120 C196 120 158 168 156 228 C154 288 200 316 256 316 C312 316 358 288 356 228 C354 168 316 120 256 120 Z\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M150 210 C140 176 142 140 164 128 C186 116 208 132 214 150\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M362 210 C372 176 370 140 348 128 C326 116 304 132 298 150\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M226 150 C238 142 274 142 286 150\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M248 232 L264 232 L256 244 Z\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"body\">\n<path d=\"M256 312 C196 312 158 348 156 396 C154 440 196 462 256 462 C316 462 358 440 356 396 C354 348 316 312 256 312 Z\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M256 318 L256 458\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M226 340 C220 380 220 420 226 452\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M286 340 C292 380 292 420 286 452\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"256\" cy=\"356\" r=\"7\" fill=\"#e0a92e\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"256\" cy=\"398\" r=\"7\" fill=\"#e0a92e\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"eyes\">\n<path d=\"M196 200 C208 194 226 194 236 200\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M276 196 C288 188 304 188 316 194\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M202 214 C212 210 224 210 232 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M280 214 C288 210 300 210 310 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"222\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>\n<circle cx=\"302\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>\n</g>\n<g id=\"mouth\">\n<path d=\"M228 270 C244 262 268 264 284 256\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M240 280 C250 276 262 274 272 276\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"limbs\">\n<path d=\"M196 448 C190 468 196 486 210 486 C224 486 228 470 226 452\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M316 448 C322 468 316 486 302 486 C288 486 284 470 286 452\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M356 400 C390 404 404 428 396 448 C390 462 376 460 372 448\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M158 372 C142 380 140 396 150 402\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n</svg>".match(/[^\n]*\n|[^\n]+$/g) ?? ["<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\" width=\"512\" height=\"512\">\n<g id=\"head\">\n<path d=\"M256 92 C176 92 128 152 126 224 C124 300 180 336 256 336 C332 336 388 300 386 224 C384 152 336 92 256 92 Z\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M168 108 C160 84 158 62 172 56 C188 50 204 72 208 92\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M344 108 C352 84 354 62 340 56 C324 50 308 72 304 92\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M180 112 C174 92 172 74 180 70 C190 66 200 84 202 98\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M332 112 C338 92 340 74 332 70 C322 66 312 84 310 98\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M256 120 C196 120 158 168 156 228 C154 288 200 316 256 316 C312 316 358 288 356 228 C354 168 316 120 256 120 Z\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M150 210 C140 176 142 140 164 128 C186 116 208 132 214 150\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M362 210 C372 176 370 140 348 128 C326 116 304 132 298 150\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M226 150 C238 142 274 142 286 150\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M248 232 L264 232 L256 244 Z\" fill=\"#e58a8a\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"body\">\n<path d=\"M256 312 C196 312 158 348 156 396 C154 440 196 462 256 462 C316 462 358 440 356 396 C354 348 316 312 256 312 Z\" fill=\"#f2c14e\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M256 318 L256 458\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M226 340 C220 380 220 420 226 452\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M286 340 C292 380 292 420 286 452\" fill=\"none\" stroke=\"#e0a92e\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"256\" cy=\"356\" r=\"7\" fill=\"#e0a92e\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"256\" cy=\"398\" r=\"7\" fill=\"#e0a92e\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"eyes\">\n<path d=\"M196 200 C208 194 226 194 236 200\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M276 196 C288 188 304 188 316 194\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M202 214 C212 210 224 210 232 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M280 214 C288 210 300 210 310 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<circle cx=\"222\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>\n<circle cx=\"302\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>\n</g>\n<g id=\"mouth\">\n<path d=\"M228 270 C244 262 268 264 284 256\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M240 280 C250 276 262 274 272 276\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n<g id=\"limbs\">\n<path d=\"M196 448 C190 468 196 486 210 486 C224 486 228 470 226 452\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M316 448 C322 468 316 486 302 486 C288 486 284 470 286 452\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M356 400 C390 404 404 428 396 448 C390 462 376 460 372 448\" fill=\"#9aa0aa\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n<path d=\"M158 372 C142 380 140 396 150 402\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n</g>\n</svg>"];
	const delay = getReplayDelay();
	const encoder = new TextEncoder();
	const stream = new ReadableStream({ async start(controller) {
		try {
			for (const [index, chunk] of chunks.entries()) {
				if (request.signal.aborted) break;
				controller.enqueue(encoder.encode(chunk));
				if (delay > 0 && index < chunks.length - 1) await sleep(delay);
			}
			controller.close();
		} catch {
			try {
				controller.close();
			} catch {}
		}
	} });
	return new Response(stream, {
		status: 200,
		headers: {
			"content-type": "text/plain; charset=utf-8",
			"cache-control": "no-store",
			"x-accel-buffering": "no",
			[REPLAY_HEADER]: "1",
			[REPLAY_REASON_HEADER]: reason
		}
	});
}
function jsonResponse(status, payload) {
	return new Response(JSON.stringify(payload), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store"
		}
	});
}
function firstIp(value) {
	if (!value) return null;
	const first = value.split(",")[0]?.trim();
	return first ? first : null;
}
/** Client IP: Vercel's own headers first, then the generic proxy headers. */
function clientIp(request) {
	for (const name of [
		"x-vercel-forwarded-for",
		"x-real-ip",
		"x-forwarded-for"
	]) {
		const ip = firstIp(request.headers.get(name));
		if (ip) return ip;
	}
	return "unknown";
}
function readInput(payload) {
	if (!payload || typeof payload !== "object") return "";
	const record = payload;
	return (typeof record.input === "string" ? record.input : typeof record.prompt === "string" ? record.prompt : "").trim();
}
/**
* Read the optional previousSvg conversation context. Only the type and the
* length are checked; the value is passed through to the model as text.
*/
function readPreviousSvg(payload) {
	if (!payload || typeof payload !== "object") return {
		ok: true,
		value: null
	};
	const raw = payload.previousSvg;
	if (raw === void 0 || raw === null) return {
		ok: true,
		value: null
	};
	if (typeof raw !== "string") return {
		ok: false,
		error: "previousSvg must be a string."
	};
	if (raw.length > 2e4) return {
		ok: false,
		error: `previousSvg must be ${MAX_PREVIOUS_SVG_CHARS} characters or fewer.`
	};
	return {
		ok: true,
		value: raw
	};
}
/**
* Reduce an upstream model name to header-safe characters. Returns null when
* nothing safe remains.
*/
function sanitizeModelName(value) {
	if (typeof value !== "string") return null;
	const cleaned = value.replace(/[^A-Za-z0-9._/:-]/g, "").slice(0, 120);
	return cleaned.length > 0 ? cleaned : null;
}
var UPSTREAM_MODEL_HEADER_NAMES = [
	"x-model",
	"x-fireworks-model",
	"x-fireworks-served-model"
];
/** Look for a served-model name in upstream response headers. */
function modelFromUpstreamHeaders(headers) {
	for (const name of UPSTREAM_MODEL_HEADER_NAMES) {
		const cleaned = sanitizeModelName(headers.get(name));
		if (cleaned) return cleaned;
	}
	for (const [name, value] of headers.entries()) if (/^x-fireworks-/i.test(name) && /model/i.test(name)) {
		const cleaned = sanitizeModelName(value);
		if (cleaned) return cleaned;
	}
	return null;
}
/**
* Incremental Fireworks SSE parser: converts raw chunks into content deltas.
* Malformed events are skipped rather than failing the whole request, and any
* "model" field seen in an event is reported through onModel.
*/
function createDeltaExtractor(onModel) {
	const decoder = new TextDecoder();
	let buffer = "";
	const contentOf = (line) => {
		const trimmed = line.trim();
		if (!trimmed.startsWith("data:")) return "";
		const data = trimmed.slice(5).trim();
		if (data === "[DONE]") return "";
		try {
			const event = JSON.parse(data);
			if (event.model !== void 0) onModel(event.model);
			const delta = event.choices?.[0]?.delta?.content;
			return typeof delta === "string" ? delta : "";
		} catch {
			return "";
		}
	};
	return {
		push(value) {
			buffer += decoder.decode(value, { stream: true });
			const deltas = [];
			let sawData = false;
			let done = false;
			let newline = buffer.indexOf("\n");
			while (newline >= 0) {
				const line = buffer.slice(0, newline).replace(/\r$/, "");
				buffer = buffer.slice(newline + 1);
				const trimmed = line.trim();
				if (trimmed.startsWith("data:")) {
					sawData = true;
					if (trimmed.slice(5).trim() === "[DONE]") done = true;
					else deltas.push(contentOf(line));
				}
				newline = buffer.indexOf("\n");
			}
			return {
				deltas,
				sawData,
				done
			};
		},
		flush() {
			const finalLine = buffer.trim();
			buffer = "";
			return finalLine.startsWith("data:") ? contentOf(finalLine) : "";
		}
	};
}
/** Read one chunk from a stream, giving up after `ms` milliseconds. */
function readWithTimeout(reader, ms) {
	if (ms <= 0) return Promise.resolve({ kind: "timeout" });
	return new Promise((resolve) => {
		let settled = false;
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			resolve({ kind: "timeout" });
		}, ms);
		reader.read().then((result) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			if (result.done) resolve({ kind: "done" });
			else resolve({
				kind: "value",
				value: result.value
			});
		}, () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve({ kind: "error" });
		});
	});
}
async function POST(request) {
	if (request.method !== "POST") return jsonResponse(405, { error: "Method not allowed." });
	let payload;
	try {
		payload = await request.json();
	} catch {
		return jsonResponse(400, { error: "Invalid JSON body." });
	}
	const input = readInput(payload);
	if (!input) return jsonResponse(400, { error: "Input is required." });
	if (input.length > 200) return jsonResponse(400, { error: `Input must be 200 characters or fewer.` });
	const previous = readPreviousSvg(payload);
	if (!previous.ok) return jsonResponse(400, { error: previous.error });
	const previousSvg = previous.value;
	let pose = null;
	if (previousSvg === null && mentionsCat(input)) {
		const resolved = resolvePose(payload && typeof payload === "object" ? payload.pose : void 0);
		if (!resolved.ok) return jsonResponse(400, { error: resolved.error });
		pose = resolved.pose;
	}
	const fallback = (reason, status = 0) => {
		logFallback(reason, status);
		return replayResponse(request, reason);
	};
	if (shouldReplay(request)) return fallback("forced");
	const apiKey = process.env.FIREWORKS_API_KEY;
	if (!apiKey) return fallback("no-key");
	if (!checkGlobalRateLimit()) return fallback("busy");
	if (!checkRateLimit(clientIp(request))) return fallback("rate-limit");
	const model = getModel();
	const maxTokens = getMaxTokens();
	const reasoningEffort = getReasoningEffort();
	const messages = previousSvg !== null ? [
		{
			role: "system",
			content: SYSTEM_PROMPT
		},
		{
			role: "assistant",
			content: previousSvg
		},
		{
			role: "user",
			content: `${input}\n\n${CONTINUATION_INSTRUCTION}`
		}
	] : buildFreshMessages(input, pose);
	const upstreamBodyText = JSON.stringify({
		model,
		stream: true,
		max_tokens: maxTokens,
		temperature: .7,
		...reasoningEffort !== null ? { reasoning_effort: reasoningEffort } : {},
		messages
	});
	const slowModels = getSlowModels();
	const firstByteTimeout = getFirstByteTimeout();
	const stallMs = getStallMs();
	const deadline = Date.now() + getMaxTotalMs();
	const encoder = new TextEncoder();
	let attempts = 0;
	while (attempts < 2) {
		attempts += 1;
		const attemptController = new AbortController();
		const onRequestAbort = () => attemptController.abort();
		if (request.signal.aborted) attemptController.abort();
		else request.signal.addEventListener("abort", onRequestAbort, { once: true });
		let upstream;
		try {
			upstream = await fetch(FIREWORKS_CHAT_URL, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${apiKey}`
				},
				body: upstreamBodyText,
				signal: attemptController.signal
			});
		} catch {
			request.signal.removeEventListener("abort", onRequestAbort);
			if (request.signal.aborted) return fallback("connect-failed");
			if (attempts === 1 && Date.now() < deadline) continue;
			return fallback("connect-failed");
		}
		if (!upstream.ok || !upstream.body) {
			request.signal.removeEventListener("abort", onRequestAbort);
			const status = upstream.status;
			if (status === 401 || status === 402 || status === 403) return fallback("key-rejected", status);
			if (status === 429) {
				if (attempts === 1 && Date.now() < deadline) continue;
				return fallback("upstream-429", status);
			}
			if (status >= 500) {
				if (attempts === 1 && Date.now() < deadline) continue;
				return fallback("upstream-5xx", status);
			}
			return fallback("upstream-error", status);
		}
		let servedModel = modelFromUpstreamHeaders(upstream.headers);
		if (attempts === 1 && servedModel && isSlowModel(servedModel, slowModels)) {
			attemptController.abort();
			try {
				await upstream.body.cancel();
			} catch {}
			request.signal.removeEventListener("abort", onRequestAbort);
			if (Date.now() < deadline) continue;
			return fallback("slow-model", upstream.status);
		}
		const extractor = createDeltaExtractor((value) => {
			const cleaned = sanitizeModelName(value);
			if (cleaned) servedModel = cleaned;
		});
		const reader = upstream.body.getReader();
		const buffered = [];
		let sawDataEvent = false;
		let upstreamDone = false;
		let reroll = false;
		let timedOut = false;
		let readFailed = false;
		const firstByteDeadline = Date.now() + firstByteTimeout;
		while (!sawDataEvent && !upstreamDone) {
			const remaining = Math.min(firstByteDeadline, deadline) - Date.now();
			if (remaining <= 0) {
				timedOut = true;
				break;
			}
			const result = await readWithTimeout(reader, remaining);
			if (result.kind === "timeout") {
				timedOut = true;
				break;
			}
			if (result.kind === "error") {
				readFailed = true;
				break;
			}
			if (result.kind === "done") {
				upstreamDone = true;
				break;
			}
			const parsed = extractor.push(result.value);
			if (parsed.sawData) sawDataEvent = true;
			if (parsed.done) upstreamDone = true;
			for (const delta of parsed.deltas) if (delta.length > 0) buffered.push(delta);
			if (servedModel && attempts === 1 && isSlowModel(servedModel, slowModels)) {
				reroll = true;
				break;
			}
		}
		if (reroll || timedOut || readFailed) {
			attemptController.abort();
			try {
				await reader.cancel();
			} catch {}
			request.signal.removeEventListener("abort", onRequestAbort);
			if (request.signal.aborted) return fallback("connect-failed");
			if (attempts === 1 && Date.now() < deadline) continue;
			if (timedOut) return fallback("first-byte-timeout", upstream.status);
			if (reroll) return fallback("slow-model", upstream.status);
			return fallback("upstream-error", upstream.status);
		}
		const attemptsUsed = attempts;
		const finalServedModel = servedModel;
		const emit = (delta) => encoder.encode(delta);
		const stream = new ReadableStream({
			async start(streamController) {
				let closed = false;
				const closeCleanly = () => {
					if (closed) return;
					closed = true;
					try {
						streamController.close();
					} catch {}
				};
				const cancelUpstream = () => {
					attemptController.abort();
					reader.cancel().catch(() => {});
				};
				const onAbort = () => {
					cancelUpstream();
					closeCleanly();
				};
				if (request.signal.aborted) {
					onAbort();
					request.signal.removeEventListener("abort", onRequestAbort);
					try {
						reader.releaseLock();
					} catch {}
					return;
				}
				request.signal.addEventListener("abort", onAbort, { once: true });
				try {
					for (const delta of buffered) streamController.enqueue(emit(delta));
					if (!upstreamDone) while (true) {
						const remaining = deadline - Date.now();
						if (remaining <= 0) {
							cancelUpstream();
							break;
						}
						const result = await readWithTimeout(reader, Math.min(stallMs, remaining));
						if (result.kind !== "value") {
							if (result.kind === "timeout") cancelUpstream();
							break;
						}
						const parsed = extractor.push(result.value);
						for (const delta of parsed.deltas) if (delta.length > 0) streamController.enqueue(emit(delta));
						if (parsed.done) {
							upstreamDone = true;
							break;
						}
					}
					if (!closed) {
						const finalDelta = extractor.flush();
						if (finalDelta.length > 0) streamController.enqueue(emit(finalDelta));
					}
					closeCleanly();
				} catch {
					cancelUpstream();
					closeCleanly();
				} finally {
					request.signal.removeEventListener("abort", onAbort);
					request.signal.removeEventListener("abort", onRequestAbort);
					try {
						reader.releaseLock();
					} catch {}
				}
			},
			cancel(reason) {
				attemptController.abort();
				request.signal.removeEventListener("abort", onRequestAbort);
				return reader.cancel(reason).catch(() => {});
			}
		});
		const headers = {
			"content-type": "text/plain; charset=utf-8",
			"cache-control": "no-store",
			"x-accel-buffering": "no",
			[ATTEMPTS_HEADER]: String(attemptsUsed)
		};
		if (finalServedModel) headers[MODEL_HEADER] = finalServedModel;
		if (pose) {
			const poseKey = sanitizePoseKey(pose.key);
			if (poseKey) headers[POSE_HEADER] = poseKey;
		}
		return new Response(stream, {
			status: 200,
			headers
		});
	}
	return fallback("upstream-error");
}
/** GET /api/draw is not supported. */
async function GET() {
	return jsonResponse(405, { error: "Method not allowed." });
}
export { GET, POST };
