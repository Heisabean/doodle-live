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
// src/server/previous.ts
/**
* Rebuild a previous drawing from an allowlist of SVG tags and typed attribute
* values before it is sent upstream as the model's own earlier answer.
*
* The input is scanned once, left to right, with no regex that can backtrack
* on unbounded input. Text, comments, processing instructions, other tags and
* attributes outside the allowlist are dropped. Every kept attribute value is
* checked against what that attribute can mean (a number, a path, a colour, a
* keyword, an identifier...), so an attribute cannot carry a sentence.
*
* Returns one element per line, in the same shape the recorded hero and pose
* sketches already use, or null when the markup is not one complete drawing.
*/
var SVG_NS = "http://www.w3.org/2000/svg";
var ALLOWED_TAGS = /* @__PURE__ */ new Set([
	"svg",
	"g",
	"path",
	"circle",
	"ellipse",
	"rect",
	"polygon",
	"polyline",
	"line"
]);
var ALLOWED_ATTRS = /* @__PURE__ */ new Set([
	"xmlns",
	"viewbox",
	"width",
	"height",
	"id",
	"class",
	"fill",
	"fill-opacity",
	"fill-rule",
	"stroke",
	"stroke-width",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-opacity",
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-miterlimit",
	"opacity",
	"transform",
	"d",
	"cx",
	"cy",
	"r",
	"rx",
	"ry",
	"x",
	"y",
	"x1",
	"y1",
	"x2",
	"y2",
	"points",
	"clip-path",
	"clip-rule",
	"mask",
	"vector-effect",
	"paint-order"
]);
/** Attribute names longer than this are dropped without being looked up. */
var MAX_ATTR_NAME_CHARS = 32;
var MAX_VALUE_CHARS = 4e3;
var MAX_SHORT_VALUE_CHARS = 240;
var MAX_ELEMENTS = 4e3;
var NUMBER_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
var NUMBER_LIST_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:[\s,]+[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)*$/;
var IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
var CLASS_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
var COLOR_RE = /^(?:none|currentcolor|transparent|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|[A-Za-z]{1,20}|rgba?\([0-9.,%\s]{1,60}\)|hsla?\([0-9.,%\sdeg]{1,60}\))$/;
var PATH_DATA_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/;
var URL_REF_RE = /^url\(#[A-Za-z_][A-Za-z0-9_-]{0,39}\)$/;
var TRANSFORM_RE = /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\(\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[\s,]+[+-]?(?:\d+(?:\.\d+)?|\.\d+))*\s*\)\s*)+$/;
var PAINT_ORDER_RE = /^(?:normal|fill|stroke|markers)(?:\s+(?:normal|fill|stroke|markers))*$/;
var BAD_VALUE_CHARS_RE = /[<>"&\u0000-\u001f\u007f]/;
function isNumber(value) {
	return NUMBER_RE.test(value);
}
function isLength(value) {
	const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:px|%)?$/.exec(value);
	return match !== null && Number(match[1]) >= 0;
}
function isNonNegativeNumber(value) {
	return isNumber(value) && Number(value) >= 0;
}
function isUnitInterval(value) {
	if (!isNumber(value)) return false;
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 && number <= 1;
}
function isViewBox(value) {
	const parts = value.trim().split(/[\s,]+/);
	if (parts.length !== 4) return false;
	if (!parts.every((part) => isNumber(part))) return false;
	const width = Number(parts[2]);
	const height = Number(parts[3]);
	return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}
function isColor(value) {
	return COLOR_RE.test(value) || URL_REF_RE.test(value);
}
function isKeyword(value, keywords) {
	return keywords.includes(value);
}
function isValidAttributeValue(name, value) {
	if (value.length === 0) return false;
	if (value.length > MAX_VALUE_CHARS) return false;
	if (BAD_VALUE_CHARS_RE.test(value)) return false;
	const short = value.length <= MAX_SHORT_VALUE_CHARS;
	switch (name) {
		case "xmlns": return value === SVG_NS;
		case "viewbox": return short && isViewBox(value);
		case "width":
		case "height": return short && isLength(value);
		case "id": return IDENT_RE.test(value);
		case "class": return short && CLASS_RE.test(value);
		case "fill":
		case "stroke": return short && isColor(value);
		case "fill-opacity":
		case "stroke-opacity":
		case "opacity": return short && isUnitInterval(value);
		case "fill-rule":
		case "clip-rule": return isKeyword(value, ["nonzero", "evenodd"]);
		case "stroke-width":
		case "stroke-miterlimit":
		case "r":
		case "rx":
		case "ry": return short && isNonNegativeNumber(value);
		case "stroke-dashoffset":
		case "cx":
		case "cy":
		case "x":
		case "y":
		case "x1":
		case "y1":
		case "x2":
		case "y2": return short && isNumber(value);
		case "stroke-linecap": return isKeyword(value, [
			"butt",
			"round",
			"square"
		]);
		case "stroke-linejoin": return isKeyword(value, [
			"miter",
			"round",
			"bevel"
		]);
		case "stroke-dasharray": return short && (value === "none" || NUMBER_LIST_RE.test(value));
		case "transform": return short && TRANSFORM_RE.test(value);
		case "d": return value.trim().length > 0 && /^[MmLlHhVvCcSsQqTtAaZz]/.test(value.trim()) && PATH_DATA_RE.test(value);
		case "points": return NUMBER_LIST_RE.test(value);
		case "clip-path":
		case "mask": return value === "none" || URL_REF_RE.test(value);
		case "vector-effect": return isKeyword(value, ["none", "non-scaling-stroke"]);
		case "paint-order": return short && PAINT_ORDER_RE.test(value);
		default: return false;
	}
}
function isWhitespace(char) {
	return char === " " || char === "\n" || char === "	" || char === "\r" || char === "\f";
}
function isTagNameChar(char) {
	if (char === void 0) return false;
	const code = char.charCodeAt(0);
	return code >= 65 && code <= 90 || code >= 97 && code <= 122 || code >= 48 && code <= 57 || char === "-" || char === "_";
}
/**
* Parse the attributes of one open tag starting right after the tag name.
* Reads left to right; stops at `>` or `/>`. Attributes need not be separated
* by whitespace after a closing quote. A name is the whole token up to `=`,
* whitespace, `/` or `>`, so `data-d` never yields `d`.
*/
function parseAttributes$1(source, start) {
	const length = source.length;
	let index = start;
	const attrs = [];
	const seen = /* @__PURE__ */ new Set();
	while (index < length) {
		while (index < length && isWhitespace(source[index])) index += 1;
		if (index >= length) return null;
		const char = source[index];
		if (char === ">") return {
			attrs,
			end: index + 1,
			selfClosing: false
		};
		if (char === "/") {
			if (source[index + 1] === ">") return {
				attrs,
				end: index + 2,
				selfClosing: true
			};
			index += 1;
			continue;
		}
		const nameStart = index;
		while (index < length) {
			const current = source[index];
			if (isWhitespace(current) || current === "=" || current === ">" || current === "/") break;
			index += 1;
		}
		const rawName = source.slice(nameStart, index);
		if (rawName.length === 0) {
			index += 1;
			continue;
		}
		while (index < length && isWhitespace(source[index])) index += 1;
		if (source[index] !== "=") continue;
		index += 1;
		while (index < length && isWhitespace(source[index])) index += 1;
		if (index >= length) return null;
		let value = "";
		const quote = source[index];
		if (quote === "\"" || quote === "'") {
			index += 1;
			const valueStart = index;
			while (index < length && source[index] !== quote) index += 1;
			if (index >= length) return null;
			value = source.slice(valueStart, index);
			index += 1;
		} else {
			const valueStart = index;
			while (index < length) {
				const current = source[index];
				if (isWhitespace(current) || current === ">") break;
				if (current === "/" && source[index + 1] === ">") break;
				index += 1;
			}
			value = source.slice(valueStart, index);
		}
		const name = rawName.toLowerCase();
		if (name.length > MAX_ATTR_NAME_CHARS || !ALLOWED_ATTRS.has(name) || seen.has(name)) continue;
		if (isValidAttributeValue(name, value)) {
			seen.add(name);
			attrs.push({
				name,
				value
			});
		}
	}
	return null;
}
function parseMarkup(markup) {
	const length = markup.length;
	let index = 0;
	let root = null;
	let closedRoot = false;
	let nodeCount = 0;
	const stack = [];
	const append = (node) => {
		if (closedRoot) return false;
		nodeCount += 1;
		if (nodeCount > MAX_ELEMENTS) return false;
		if (stack.length === 0) {
			if (root !== null) return false;
			root = node;
		} else stack[stack.length - 1].children.push(node);
		return true;
	};
	while (index < length) {
		const next = markup.indexOf("<", index);
		if (next < 0) break;
		index = next;
		if (markup.startsWith("<!--", index)) {
			const end = markup.indexOf("-->", index + 4);
			if (end < 0) return null;
			index = end + 3;
			continue;
		}
		if (markup.startsWith("<![CDATA[", index)) {
			const end = markup.indexOf("]]>", index + 9);
			if (end < 0) return null;
			index = end + 3;
			continue;
		}
		if (markup.startsWith("<!", index) || markup.startsWith("<?", index)) {
			const end = markup.indexOf(">", index + 2);
			if (end < 0) return null;
			index = end + 1;
			continue;
		}
		if (markup[index + 1] === "/") {
			let cursor = index + 2;
			while (cursor < length && isWhitespace(markup[cursor])) cursor += 1;
			const nameStart = cursor;
			while (cursor < length && isTagNameChar(markup[cursor])) cursor += 1;
			const rawName = markup.slice(nameStart, cursor).toLowerCase();
			while (cursor < length && isWhitespace(markup[cursor])) cursor += 1;
			if (markup[cursor] !== ">") return null;
			index = cursor + 1;
			if (!ALLOWED_TAGS.has(rawName)) continue;
			const top = stack[stack.length - 1];
			if (!top || top.tag !== rawName) return null;
			stack.pop();
			if (stack.length === 0) {
				if (rawName !== "svg") return null;
				closedRoot = true;
			}
			continue;
		}
		let cursor = index + 1;
		const nameStart = cursor;
		while (cursor < length && isTagNameChar(markup[cursor])) cursor += 1;
		const rawName = markup.slice(nameStart, cursor).toLowerCase();
		if (rawName.length === 0) return null;
		const parsed = parseAttributes$1(markup, cursor);
		if (!parsed) return null;
		index = parsed.end;
		if (!ALLOWED_TAGS.has(rawName)) continue;
		if (closedRoot) return null;
		if (rawName === "svg" && stack.length > 0) return null;
		if (stack.length === 0 && rawName !== "svg") return null;
		const node = {
			tag: rawName,
			attrs: parsed.attrs,
			children: []
		};
		if (!append(node)) return null;
		if (!parsed.selfClosing) stack.push(node);
	}
	if (stack.length !== 0) return null;
	if (!root || !closedRoot) return null;
	if (root.tag !== "svg") return null;
	return root;
}
/** Canonical output spelling; SVG attribute names are case-sensitive. */
function outputAttrName(name) {
	return name === "viewbox" ? "viewBox" : name;
}
function serializeAttrs(attrs) {
	let out = "";
	for (const attr of attrs) out += ` ${outputAttrName(attr.name)}="${attr.value}"`;
	return out;
}
function serializeNode(node, lines) {
	if (node.tag === "svg" || node.tag === "g") {
		lines.push(`<${node.tag}${serializeAttrs(node.attrs)}>`);
		for (const child of node.children) serializeNode(child, lines);
		lines.push(`</${node.tag}>`);
	} else lines.push(`<${node.tag}${serializeAttrs(node.attrs)}/>`);
}
/**
* Rebuild `markup` from allowed SVG tags and typed attribute values, one
* element per line. Returns null when it is not one complete drawing.
*/
function canonicalizeDrawing(markup) {
	if (typeof markup !== "string" || markup.trim().length === 0) return null;
	const root = parseMarkup(markup);
	if (!root) return null;
	if (!root.attrs.some((attr) => attr.name === "xmlns")) root.attrs.unshift({
		name: "xmlns",
		value: SVG_NS
	});
	const lines = [];
	serializeNode(root, lines);
	return lines.join("\n");
}
// src/server/rig.ts
/**
* Offline character rig for Doodle Live.
*
* Three jobs, all pure and offline (no network, no model):
*
* 1. Similarity transforms (`Similarity`) that move, rotate and scale the
*    hero cat's shapes exactly (paths and circles only; anything else is
*    refused).
* 2. Expression recipes (`grumpy` default, `smirk`, `happy`, `surprised`,
*    `angry`) as eye/mouth shapes in a canonical face frame, plus a reader
*    that finds the requested expression in the request text.
* 3. Eight per-pose sketches of the hero cat (head position/tilt, body, limbs
*    and props laid out per pose) jittered per draw with an injectable random
*    source, and a face-frame finder that can place any expression recipe on
*    an existing drawing's face (only #eyes and #mouth change).
*
* Canonical recipe frame: nose anchor at (256, 236); the two level pupils sit
* at (220, 212) and (292, 212), 72 px apart. Every recipe keeps those pupil
* positions so repeated expression edits never drift.
*/
var IDENTITY_TRANSFORM = {
	a: 1,
	b: 0,
	tx: 0,
	ty: 0
};
function translation(dx, dy) {
	return {
		a: 1,
		b: 0,
		tx: dx,
		ty: dy
	};
}
/** Rotation in degrees around (cx, cy). */
function rotation(degrees, cx = 0, cy = 0) {
	const radians = degrees * Math.PI / 180;
	const a = Math.cos(radians);
	const b = Math.sin(radians);
	return {
		a,
		b,
		tx: cx - (a * cx - b * cy),
		ty: cy - (b * cx + a * cy)
	};
}
/** Uniform scale around (cx, cy). */
function scaling(factor, cx = 0, cy = 0) {
	return {
		a: factor,
		b: 0,
		tx: cx - factor * cx,
		ty: cy - factor * cy
	};
}
/** Compose two transforms: apply `inner` first, then `outer`. */
function compose(outer, inner) {
	return {
		a: outer.a * inner.a - outer.b * inner.b,
		b: outer.a * inner.b + outer.b * inner.a,
		tx: outer.a * inner.tx - outer.b * inner.ty + outer.tx,
		ty: outer.b * inner.tx + outer.a * inner.ty + outer.ty
	};
}
function applyPoint(t, p) {
	return {
		x: t.a * p.x - t.b * p.y + t.tx,
		y: t.b * p.x + t.a * p.y + t.ty
	};
}
function transformScale(t) {
	return Math.hypot(t.a, t.b);
}
function formatNumber(value) {
	const rounded = Math.round(value * 10) / 10;
	const clean = Object.is(rounded, -0) ? 0 : rounded;
	return Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
}
function tokenizePath(d) {
	const tokens = [];
	const re = /[A-Za-z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g;
	let match = re.exec(d);
	while (match) {
		const raw = match[0];
		if (/^[A-Za-z]$/.test(raw)) tokens.push({
			kind: "command",
			value: raw
		});
		else tokens.push({
			kind: "number",
			value: Number(raw)
		});
		match = re.exec(d);
	}
	return tokens;
}
/**
* Bake a similarity transform into path data. Only absolute M, L, C and Z
* commands are accepted; anything else throws because it cannot be
* transformed exactly without re-interpreting the curve.
*/
function transformPath(d, t) {
	const tokens = tokenizePath(d);
	const out = [];
	let index = 0;
	const readPairs = (count) => {
		const points = [];
		for (let i = 0; i < count; i += 1) {
			const x = tokens[index];
			const y = tokens[index + 1];
			if (!x || x.kind !== "number" || !y || y.kind !== "number") throw new Error("Path command is missing coordinates.");
			points.push(applyPoint(t, {
				x: x.value,
				y: y.value
			}));
			index += 2;
		}
		return points;
	};
	const fmtPoint = (p) => `${formatNumber(p.x)} ${formatNumber(p.y)}`;
	while (index < tokens.length) {
		const token = tokens[index];
		if (!token || token.kind !== "command") throw new Error("Path data must start each segment with a command.");
		const command = token.value;
		index += 1;
		if (command === "M" || command === "L") {
			let first = true;
			while (index < tokens.length && tokens[index]?.kind === "number") {
				const [point] = readPairs(1);
				const name = command === "M" && !first ? "L" : command;
				out.push(`${name} ${fmtPoint(point)}`);
				first = false;
			}
			if (first) throw new Error(`Path command ${command} has no coordinates.`);
		} else if (command === "C") {
			let first = true;
			while (index < tokens.length && tokens[index]?.kind === "number") {
				const points = readPairs(3);
				out.push(`C ${fmtPoint(points[0])} ${fmtPoint(points[1])} ${fmtPoint(points[2])}`);
				first = false;
			}
			if (first) throw new Error("Path command C has no coordinates.");
		} else if (command === "Z") out.push("Z");
		else throw new Error(`Unsupported path command: ${command}`);
	}
	return out.join(" ");
}
/**
* Bake a similarity transform into one path or circle element. Any other
* element or shape throws: it cannot be transformed exactly.
*/
function transformElement(markup, t) {
	const trimmed = markup.trim();
	if (/^<path\b[^>]*\/>$/.test(trimmed)) {
		if (!/\bd="[^"]*"/.test(trimmed)) throw new Error("Path element is missing its d attribute.");
		return trimmed.replace(/\bd="([^"]*)"/, (_match, d) => {
			return `d="${transformPath(d, t)}"`;
		});
	}
	if (/^<circle\b[^>]*\/>$/.test(trimmed)) {
		const readNumber = (name) => {
			const match = new RegExp(`\\b${name}="([^"]*)"`).exec(trimmed);
			if (!match) throw new Error(`Circle element is missing ${name}.`);
			const value = Number(match[1]);
			if (!Number.isFinite(value)) throw new Error(`Circle ${name} is not a number.`);
			return value;
		};
		const center = applyPoint(t, {
			x: readNumber("cx"),
			y: readNumber("cy")
		});
		const radius = readNumber("r") * transformScale(t);
		return trimmed.replace(/\bcx="[^"]*"/, `cx="${formatNumber(center.x)}"`).replace(/\bcy="[^"]*"/, `cy="${formatNumber(center.y)}"`).replace(/\br="[^"]*"/, `r="${formatNumber(radius)}"`);
	}
	throw new Error("Only path and circle elements can be transformed.");
}
var CANONICAL_PUPILS = [{
	x: 220,
	y: 212
}, {
	x: 292,
	y: 212
}];
var CANONICAL_NOSE = {
	x: 256,
	y: 236
};
var RECIPES = {
	grumpy: {
		key: "grumpy",
		label: "grumpy",
		description: "furrowed brows angled toward the nose, narrowed eyes, mouth corners down",
		eyes: [
			"<path d=\"M192 190 C204 196 222 200 238 204\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M320 190 C308 196 290 200 274 204\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M196 212 C208 208 224 210 238 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M316 212 C304 208 288 210 274 214\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<circle cx=\"220\" cy=\"212\" r=\"4.5\" fill=\"#2b2b2b\"/>",
			"<circle cx=\"292\" cy=\"212\" r=\"4.5\" fill=\"#2b2b2b\"/>"
		],
		mouth: ["<path d=\"M222 278 C240 262 272 262 290 278\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "<path d=\"M244 286 C252 290 260 290 268 286\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"]
	},
	smirk: {
		key: "smirk",
		label: "smirk",
		description: "one brow arched higher, half-lidded eyes, asymmetric mouth with the left end flat and the right end pulled up with a cheek-crease tick",
		eyes: [
			"<path d=\"M196 198 C208 192 226 192 238 198\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M274 190 C288 178 306 178 318 186\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M198 208 C210 204 226 204 238 208\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M278 208 C290 204 304 204 316 208\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<circle cx=\"220\" cy=\"212\" r=\"5\" fill=\"#2b2b2b\"/>",
			"<circle cx=\"292\" cy=\"212\" r=\"5\" fill=\"#2b2b2b\"/>"
		],
		mouth: ["<path d=\"M224 274 C246 268 272 262 300 246\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "<path d=\"M294 238 C302 242 306 248 306 256\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"]
	},
	happy: {
		key: "happy",
		label: "happy",
		description: "raised brows, bright open eyes, wide smile with corners up",
		eyes: [
			"<path d=\"M192 186 C206 176 224 176 238 184\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M274 184 C288 176 306 176 320 186\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M196 210 C210 198 228 198 240 210\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M272 210 C284 198 302 198 316 210\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<circle cx=\"220\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>",
			"<circle cx=\"292\" cy=\"212\" r=\"6\" fill=\"#2b2b2b\"/>"
		],
		mouth: ["<path d=\"M218 258 C236 284 276 284 294 258\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "<path d=\"M238 282 C250 288 262 288 274 282\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"]
	},
	surprised: {
		key: "surprised",
		label: "surprised",
		description: "high brows, wide eyes, small round open mouth",
		eyes: [
			"<path d=\"M190 180 C204 170 222 170 238 178\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M274 178 C290 170 308 170 322 180\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M194 208 C208 190 230 190 242 208\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M270 208 C282 190 304 190 318 208\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<circle cx=\"220\" cy=\"212\" r=\"7.5\" fill=\"#2b2b2b\"/>",
			"<circle cx=\"292\" cy=\"212\" r=\"7.5\" fill=\"#2b2b2b\"/>"
		],
		mouth: ["<circle cx=\"256\" cy=\"268\" r=\"11\" fill=\"#2b2b2b\"/>"]
	},
	angry: {
		key: "angry",
		label: "angry",
		description: "sharp brows angled down toward the nose, narrowed eyes, tight mouth corners down",
		eyes: [
			"<path d=\"M190 186 C206 196 224 204 240 210\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M322 186 C306 196 288 204 272 210\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"7\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M198 212 C210 214 224 218 236 222\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<path d=\"M314 212 C302 214 288 218 276 222\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
			"<circle cx=\"220\" cy=\"212\" r=\"5.5\" fill=\"#2b2b2b\"/>",
			"<circle cx=\"292\" cy=\"212\" r=\"5.5\" fill=\"#2b2b2b\"/>"
		],
		mouth: ["<path d=\"M218 282 C234 264 250 268 256 270 C262 268 278 264 294 282\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "<path d=\"M240 284 L272 284\" fill=\"none\" stroke=\"#2b2b2b\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>"]
	}
};
function recipeFor(expression) {
	const recipe = RECIPES[expression];
	if (!recipe) throw new Error(`Unknown expression: ${String(expression)}`);
	return recipe;
}
/** Transform one recipe's eyes and mouth into the target face frame. */
function expressionElements(expression, transform = IDENTITY_TRANSFORM) {
	const recipe = recipeFor(expression);
	return {
		eyes: recipe.eyes.map((element) => transformElement(element, transform)),
		mouth: recipe.mouth.map((element) => transformElement(element, transform))
	};
}
var EXPRESSION_PATTERNS = [
	{
		key: "smirk",
		re: /\bsmirk(?:ing|s|ed)?\b/i
	},
	{
		key: "smirk",
		re: /비웃|스머크|썩소/
	},
	{
		key: "grumpy",
		re: /\bgrump(?:y|ily|iness)?\b/i
	},
	{
		key: "grumpy",
		re: /심술|퉁퉁|불만/
	},
	{
		key: "happy",
		re: /\bhapp(?:y|ily|iness)\b/i
	},
	{
		key: "happy",
		re: /행복|기쁘|기뻐|웃는|방긋/
	},
	{
		key: "surprised",
		re: /\bsurpris(?:e|ed|ing)\b/i
	},
	{
		key: "surprised",
		re: /놀라|놀란|깜짝/
	},
	{
		key: "angry",
		re: /\bang(?:ry|rily|er)\b/i
	},
	{
		key: "angry",
		re: /화난|화가|분노|짜증/
	}
];
/**
* Read the requested expression from the request text (English or Korean).
* Returns null when the text names no expression.
*/
function readExpression(text) {
	let best = null;
	for (const pattern of EXPRESSION_PATTERNS) {
		const match = pattern.re.exec(text);
		if (!match) continue;
		if (!best || match.index < best.index) best = {
			key: pattern.key,
			index: match.index
		};
	}
	return best ? best.key : null;
}
var PINK_FILL = "#e58a8a";
function parseAttributes(tag) {
	const attrs = {};
	const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
	let match = re.exec(tag);
	while (match) {
		attrs[match[1].toLowerCase()] = match[2];
		match = re.exec(tag);
	}
	return attrs;
}
/** Centroid of every coordinate pair in a path (affine-equivariant). */
function pathCentroid(d) {
	const tokens = tokenizePath(d);
	let sumX = 0;
	let sumY = 0;
	let count = 0;
	for (let i = 0; i + 1 < tokens.length; i += 1) {
		const x = tokens[i];
		const y = tokens[i + 1];
		if (x?.kind === "number" && y?.kind === "number") {
			sumX += x.value;
			sumY += y.value;
			count += 1;
			i += 1;
		}
	}
	if (count === 0) return null;
	return {
		x: sumX / count,
		y: sumY / count
	};
}
function elementCentroid(tag) {
	const name = /^<([a-zA-Z]+)/.exec(tag)?.[1]?.toLowerCase();
	const attrs = parseAttributes(tag);
	if (name === "path" && attrs.d) return pathCentroid(attrs.d);
	if (name === "circle" || name === "ellipse") {
		const cx = Number(attrs.cx ?? "0");
		const cy = Number(attrs.cy ?? "0");
		if (Number.isFinite(cx) && Number.isFinite(cy)) return {
			x: cx,
			y: cy
		};
	}
	if (name === "polygon" && attrs.points) {
		const numbers = (attrs.points.match(/-?\d*\.?\d+/g) ?? []).map(Number);
		let sumX = 0;
		let sumY = 0;
		let count = 0;
		for (let i = 0; i + 1 < numbers.length; i += 2) {
			sumX += numbers[i];
			sumY += numbers[i + 1];
			count += 1;
		}
		if (count > 0) return {
			x: sumX / count,
			y: sumY / count
		};
	}
	return null;
}
function groupRange(svg, id) {
	const match = new RegExp(`<g\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>([\\s\\S]*?)<\\/g>`, "i").exec(svg);
	if (!match) return null;
	const openTagLength = match[0].indexOf(">") + 1;
	const innerStart = match.index + openTagLength;
	return {
		innerStart,
		innerEnd: innerStart + match[1].length,
		inner: match[1]
	};
}
function faceTransform(pupils, nose) {
	const dx = pupils[1].x - pupils[0].x;
	const dy = pupils[1].y - pupils[0].y;
	const separation = Math.hypot(dx, dy);
	const canonicalSeparation = Math.hypot(CANONICAL_PUPILS[1].x - CANONICAL_PUPILS[0].x, CANONICAL_PUPILS[1].y - CANONICAL_PUPILS[0].y);
	if (separation < 1e-6) return null;
	const a = dx / canonicalSeparation;
	const b = dy / canonicalSeparation;
	return {
		a,
		b,
		tx: nose.x - (a * CANONICAL_NOSE.x - b * CANONICAL_NOSE.y),
		ty: nose.y - (b * CANONICAL_NOSE.x + a * CANONICAL_NOSE.y)
	};
}
/**
* Find the face frame of a drawing from its eyes/mouth groups, two pupil
* circles and the pink nose path. Returns null instead of guessing when any
* of those is missing or ambiguous.
*/
function findFace(svg) {
	const eyes = groupRange(svg, "eyes");
	const mouth = groupRange(svg, "mouth");
	if (!eyes || !mouth) return null;
	const circles = eyes.inner.match(/<circle\b[^>]*\/?>/gi) ?? [];
	if (circles.length !== 2) return null;
	const pupilPoints = [];
	for (const circle of circles) {
		const attrs = parseAttributes(circle);
		const cx = Number(attrs.cx);
		const cy = Number(attrs.cy);
		if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
		pupilPoints.push({
			x: cx,
			y: cy
		});
	}
	pupilPoints.sort((left, right) => left.x - right.x || left.y - right.y);
	const pupils = [pupilPoints[0], pupilPoints[1]];
	const mid = {
		x: (pupils[0].x + pupils[1].x) / 2,
		y: (pupils[0].y + pupils[1].y) / 2
	};
	const separation = Math.hypot(pupils[1].x - pupils[0].x, pupils[1].y - pupils[0].y);
	const pinkElements = svg.match(/<(?:path|polygon|circle|ellipse)\b[^>]*\/?>/gi) ?? [];
	let nose = null;
	let bestDistance = 1e400;
	for (const element of pinkElements) {
		if ((parseAttributes(element).fill ?? "").toLowerCase() !== PINK_FILL) continue;
		const centroid = elementCentroid(element);
		if (!centroid) continue;
		const distance = Math.hypot(centroid.x - mid.x, centroid.y - mid.y);
		if (distance < bestDistance) {
			bestDistance = distance;
			nose = centroid;
		}
	}
	if (!nose || bestDistance > separation * .75) return null;
	const transform = faceTransform(pupils, nose);
	if (!transform) return null;
	return {
		transform,
		nose,
		pupils,
		eyesInnerStart: eyes.innerStart,
		eyesInnerEnd: eyes.innerEnd,
		mouthInnerStart: mouth.innerStart,
		mouthInnerEnd: mouth.innerEnd
	};
}
function groupLines(svg, id) {
	const range = groupRange(svg, id);
	if (!range) throw new Error(`Missing group ${id} in hero SVG.`);
	return range.inner.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
}
var HERO_HEAD_ELEMENTS = groupLines(HERO_CAT_SVG, "head");
var HERO_EYES_ELEMENTS = groupLines(HERO_CAT_SVG, "eyes");
var HERO_PUPILS = (() => {
	const points = HERO_EYES_ELEMENTS.filter((line) => line.startsWith("<circle")).map((line) => {
		const attrs = parseAttributes(line);
		return {
			x: Number(attrs.cx),
			y: Number(attrs.cy)
		};
	});
	points.sort((left, right) => left.x - right.x);
	return [points[0], points[1]];
})();
var HERO_NOSE = (() => {
	const mid = {
		x: (HERO_PUPILS[0].x + HERO_PUPILS[1].x) / 2,
		y: (HERO_PUPILS[0].y + HERO_PUPILS[1].y) / 2
	};
	let best = null;
	for (const line of HERO_HEAD_ELEMENTS) {
		if (parseAttributes(line).fill?.toLowerCase() !== PINK_FILL) continue;
		const centroid = elementCentroid(line);
		if (!centroid) continue;
		const distance = Math.hypot(centroid.x - mid.x, centroid.y - mid.y);
		if (!best || distance < best.distance) best = {
			point: centroid,
			distance
		};
	}
	if (!best) throw new Error("Hero head has no nose.");
	return best.point;
})();
var HERO_FACE = (() => {
	const transform = faceTransform(HERO_PUPILS, HERO_NOSE);
	if (!transform) throw new Error("Hero face frame could not be built.");
	return transform;
})();
function poseHead(scale, degrees, dx, dy, pivot = {
	x: 256,
	y: 220
}) {
	return compose(translation(dx, dy), compose(rotation(degrees, pivot.x, pivot.y), scaling(scale, pivot.x, pivot.y)));
}
/** Sketch path helper: stroked-and-filled path with round caps and joins. */
function sp(d, fill, width = 6) {
	return `<path d="${d}" fill="${fill}" stroke="#2b2b2b" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
/** Sketch line helper: unstroked-fill path. */
function sl(d, width = 5, stroke = "#2b2b2b") {
	return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
/** Sketch button helper. */
function sb(cx, cy, r = 7) {
	return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
}
var YELLOW = "#f2c14e";
var GRAY = "#9aa0aa";
var PINK = "#e58a8a";
var RIM = "#e0a92e";
var POSE_SKETCHES = {
	"three-quarter": {
		head: poseHead(.96, -9, -28, 0),
		body: [
			sp("M232 310 C186 310 158 344 156 390 C154 436 188 460 232 460 C276 460 310 436 308 390 C306 344 278 310 232 310 Z", YELLOW),
			sl("M224 318 C214 362 216 418 228 456", 6, RIM),
			sl("M252 330 C258 374 258 420 252 452", 5, RIM),
			sb(222, 356),
			sb(224, 398)
		],
		limbs: [
			sp("M186 446 C180 468 186 486 200 486 C214 486 218 470 216 452", GRAY),
			sp("M270 446 C276 468 270 486 256 486 C242 486 238 470 240 452", GRAY),
			sp("M306 402 C344 404 366 428 360 450 C354 464 338 460 336 448 Z", GRAY),
			sl("M172 372 C156 380 154 398 164 404", 5)
		]
	},
	sitting: {
		head: poseHead(1, 0, 0, -34),
		body: [
			sp("M256 300 C196 300 160 336 156 386 C152 442 192 474 256 474 C320 474 360 442 356 386 C352 336 316 300 256 300 Z", YELLOW),
			sl("M256 306 L256 470", 6, RIM),
			sl("M222 330 C214 376 214 430 222 466", 5, RIM),
			sl("M290 330 C298 376 298 430 290 466", 5, RIM),
			sb(256, 352),
			sb(256, 398)
		],
		limbs: [
			sp("M338 408 C378 414 386 452 350 466 C320 478 268 478 226 468 C252 452 304 450 322 432 Z", GRAY),
			sp("M196 462 C190 478 198 490 212 490 C226 490 230 476 226 460", GRAY),
			sp("M316 462 C322 478 314 490 300 490 C286 490 282 476 286 460", GRAY),
			sl("M166 356 C146 366 142 388 154 398", 5),
			sl("M346 356 C366 366 370 388 358 398", 5)
		]
	},
	walking: {
		head: poseHead(.98, -5, -16, -12),
		body: [
			sp("M246 306 C190 306 154 340 150 384 C146 430 182 456 238 458 C296 460 330 432 328 386 C326 342 300 306 246 306 Z", YELLOW),
			sl("M244 312 C236 356 240 414 252 454", 6, RIM),
			sl("M272 326 C278 370 278 416 272 450", 5, RIM),
			sb(244, 352),
			sb(246, 394)
		],
		limbs: [
			sp("M196 430 C166 436 138 446 142 464 C146 478 166 476 172 464 C176 456 190 452 208 452 Z", GRAY),
			sp("M300 448 C304 470 296 488 282 488 C268 488 264 472 270 454", GRAY),
			sp("M328 390 C362 376 396 384 402 406 C406 420 392 426 384 414", GRAY),
			sl("M170 356 C148 366 144 386 156 396", 5),
			sl("M310 356 C330 350 342 362 340 378", 5)
		]
	},
	umbrella: {
		head: poseHead(.9, 4, 4, 58),
		body: [
			sp("M256 356 C206 356 174 384 172 420 C170 452 200 472 256 472 C312 472 342 452 340 420 C338 384 306 356 256 356 Z", YELLOW),
			sl("M256 362 L256 468", 6, RIM),
			sb(256, 392, 6),
			sb(256, 428, 6)
		],
		limbs: [
			sp("M244 116 C252 56 302 28 360 28 C414 28 462 58 474 116 C456 102 438 102 422 116 C404 100 380 100 362 116 C350 104 326 104 314 116 C296 100 272 100 252 116 Z", PINK),
			sl("M360 116 L360 300", 6),
			sl("M360 300 C360 318 344 322 336 310", 6),
			sp("M304 386 C334 366 344 324 354 302 C358 292 368 292 368 304 C366 344 344 386 318 398 Z", GRAY),
			sp("M220 462 C214 478 222 490 236 490 C250 490 254 476 250 460", GRAY),
			sp("M292 462 C298 478 290 490 276 490 C262 490 258 476 262 460", GRAY),
			sp("M336 426 C360 430 372 450 364 464 C358 474 344 470 344 460 Z", GRAY)
		]
	},
	peeking: {
		head: poseHead(1.16, 3, 0, 8),
		body: [
			sp("M256 342 C204 342 172 386 170 436 C168 470 196 488 256 488 C316 488 344 470 342 436 C340 386 308 342 256 342 Z", YELLOW),
			sl("M256 350 L256 484", 6, RIM),
			sb(256, 400),
			sb(256, 442)
		],
		limbs: [
			sp("M196 452 C176 456 166 472 174 484 C182 494 204 492 214 480 C220 470 214 454 196 452 Z", GRAY),
			sp("M316 452 C336 456 346 472 338 484 C330 494 308 492 298 480 C292 470 298 454 316 452 Z", GRAY),
			sp("M340 458 C364 462 378 478 370 490 C362 498 348 494 348 482 Z", GRAY)
		]
	},
	leaning: {
		head: poseHead(.97, 11, 26, -4),
		body: [
			sp("M276 306 C224 306 190 338 186 382 C182 428 216 458 270 460 C328 462 362 434 360 388 C358 344 330 306 276 306 Z", YELLOW),
			sl("M276 312 C270 356 272 414 282 456", 6, RIM),
			sl("M304 328 C310 372 310 418 304 452", 5, RIM),
			sb(274, 352),
			sb(278, 396)
		],
		limbs: [
			sp("M226 448 C220 470 228 486 242 486 C256 486 260 470 256 452", GRAY),
			sp("M310 450 C316 472 308 486 294 486 C280 486 276 470 282 454", GRAY),
			sp("M344 350 C368 356 380 378 366 394 C356 404 342 396 344 384 Z", GRAY),
			sp("M360 404 C392 410 408 434 398 452 C390 464 376 458 374 446 Z", GRAY)
		]
	},
	"looking-up": {
		head: poseHead(.96, -4, 0, -38),
		body: [
			sp("M256 282 C204 282 170 322 168 372 C166 428 198 462 256 462 C314 462 346 428 344 372 C342 322 308 282 256 282 Z", YELLOW),
			sl("M256 290 L256 456", 6, RIM),
			sl("M222 316 C214 362 214 414 222 452", 5, RIM),
			sl("M290 316 C298 362 298 414 290 452", 5, RIM),
			sb(256, 336),
			sb(256, 382)
		],
		limbs: [
			sp("M198 446 C192 468 198 486 212 486 C226 486 230 470 228 452", GRAY),
			sp("M314 446 C320 468 314 486 300 486 C286 486 282 470 284 452", GRAY),
			sp("M344 392 C374 370 398 350 392 330 C388 316 372 320 370 336 Z", GRAY),
			sl("M170 356 C150 366 148 386 160 394", 5)
		]
	},
	"hugging-knees": {
		head: poseHead(.92, 5, -4, -14),
		body: [
			sp("M256 296 C216 296 190 330 190 376 C190 424 216 454 256 454 C296 454 322 424 322 376 C322 330 296 296 256 296 Z", YELLOW),
			sl("M256 304 L256 448", 6, RIM),
			sb(256, 340, 6),
			sb(256, 382, 6)
		],
		limbs: [
			sp("M214 368 C190 372 178 396 182 420 C186 440 208 446 224 434 C238 424 238 398 228 378 Z", YELLOW),
			sp("M298 368 C322 372 334 396 330 420 C326 440 304 446 288 434 C274 424 274 398 284 378 Z", YELLOW),
			sp("M188 338 C168 352 164 384 182 400 C194 410 208 404 206 390 C204 376 196 364 200 344 Z", GRAY),
			sp("M324 338 C344 352 348 384 330 400 C318 410 304 404 306 390 C308 376 316 364 312 344 Z", GRAY),
			sp("M232 450 C226 468 234 484 248 484 C262 484 266 468 262 452", GRAY),
			sp("M280 450 C286 468 278 484 264 484 C250 484 246 468 250 452", GRAY),
			sp("M318 414 C348 420 360 446 346 464 C336 476 320 468 322 456 Z", GRAY)
		]
	}
};
Object.keys(POSE_SKETCHES);
function unit(random) {
	const value = random();
	if (!Number.isFinite(value)) return .5;
	return Math.min(Math.max(value, 0), 1);
}
/** Small per-draw jitter: ±2 px translation and ±0.6° rotation. */
function jitterTransform(random = Math.random) {
	const dx = (unit(random) * 2 - 1) * 2;
	const dy = (unit(random) * 2 - 1) * 2;
	const degrees = (unit(random) * 2 - 1) * .6;
	return compose(translation(dx, dy), rotation(degrees, 256, 256));
}
/**
* Build one per-pose sketch of the hero cat with the given expression. The
* random source jitters the whole sketch per draw; pass a seeded source for
* repeatable output (a constant 0.5 gives no jitter).
*/
function buildPoseSketch(poseKey, expression = "grumpy", random = Math.random) {
	const layout = POSE_SKETCHES[poseKey];
	if (!layout) throw new Error(`Unknown pose: ${poseKey}`);
	const recipe = recipeFor(expression);
	const jitter = jitterTransform(random);
	const headTransform = compose(jitter, layout.head);
	const faceTransform = compose(headTransform, HERO_FACE);
	const head = HERO_HEAD_ELEMENTS.map((element) => transformElement(element, headTransform));
	const eyes = recipe.eyes.map((element) => transformElement(element, faceTransform));
	const mouth = recipe.mouth.map((element) => transformElement(element, faceTransform));
	const body = layout.body.map((element) => transformElement(element, jitter));
	const limbs = layout.limbs.map((element) => transformElement(element, jitter));
	return [
		"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 512 512\" width=\"512\" height=\"512\">",
		"<g id=\"head\">",
		...head,
		"</g>",
		"<g id=\"body\">",
		...body,
		"</g>",
		"<g id=\"eyes\">",
		...eyes,
		"</g>",
		"<g id=\"mouth\">",
		...mouth,
		"</g>",
		"<g id=\"limbs\">",
		...limbs,
		"</g>",
		"</svg>"
	].join("\n");
}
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
* Base continuation rules appended to a follow-up user message. Expression
* follow-ups replace only #eyes/#mouth; motion follow-ups replace only
* #body/#limbs. Expression recipes are added per request by
* buildFollowUpInstruction so only the pressed expression is sent.
*/
var CONTINUATION_INSTRUCTION = "This is a follow-up to your previous drawing. Copy the previous SVG and keep the exact same character identity, palette, element count and element order. Expression follow-ups (smirk, angry, happy, surprised, grumpy frown) change ONLY the elements inside <g id=\"eyes\"> and <g id=\"mouth\">; brows live in <g id=\"eyes\">. Motion follow-ups (waving, walking, jumping, holding an umbrella) change ONLY the elements inside <g id=\"body\"> and <g id=\"limbs\"> and keep <g id=\"head\">, <g id=\"eyes\"> and <g id=\"mouth\"> identical. Do not redraw, reorder or add anything else. Return the complete updated SVG.";
/**
* Fresh cat prompts get the hero SVG only as a labelled STYLE / CHARACTER
* FAMILY sheet in a user message — never as an assistant turn to continue.
* Used when DRAW_POSE_SKETCH=0 switches back to the Dec 16 style-sheet prompt.
*/
var CAT_STYLE_SHEET_INSTRUCTION = "Here is the canonical hero character as a STYLE / CHARACTER-FAMILY sheet only. Use it for the design language and palette only: do not copy its pose, proportions or coordinates.";
/** Fresh cat prompts lead with a per-pose sketch built in src/server/rig.ts. */
var POSE_SKETCH_INSTRUCTION = "Here is a pose sketch of the character, drawn as a composition guide. Redraw this exact pose in the hand-drawn sketch style: keep the head position and tilt, the body and limb layout, the props and the expression on its face, and turn the clean lines into wobbling pencil-and-ink strokes with overshoots, a thin pencil pass and short hatch marks. Keep the same character-family palette and design.";
/** Appended to a fresh cat prompt after the pose/composition directive. */
var CAT_FRESH_INSTRUCTION = "Draw this cat as a fresh original composition that follows the pose sketch: keep its head tilt and body proportions, and the same character-family design language and the same face design. The expression on the sketch is the requested one; the request text wins if it asks for another expression.";
/** True unless DRAW_POSE_SKETCH=0 switches back to the Dec 16 style sheet. */
function poseSketchEnabled() {
	return process.env.DRAW_POSE_SKETCH !== "0";
}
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
	return /\bcats?\b/i.test(input) || input.includes("고양이");
}
/**
* Fresh (no previousSvg) cat prompts lead with a per-pose sketch (or the
* Dec 16 style sheet when DRAW_POSE_SKETCH=0) and a random pose directive;
* every other prompt keeps the plain two-message shape with no reference and
* no pose director.
*/
function buildFreshMessages(input, pose = null, expression, random = Math.random) {
	if (!mentionsCat(input)) return [{
		role: "system",
		content: SYSTEM_PROMPT
	}, {
		role: "user",
		content: input
	}];
	const chosen = pose ?? choosePose();
	const resolvedExpression = expression ?? readExpression(input) ?? "grumpy";
	const reference = poseSketchEnabled() ? `${POSE_SKETCH_INSTRUCTION}\n\n${buildPoseSketch(chosen.key, resolvedExpression, random)}` : `${CAT_STYLE_SHEET_INSTRUCTION}\n\n${HERO_CAT_SVG}`;
	return [{
		role: "system",
		content: SYSTEM_PROMPT
	}, {
		role: "user",
		content: [
			reference,
			input,
			`Pose and composition: ${chosen.directive}.`,
			CAT_FRESH_INSTRUCTION
		].join("\n\n")
	}];
}
/**
* Build the follow-up instruction for one request. When the request names an
* expression, only that expression's recipe is spelled out, with its eyes and
* mouth elements already placed on the previous drawing's face.
*/
function buildFollowUpInstruction(input, previousSvg) {
	const expression = readExpression(input);
	if (!expression) return CONTINUATION_INSTRUCTION;
	const recipe = recipeFor(expression);
	const face = findFace(previousSvg);
	const elements = expressionElements(expression, face?.transform);
	const placement = face ? "These coordinates are already placed on the previous drawing's face; do not move them." : "Place these elements on the face at the same relative position.";
	return [
		CONTINUATION_INSTRUCTION,
		`Requested expression: ${recipe.label} - ${recipe.description}. Replace ONLY the contents of <g id="eyes"> with exactly these elements:`,
		...elements.eyes,
		"Replace ONLY the contents of <g id=\"mouth\"> with exactly these elements:",
		...elements.mouth,
		`${placement} Do not change any other element.`
	].join("\n");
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
* Read the optional previousSvg conversation context. It is rebuilt from
* allowed SVG tags and typed attribute values (one element per line) before it
* can be sent upstream; anything that is not one complete drawing is a 400.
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
	const canonical = canonicalizeDrawing(raw);
	if (!canonical) return {
		ok: false,
		error: "previousSvg must be one complete SVG drawing."
	};
	return {
		ok: true,
		value: canonical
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
			content: `${input}\n\n${buildFollowUpInstruction(input, previousSvg)}`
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
		const firstByteDeadline = Date.now() + firstByteTimeout;
		const headerBudget = Math.max(0, Math.min(firstByteDeadline, deadline) - Date.now());
		let headersTimedOut = false;
		let upstream;
		try {
			upstream = await new Promise((resolve, reject) => {
				let settled = false;
				const timer = setTimeout(() => {
					if (settled) return;
					settled = true;
					headersTimedOut = true;
					attemptController.abort();
					reject(/* @__PURE__ */ new Error("first-byte-timeout"));
				}, headerBudget);
				fetch(FIREWORKS_CHAT_URL, {
					method: "POST",
					headers: {
						"content-type": "application/json",
						authorization: `Bearer ${apiKey}`
					},
					body: upstreamBodyText,
					signal: attemptController.signal
				}).then((response) => {
					if (settled) {
						response.body?.cancel().catch(() => {});
						return;
					}
					settled = true;
					clearTimeout(timer);
					resolve(response);
				}, (error) => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					reject(error);
				});
			});
		} catch {
			request.signal.removeEventListener("abort", onRequestAbort);
			if (request.signal.aborted) return fallback("connect-failed");
			if (headersTimedOut) {
				if (attempts === 1 && Date.now() < deadline) continue;
				return fallback("first-byte-timeout", 0);
			}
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
		let sawDrawing = false;
		let upstreamDone = false;
		let reroll = false;
		let timedOut = false;
		let readFailed = false;
		while (!sawDrawing && !upstreamDone) {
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
			if (parsed.done) upstreamDone = true;
			for (const delta of parsed.deltas) if (delta.length > 0) {
				buffered.push(delta);
				sawDrawing = true;
			}
			if (servedModel && attempts === 1 && isSlowModel(servedModel, slowModels)) {
				reroll = true;
				break;
			}
		}
		if (upstreamDone && !sawDrawing) {
			const tail = extractor.flush();
			if (tail.length > 0) {
				buffered.push(tail);
				sawDrawing = true;
			}
		}
		if (reroll || timedOut || readFailed || !sawDrawing) {
			attemptController.abort();
			try {
				await reader.cancel();
			} catch {}
			request.signal.removeEventListener("abort", onRequestAbort);
			if (request.signal.aborted) return fallback("connect-failed");
			if (attempts === 1 && Date.now() < deadline) continue;
			if (timedOut) return fallback("first-byte-timeout", upstream.status);
			if (reroll) return fallback("slow-model", upstream.status);
			if (readFailed) return fallback("upstream-error", upstream.status);
			return fallback("no-drawing", upstream.status);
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
