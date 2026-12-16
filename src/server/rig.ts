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
import { HERO_CAT_SVG } from '../examples/hero-cat';

export type Point = { x: number; y: number };

/**
 * Complex similarity transform: x' = a*x - b*y + tx, y' = b*x + a*y + ty.
 * Scale is hypot(a, b), rotation is atan2(b, a).
 */
export type Similarity = {
  a: number;
  b: number;
  tx: number;
  ty: number;
};

export const IDENTITY_TRANSFORM: Similarity = { a: 1, b: 0, tx: 0, ty: 0 };

export function identityTransform(): Similarity {
  return { ...IDENTITY_TRANSFORM };
}

export function translation(dx: number, dy: number): Similarity {
  return { a: 1, b: 0, tx: dx, ty: dy };
}

/** Rotation in degrees around (cx, cy). */
export function rotation(degrees: number, cx = 0, cy = 0): Similarity {
  const radians = (degrees * Math.PI) / 180;
  const a = Math.cos(radians);
  const b = Math.sin(radians);
  return {
    a,
    b,
    tx: cx - (a * cx - b * cy),
    ty: cy - (b * cx + a * cy),
  };
}

/** Uniform scale around (cx, cy). */
export function scaling(factor: number, cx = 0, cy = 0): Similarity {
  return {
    a: factor,
    b: 0,
    tx: cx - factor * cx,
    ty: cy - factor * cy,
  };
}

/** Compose two transforms: apply `inner` first, then `outer`. */
export function compose(outer: Similarity, inner: Similarity): Similarity {
  return {
    a: outer.a * inner.a - outer.b * inner.b,
    b: outer.a * inner.b + outer.b * inner.a,
    tx: outer.a * inner.tx - outer.b * inner.ty + outer.tx,
    ty: outer.b * inner.tx + outer.a * inner.ty + outer.ty,
  };
}

export function applyPoint(t: Similarity, p: Point): Point {
  return {
    x: t.a * p.x - t.b * p.y + t.tx,
    y: t.b * p.x + t.a * p.y + t.ty,
  };
}

export function transformScale(t: Similarity): number {
  return Math.hypot(t.a, t.b);
}

/**
 * Build the similarity that maps `fromA` onto `toA` and `fromB` onto `toB`.
 * Returns null when the source points coincide (no unique similarity).
 */
export function similarityFromPoints(
  fromA: Point,
  fromB: Point,
  toA: Point,
  toB: Point,
): Similarity | null {
  const ux = fromB.x - fromA.x;
  const uy = fromB.y - fromA.y;
  const vx = toB.x - toA.x;
  const vy = toB.y - toA.y;
  const fromLen2 = ux * ux + uy * uy;
  if (fromLen2 < 1e-9) return null;
  // Complex division v / u.
  const a = (vx * ux + vy * uy) / fromLen2;
  const b = (vy * ux - vx * uy) / fromLen2;
  return {
    a,
    b,
    tx: toA.x - (a * fromA.x - b * fromA.y),
    ty: toA.y - (b * fromA.x + a * fromA.y),
  };
}

function formatNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const clean = Object.is(rounded, -0) ? 0 : rounded;
  return Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
}

type PathToken = { kind: 'command'; value: string } | { kind: 'number'; value: number };

function tokenizePath(d: string): PathToken[] {
  const tokens: PathToken[] = [];
  const re = /[A-Za-z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g;
  let match = re.exec(d);
  while (match) {
    const raw = match[0];
    if (/^[A-Za-z]$/.test(raw)) tokens.push({ kind: 'command', value: raw });
    else tokens.push({ kind: 'number', value: Number(raw) });
    match = re.exec(d);
  }
  return tokens;
}

/**
 * Bake a similarity transform into path data. Only absolute M, L, C and Z
 * commands are accepted; anything else throws because it cannot be
 * transformed exactly without re-interpreting the curve.
 */
export function transformPath(d: string, t: Similarity): string {
  const tokens = tokenizePath(d);
  const out: string[] = [];
  let index = 0;

  const readPairs = (count: number): Point[] => {
    const points: Point[] = [];
    for (let i = 0; i < count; i += 1) {
      const x = tokens[index];
      const y = tokens[index + 1];
      if (!x || x.kind !== 'number' || !y || y.kind !== 'number') {
        throw new Error('Path command is missing coordinates.');
      }
      points.push(applyPoint(t, { x: x.value, y: y.value }));
      index += 2;
    }
    return points;
  };

  const fmtPoint = (p: Point) => `${formatNumber(p.x)} ${formatNumber(p.y)}`;

  while (index < tokens.length) {
    const token = tokens[index];
    if (!token || token.kind !== 'command') {
      throw new Error('Path data must start each segment with a command.');
    }
    const command = token.value;
    index += 1;
    if (command === 'M' || command === 'L') {
      // One or more coordinate pairs; first pair for M, then implicit L.
      let first = true;
      while (index < tokens.length && tokens[index]?.kind === 'number') {
        const [point] = readPairs(1);
        const name = command === 'M' && !first ? 'L' : command;
        out.push(`${name} ${fmtPoint(point!)}`);
        first = false;
      }
      if (first) throw new Error(`Path command ${command} has no coordinates.`);
    } else if (command === 'C') {
      let first = true;
      while (index < tokens.length && tokens[index]?.kind === 'number') {
        const points = readPairs(3);
        out.push(
          `C ${fmtPoint(points[0]!)} ${fmtPoint(points[1]!)} ${fmtPoint(points[2]!)}`,
        );
        first = false;
      }
      if (first) throw new Error('Path command C has no coordinates.');
    } else if (command === 'Z') {
      out.push('Z');
    } else {
      throw new Error(`Unsupported path command: ${command}`);
    }
  }

  return out.join(' ');
}

export type TransformableShape = 'path' | 'circle';

/**
 * Bake a similarity transform into one path or circle element. Any other
 * element or shape throws: it cannot be transformed exactly.
 */
export function transformElement(markup: string, t: Similarity): string {
  const trimmed = markup.trim();
  if (/^<path\b[^>]*\/>$/.test(trimmed)) {
    if (!/\bd="[^"]*"/.test(trimmed)) {
      throw new Error('Path element is missing its d attribute.');
    }
    return trimmed.replace(/\bd="([^"]*)"/, (_match, d: string) => {
      return `d="${transformPath(d, t)}"`;
    });
  }
  if (/^<circle\b[^>]*\/>$/.test(trimmed)) {
    const readNumber = (name: string): number => {
      const match = new RegExp(`\\b${name}="([^"]*)"`).exec(trimmed);
      if (!match) throw new Error(`Circle element is missing ${name}.`);
      const value = Number(match[1]);
      if (!Number.isFinite(value)) throw new Error(`Circle ${name} is not a number.`);
      return value;
    };
    const center = applyPoint(t, { x: readNumber('cx'), y: readNumber('cy') });
    const radius = readNumber('r') * transformScale(t);
    return trimmed
      .replace(/\bcx="[^"]*"/, `cx="${formatNumber(center.x)}"`)
      .replace(/\bcy="[^"]*"/, `cy="${formatNumber(center.y)}"`)
      .replace(/\br="[^"]*"/, `r="${formatNumber(radius)}"`);
  }
  throw new Error('Only path and circle elements can be transformed.');
}

/* ------------------------------------------------------------------ */
/* Expression recipes                                                  */
/* ------------------------------------------------------------------ */

export const EXPRESSIONS = [
  'grumpy',
  'smirk',
  'happy',
  'surprised',
  'angry',
] as const;

export type ExpressionKey = (typeof EXPRESSIONS)[number];

export type ExpressionRecipe = {
  readonly key: ExpressionKey;
  readonly label: string;
  readonly description: string;
  /** Canonical eyes-group elements: brows, lids and two level pupils. */
  readonly eyes: readonly string[];
  /** Canonical mouth-group elements. */
  readonly mouth: readonly string[];
};

export const CANONICAL_PUPILS: readonly [Point, Point] = [
  { x: 220, y: 212 },
  { x: 292, y: 212 },
];
export const CANONICAL_NOSE: Point = { x: 256, y: 236 };

const RECIPES: Readonly<Record<ExpressionKey, ExpressionRecipe>> = {
  grumpy: {
    key: 'grumpy',
    label: 'grumpy',
    description:
      'furrowed brows angled toward the nose, narrowed eyes, mouth corners down',
    eyes: [
      '<path d="M192 190 C204 196 222 200 238 204" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M320 190 C308 196 290 200 274 204" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M196 212 C208 208 224 210 238 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M316 212 C304 208 288 210 274 214" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="220" cy="212" r="4.5" fill="#2b2b2b"/>',
      '<circle cx="292" cy="212" r="4.5" fill="#2b2b2b"/>',
    ],
    mouth: [
      '<path d="M222 278 C240 262 272 262 290 278" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M244 286 C252 290 260 290 268 286" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
  },
  smirk: {
    key: 'smirk',
    label: 'smirk',
    description:
      'one brow arched higher, half-lidded eyes, asymmetric mouth with the left end flat and the right end pulled up with a cheek-crease tick',
    eyes: [
      '<path d="M196 198 C208 192 226 192 238 198" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M274 190 C288 178 306 178 318 186" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M198 208 C210 204 226 204 238 208" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M278 208 C290 204 304 204 316 208" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="220" cy="212" r="5" fill="#2b2b2b"/>',
      '<circle cx="292" cy="212" r="5" fill="#2b2b2b"/>',
    ],
    mouth: [
      '<path d="M224 274 C246 268 272 262 300 246" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M294 238 C302 242 306 248 306 256" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
  },
  happy: {
    key: 'happy',
    label: 'happy',
    description: 'raised brows, bright open eyes, wide smile with corners up',
    eyes: [
      '<path d="M192 186 C206 176 224 176 238 184" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M274 184 C288 176 306 176 320 186" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M196 210 C210 198 228 198 240 210" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M272 210 C284 198 302 198 316 210" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="220" cy="212" r="6" fill="#2b2b2b"/>',
      '<circle cx="292" cy="212" r="6" fill="#2b2b2b"/>',
    ],
    mouth: [
      '<path d="M218 258 C236 284 276 284 294 258" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M238 282 C250 288 262 288 274 282" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
  },
  surprised: {
    key: 'surprised',
    label: 'surprised',
    description: 'high brows, wide eyes, small round open mouth',
    eyes: [
      '<path d="M190 180 C204 170 222 170 238 178" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M274 178 C290 170 308 170 322 180" fill="none" stroke="#2b2b2b" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M194 208 C208 190 230 190 242 208" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M270 208 C282 190 304 190 318 208" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="220" cy="212" r="7.5" fill="#2b2b2b"/>',
      '<circle cx="292" cy="212" r="7.5" fill="#2b2b2b"/>',
    ],
    mouth: ['<circle cx="256" cy="268" r="11" fill="#2b2b2b"/>'],
  },
  angry: {
    key: 'angry',
    label: 'angry',
    description:
      'sharp brows angled down toward the nose, narrowed eyes, tight mouth corners down',
    eyes: [
      '<path d="M190 186 C206 196 224 204 240 210" fill="none" stroke="#2b2b2b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M322 186 C306 196 288 204 272 210" fill="none" stroke="#2b2b2b" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M198 212 C210 214 224 218 236 222" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M314 212 C302 214 288 218 276 222" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="220" cy="212" r="5.5" fill="#2b2b2b"/>',
      '<circle cx="292" cy="212" r="5.5" fill="#2b2b2b"/>',
    ],
    mouth: [
      '<path d="M218 282 C234 264 250 268 256 270 C262 268 278 264 294 282" fill="none" stroke="#2b2b2b" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
      '<path d="M240 284 L272 284" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
    ],
  },
};

export function recipeFor(expression: ExpressionKey): ExpressionRecipe {
  const recipe = RECIPES[expression];
  if (!recipe) throw new Error(`Unknown expression: ${String(expression)}`);
  return recipe;
}

/** Transform one recipe's eyes and mouth into the target face frame. */
export function expressionElements(
  expression: ExpressionKey,
  transform: Similarity = IDENTITY_TRANSFORM,
): { eyes: string[]; mouth: string[] } {
  const recipe = recipeFor(expression);
  return {
    eyes: recipe.eyes.map((element) => transformElement(element, transform)),
    mouth: recipe.mouth.map((element) => transformElement(element, transform)),
  };
}

const EXPRESSION_PATTERNS: ReadonlyArray<{ key: ExpressionKey; re: RegExp }> = [
  { key: 'smirk', re: /\bsmirk(?:ing|s|ed)?\b/i },
  { key: 'smirk', re: /비웃|스머크|썩소/ },
  { key: 'grumpy', re: /\bgrump(?:y|ily|iness)?\b/i },
  { key: 'grumpy', re: /심술|퉁퉁|불만/ },
  { key: 'happy', re: /\bhapp(?:y|ily|iness)\b/i },
  { key: 'happy', re: /행복|기쁘|기뻐|웃는|방긋/ },
  { key: 'surprised', re: /\bsurpris(?:e|ed|ing)\b/i },
  { key: 'surprised', re: /놀라|놀란|깜짝/ },
  { key: 'angry', re: /\bang(?:ry|rily|er)\b/i },
  { key: 'angry', re: /화난|화가|분노|짜증/ },
];

/**
 * Read the requested expression from the request text (English or Korean).
 * Returns null when the text names no expression.
 */
export function readExpression(text: string): ExpressionKey | null {
  let best: { key: ExpressionKey; index: number } | null = null;
  for (const pattern of EXPRESSION_PATTERNS) {
    const match = pattern.re.exec(text);
    if (!match) continue;
    if (!best || match.index < best.index) {
      best = { key: pattern.key, index: match.index };
    }
  }
  return best ? best.key : null;
}

/* ------------------------------------------------------------------ */
/* Face frame                                                          */
/* ------------------------------------------------------------------ */

const PINK_FILL = '#e58a8a';

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
  let match = re.exec(tag);
  while (match) {
    attrs[match[1]!.toLowerCase()] = match[2]!;
    match = re.exec(tag);
  }
  return attrs;
}

/** Centroid of every coordinate pair in a path (affine-equivariant). */
function pathCentroid(d: string): Point | null {
  const tokens = tokenizePath(d);
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let i = 0; i + 1 < tokens.length; i += 1) {
    const x = tokens[i];
    const y = tokens[i + 1];
    if (x?.kind === 'number' && y?.kind === 'number') {
      sumX += x.value;
      sumY += y.value;
      count += 1;
      i += 1;
    }
  }
  if (count === 0) return null;
  return { x: sumX / count, y: sumY / count };
}

function elementCentroid(tag: string): Point | null {
  const name = /^<([a-zA-Z]+)/.exec(tag)?.[1]?.toLowerCase();
  const attrs = parseAttributes(tag);
  if (name === 'path' && attrs.d) return pathCentroid(attrs.d);
  if (name === 'circle' || name === 'ellipse') {
    const cx = Number(attrs.cx ?? '0');
    const cy = Number(attrs.cy ?? '0');
    if (Number.isFinite(cx) && Number.isFinite(cy)) return { x: cx, y: cy };
  }
  if (name === 'polygon' && attrs.points) {
    const numbers = (attrs.points.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      sumX += numbers[i]!;
      sumY += numbers[i + 1]!;
      count += 1;
    }
    if (count > 0) return { x: sumX / count, y: sumY / count };
  }
  return null;
}

export type FaceFrame = {
  /** Canonical recipe frame -> this drawing's coordinates. */
  transform: Similarity;
  nose: Point;
  pupils: [Point, Point];
  /** Inner-content slice offsets for the eyes and mouth groups. */
  eyesInnerStart: number;
  eyesInnerEnd: number;
  mouthInnerStart: number;
  mouthInnerEnd: number;
};

function groupRange(
  svg: string,
  id: string,
): { innerStart: number; innerEnd: number; inner: string } | null {
  const re = new RegExp(
    `<g\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>([\\s\\S]*?)<\\/g>`,
    'i',
  );
  const match = re.exec(svg);
  if (!match) return null;
  const openTagLength = match[0].indexOf('>') + 1;
  const innerStart = match.index + openTagLength;
  const innerEnd = innerStart + match[1]!.length;
  return { innerStart, innerEnd, inner: match[1]! };
}

function faceTransform(pupils: [Point, Point], nose: Point): Similarity | null {
  const dx = pupils[1].x - pupils[0].x;
  const dy = pupils[1].y - pupils[0].y;
  const separation = Math.hypot(dx, dy);
  const canonicalSeparation = Math.hypot(
    CANONICAL_PUPILS[1].x - CANONICAL_PUPILS[0].x,
    CANONICAL_PUPILS[1].y - CANONICAL_PUPILS[0].y,
  );
  if (separation < 1e-6) return null;
  // Canonical pupil vector is horizontal: (canonicalSeparation, 0).
  const a = dx / canonicalSeparation;
  const b = dy / canonicalSeparation;
  return {
    a,
    b,
    tx: nose.x - (a * CANONICAL_NOSE.x - b * CANONICAL_NOSE.y),
    ty: nose.y - (b * CANONICAL_NOSE.x + a * CANONICAL_NOSE.y),
  };
}

/**
 * Find the face frame of a drawing from its eyes/mouth groups, two pupil
 * circles and the pink nose path. Returns null instead of guessing when any
 * of those is missing or ambiguous.
 */
export function findFace(svg: string): FaceFrame | null {
  const eyes = groupRange(svg, 'eyes');
  const mouth = groupRange(svg, 'mouth');
  if (!eyes || !mouth) return null;

  const circles = eyes.inner.match(/<circle\b[^>]*\/?>/gi) ?? [];
  if (circles.length !== 2) return null;
  const pupilPoints: Point[] = [];
  for (const circle of circles) {
    const attrs = parseAttributes(circle);
    const cx = Number(attrs.cx);
    const cy = Number(attrs.cy);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    pupilPoints.push({ x: cx, y: cy });
  }
  pupilPoints.sort((left, right) => left.x - right.x || left.y - right.y);
  const pupils: [Point, Point] = [pupilPoints[0]!, pupilPoints[1]!];
  const mid = {
    x: (pupils[0].x + pupils[1].x) / 2,
    y: (pupils[0].y + pupils[1].y) / 2,
  };

  const separation = Math.hypot(
    pupils[1].x - pupils[0].x,
    pupils[1].y - pupils[0].y,
  );
  const pinkElements =
    svg.match(/<(?:path|polygon|circle|ellipse)\b[^>]*\/?>/gi) ?? [];
  let nose: Point | null = null;
  let bestDistance = Infinity;
  for (const element of pinkElements) {
    const attrs = parseAttributes(element);
    if ((attrs.fill ?? '').toLowerCase() !== PINK_FILL) continue;
    const centroid = elementCentroid(element);
    if (!centroid) continue;
    const distance = Math.hypot(centroid.x - mid.x, centroid.y - mid.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      nose = centroid;
    }
  }
  // The nose sits between the eyes; pink ears far from the pupils mean the
  // face cannot be located safely, so give up instead of guessing.
  if (!nose || bestDistance > separation * 0.75) return null;

  const transform = faceTransform(pupils, nose);
  if (!transform) return null;

  return {
    transform,
    nose,
    pupils,
    eyesInnerStart: eyes.innerStart,
    eyesInnerEnd: eyes.innerEnd,
    mouthInnerStart: mouth.innerStart,
    mouthInnerEnd: mouth.innerEnd,
  };
}

/**
 * Apply an expression recipe to a drawing: replace ONLY the contents of
 * <g id="eyes"> and <g id="mouth">, placed on the drawing's own face. Returns
 * null when no face frame can be found. Applying the same or another
 * expression again never drifts.
 */
export function applyExpression(
  svg: string,
  expression: ExpressionKey,
): string | null {
  let current = svg;
  for (let pass = 0; pass < 4; pass += 1) {
    const face = findFace(current);
    if (!face) return pass === 0 ? null : current;
    const elements = expressionElements(expression, face.transform);
    const replacements = [
      {
        start: face.eyesInnerStart,
        end: face.eyesInnerEnd,
        text: `\n${elements.eyes.join('\n')}\n`,
      },
      {
        start: face.mouthInnerStart,
        end: face.mouthInnerEnd,
        text: `\n${elements.mouth.join('\n')}\n`,
      },
    ].sort((left, right) => right.start - left.start);
    let next = current;
    for (const replacement of replacements) {
      next =
        next.slice(0, replacement.start) +
        replacement.text +
        next.slice(replacement.end);
    }
    if (next === current) return current;
    current = next;
  }
  return current;
}

/* ------------------------------------------------------------------ */
/* Pose sketches                                                       */
/* ------------------------------------------------------------------ */

function groupLines(svg: string, id: string): string[] {
  const range = groupRange(svg, id);
  if (!range) throw new Error(`Missing group ${id} in hero SVG.`);
  return range.inner
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

const HERO_HEAD_ELEMENTS = groupLines(HERO_CAT_SVG, 'head');
const HERO_EYES_ELEMENTS = groupLines(HERO_CAT_SVG, 'eyes');

const HERO_PUPILS: [Point, Point] = (() => {
  const circles = HERO_EYES_ELEMENTS.filter((line) => line.startsWith('<circle'));
  const points = circles.map((line) => {
    const attrs = parseAttributes(line);
    return { x: Number(attrs.cx), y: Number(attrs.cy) };
  });
  points.sort((left, right) => left.x - right.x);
  return [points[0]!, points[1]!];
})();

const HERO_NOSE_FOUND: { point: Point; index: number } = (() => {
  // The nose is the pink element nearest the pupils (the ears are pink too).
  const mid = {
    x: (HERO_PUPILS[0].x + HERO_PUPILS[1].x) / 2,
    y: (HERO_PUPILS[0].y + HERO_PUPILS[1].y) / 2,
  };
  let best: { point: Point; distance: number; index: number } | null = null;
  for (let index = 0; index < HERO_HEAD_ELEMENTS.length; index += 1) {
    const line = HERO_HEAD_ELEMENTS[index]!;
    if (parseAttributes(line).fill?.toLowerCase() !== PINK_FILL) continue;
    const centroid = elementCentroid(line);
    if (!centroid) continue;
    const distance = Math.hypot(centroid.x - mid.x, centroid.y - mid.y);
    if (!best || distance < best.distance) best = { point: centroid, distance, index };
  }
  if (!best) throw new Error('Hero head has no nose.');
  return { point: best.point, index: best.index };
})();

const HERO_NOSE: Point = HERO_NOSE_FOUND.point;
const HERO_NOSE_INDEX: number = HERO_NOSE_FOUND.index;

const HERO_FACE: Similarity = (() => {
  const transform = faceTransform(HERO_PUPILS, HERO_NOSE);
  if (!transform) throw new Error('Hero face frame could not be built.');
  return transform;
})();

function poseHead(
  scale: number,
  degrees: number,
  dx: number,
  dy: number,
  pivot: Point = { x: 256, y: 220 },
): Similarity {
  return compose(
    translation(dx, dy),
    compose(rotation(degrees, pivot.x, pivot.y), scaling(scale, pivot.x, pivot.y)),
  );
}

/** Sketch path helper: stroked-and-filled path with round caps and joins. */
function sp(d: string, fill: string, width = 6): string {
  return `<path d="${d}" fill="${fill}" stroke="#2b2b2b" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Sketch line helper: unstroked-fill path. */
function sl(d: string, width = 5, stroke = '#2b2b2b'): string {
  return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** Sketch button helper. */
function sb(cx: number, cy: number, r = 7): string {
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#e0a92e" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
}

type PoseLayout = {
  readonly head: Similarity;
  readonly body: readonly string[];
  readonly limbs: readonly string[];
  /**
   * Extra similarity applied to the face (nose, eyes, mouth) inside the head
   * frame. A sideways shift turns the face toward the near side: the nose and
   * mouth move off the head's centerline with the eyes.
   */
  readonly faceOffset?: Similarity;
  /** Indices of hero head elements left out (e.g. the far ear when turned). */
  readonly headOmit?: readonly number[];
};

/** Hero head element indices (see HERO_CAT_SVG): 0 hood, 1/2 ears, 3/4 pink ear insides, 5 gray face, 6/7 hood rims, 8 forehead line, 9 nose. */

const YELLOW = '#f2c14e';
const GRAY = '#9aa0aa';
const PINK = '#e58a8a';
const RIM = '#e0a92e';

export const POSE_SKETCHES: Readonly<Record<string, PoseLayout>> = {
  'three-quarter': {
    // Turned to the left: the head is rotated and shifted left, the far
    // (right) ear and hood rim are hidden, and the face features (nose, eyes,
    // mouth) sit off-center toward the near side.
    head: poseHead(0.98, -14, -34, 0),
    faceOffset: translation(-20, 4),
    headOmit: [2, 4, 7],
    body: [
      sp(
        'M242 312 C198 312 170 346 168 392 C166 438 198 464 242 464 C286 464 318 438 316 392 C314 346 286 312 242 312 Z',
        YELLOW,
      ),
      sl('M220 318 C210 362 210 418 222 460', 6, RIM),
      sl('M250 330 C256 374 256 422 250 454', 5, RIM),
      sb(218, 356),
      sb(220, 398),
    ],
    limbs: [
      sp(
        'M204 448 C180 454 152 462 138 474 C130 484 142 494 158 490 C184 484 208 476 220 464 Z',
        GRAY,
      ),
      sp(
        'M252 450 C240 462 226 472 220 482 C216 492 230 496 242 490 C256 482 266 468 268 454 Z',
        GRAY,
      ),
      sp(
        'M310 408 C348 406 378 428 372 452 C368 466 352 460 352 448 Z',
        GRAY,
      ),
      sl('M176 372 C150 382 138 400 146 414', 5),
    ],
  },
  sitting: {
    // Seated: lowered hip, bent legs with feet splayed forward to either side,
    // a curled tail and a ground line under the body.
    head: poseHead(1, 0, 0, -18),
    body: [
      sp(
        'M256 306 C200 306 160 342 152 396 C146 444 170 478 256 480 C342 478 366 444 360 396 C352 342 312 306 256 306 Z',
        YELLOW,
      ),
      sl('M256 312 L256 474', 6, RIM),
      sl('M220 336 C212 382 212 436 222 472', 5, RIM),
      sl('M292 336 C300 382 300 436 290 472', 5, RIM),
      sb(256, 352),
      sb(256, 398),
    ],
    limbs: [
      sp(
        'M196 428 C168 438 138 448 120 464 C108 476 118 492 138 490 C166 488 196 474 214 452 Z',
        GRAY,
      ),
      sp(
        'M316 428 C344 438 374 448 392 464 C404 476 394 492 374 490 C346 488 316 474 298 452 Z',
        GRAY,
      ),
      sp(
        'M352 426 C386 430 402 452 392 470 C384 482 368 476 370 464 Z',
        GRAY,
      ),
      sl('M84 492 L428 492', 5),
      sl('M176 358 C154 368 148 388 160 400', 5),
      sl('M336 358 C358 368 364 388 352 400', 5),
    ],
  },
  walking: {
    // Mid-stride: the left leg reaches forward, the right leg pushes back, the
    // opposite (right) arm swings forward across the body, and motion marks
    // trail behind.
    head: poseHead(0.98, -6, -12, -10),
    body: [
      sp(
        'M250 302 C194 302 156 336 150 382 C144 428 180 456 236 458 C292 460 328 432 326 386 C324 342 300 302 250 302 Z',
        YELLOW,
      ),
      sl('M248 308 C240 352 244 414 256 454', 6, RIM),
      sl('M276 322 C282 366 282 416 276 450', 5, RIM),
      sb(248, 348),
      sb(250, 390),
    ],
    limbs: [
      sp(
        'M198 438 C168 442 136 450 108 458 C90 464 92 480 110 482 C138 484 174 474 206 462 Z',
        GRAY,
      ),
      sp(
        'M298 442 C322 448 346 460 358 474 C366 484 356 494 342 488 C322 480 302 468 284 456 Z',
        GRAY,
      ),
      sp(
        'M320 376 C292 384 256 396 226 412 C214 419 220 432 234 429 C264 421 304 406 330 392 Z',
        GRAY,
      ),
      sp(
        'M180 376 C166 382 156 392 154 404 C152 414 164 418 170 408 C176 398 184 390 194 386 Z',
        GRAY,
      ),
      sl('M338 322 L392 322', 4, RIM),
      sl('M348 352 L410 352', 4, RIM),
      sl('M336 418 L384 418', 4, RIM),
    ],
  },
  umbrella: {
    head: poseHead(0.9, 4, 4, 58),
    body: [
      sp(
        'M256 356 C206 356 174 384 172 420 C170 452 200 472 256 472 C312 472 342 452 340 420 C338 384 306 356 256 356 Z',
        YELLOW,
      ),
      sl('M256 362 L256 468', 6, RIM),
      sb(256, 392, 6),
      sb(256, 428, 6),
    ],
    limbs: [
      sp(
        'M244 116 C252 56 302 28 360 28 C414 28 462 58 474 116 C456 102 438 102 422 116 C404 100 380 100 362 116 C350 104 326 104 314 116 C296 100 272 100 252 116 Z',
        PINK,
      ),
      sl('M360 116 L360 300', 6),
      sl('M360 300 C360 318 344 322 336 310', 6),
      sp(
        'M304 386 C334 366 344 324 354 302 C358 292 368 292 368 304 C366 344 344 386 318 398 Z',
        GRAY,
      ),
      sp(
        'M220 462 C214 478 222 490 236 490 C250 490 254 476 250 460',
        GRAY,
      ),
      sp(
        'M292 462 C298 478 290 490 276 490 C262 490 258 476 262 460',
        GRAY,
      ),
      sp(
        'M336 426 C360 430 372 450 364 464 C358 474 344 470 344 460 Z',
        GRAY,
      ),
    ],
  },
  peeking: {
    head: poseHead(1.16, 3, 0, 8),
    body: [
      sp(
        'M256 342 C204 342 172 386 170 436 C168 470 196 488 256 488 C316 488 344 470 342 436 C340 386 308 342 256 342 Z',
        YELLOW,
      ),
      sl('M256 350 L256 484', 6, RIM),
      sb(256, 400),
      sb(256, 442),
    ],
    limbs: [
      sp(
        'M196 452 C176 456 166 472 174 484 C182 494 204 492 214 480 C220 470 214 454 196 452 Z',
        GRAY,
      ),
      sp(
        'M316 452 C336 456 346 472 338 484 C330 494 308 492 298 480 C292 470 298 454 316 452 Z',
        GRAY,
      ),
      sp(
        'M340 458 C364 462 378 478 370 490 C362 498 348 494 348 482 Z',
        GRAY,
      ),
    ],
  },
  leaning: {
    head: poseHead(0.97, 11, 26, -4),
    body: [
      sp(
        'M276 306 C224 306 190 338 186 382 C182 428 216 458 270 460 C328 462 362 434 360 388 C358 344 330 306 276 306 Z',
        YELLOW,
      ),
      sl('M276 312 C270 356 272 414 282 456', 6, RIM),
      sl('M304 328 C310 372 310 418 304 452', 5, RIM),
      sb(274, 352),
      sb(278, 396),
    ],
    limbs: [
      sp(
        'M226 448 C220 470 228 486 242 486 C256 486 260 470 256 452',
        GRAY,
      ),
      sp(
        'M310 450 C316 472 308 486 294 486 C280 486 276 470 282 454',
        GRAY,
      ),
      sp(
        'M344 350 C368 356 380 378 366 394 C356 404 342 396 344 384 Z',
        GRAY,
      ),
      sp(
        'M360 404 C392 410 408 434 398 452 C390 464 376 458 374 446 Z',
        GRAY,
      ),
    ],
  },
  'looking-up': {
    head: poseHead(0.96, -4, 0, -38),
    body: [
      sp(
        'M256 282 C204 282 170 322 168 372 C166 428 198 462 256 462 C314 462 346 428 344 372 C342 322 308 282 256 282 Z',
        YELLOW,
      ),
      sl('M256 290 L256 456', 6, RIM),
      sl('M222 316 C214 362 214 414 222 452', 5, RIM),
      sl('M290 316 C298 362 298 414 290 452', 5, RIM),
      sb(256, 336),
      sb(256, 382),
    ],
    limbs: [
      sp(
        'M198 446 C192 468 198 486 212 486 C226 486 230 470 228 452',
        GRAY,
      ),
      sp(
        'M314 446 C320 468 314 486 300 486 C286 486 282 470 284 452',
        GRAY,
      ),
      sp(
        'M344 392 C374 370 398 350 392 330 C388 316 372 320 370 336 Z',
        GRAY,
      ),
      sl('M170 356 C150 366 148 386 160 394', 5),
    ],
  },
  'hugging-knees': {
    head: poseHead(0.92, 5, -4, -14),
    body: [
      sp(
        'M256 296 C216 296 190 330 190 376 C190 424 216 454 256 454 C296 454 322 424 322 376 C322 330 296 296 256 296 Z',
        YELLOW,
      ),
      sl('M256 304 L256 448', 6, RIM),
      sb(256, 340, 6),
      sb(256, 382, 6),
    ],
    limbs: [
      sp(
        'M214 368 C190 372 178 396 182 420 C186 440 208 446 224 434 C238 424 238 398 228 378 Z',
        YELLOW,
      ),
      sp(
        'M298 368 C322 372 334 396 330 420 C326 440 304 446 288 434 C274 424 274 398 284 378 Z',
        YELLOW,
      ),
      sp(
        'M188 338 C168 352 164 384 182 400 C194 410 208 404 206 390 C204 376 196 364 200 344 Z',
        GRAY,
      ),
      sp(
        'M324 338 C344 352 348 384 330 400 C318 410 304 404 306 390 C308 376 316 364 312 344 Z',
        GRAY,
      ),
      sp(
        'M232 450 C226 468 234 484 248 484 C262 484 266 468 262 452',
        GRAY,
      ),
      sp(
        'M280 450 C286 468 278 484 264 484 C250 484 246 468 250 452',
        GRAY,
      ),
      sp(
        'M318 414 C348 420 360 446 346 464 C336 476 320 468 322 456 Z',
        GRAY,
      ),
    ],
  },
};

export const POSE_SKETCH_KEYS = Object.keys(POSE_SKETCHES);

function unit(random: () => number): number {
  const value = random();
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(Math.max(value, 0), 1);
}

/** Small per-draw jitter: ±2 px translation and ±0.6° rotation. */
export function jitterTransform(random: () => number = Math.random): Similarity {
  const dx = (unit(random) * 2 - 1) * 2;
  const dy = (unit(random) * 2 - 1) * 2;
  const degrees = (unit(random) * 2 - 1) * 0.6;
  return compose(translation(dx, dy), rotation(degrees, 256, 256));
}

/**
 * Build one per-pose sketch of the hero cat with the given expression. The
 * random source jitters the whole sketch per draw; pass a seeded source for
 * repeatable output (a constant 0.5 gives no jitter).
 */
export function buildPoseSketch(
  poseKey: string,
  expression: ExpressionKey = 'grumpy',
  random: () => number = Math.random,
): string {
  const layout = POSE_SKETCHES[poseKey];
  if (!layout) throw new Error(`Unknown pose: ${poseKey}`);
  const recipe = recipeFor(expression);

  const jitter = jitterTransform(random);
  const faceOffset = layout.faceOffset ?? IDENTITY_TRANSFORM;
  const headTransform = compose(jitter, layout.head);
  const faceTransform = compose(headTransform, compose(faceOffset, HERO_FACE));
  const omitted = new Set(layout.headOmit ?? []);

  const head = HERO_HEAD_ELEMENTS.flatMap((element, index) => {
    if (omitted.has(index)) return [];
    const transform =
      index === HERO_NOSE_INDEX ? compose(headTransform, faceOffset) : headTransform;
    return [transformElement(element, transform)];
  });
  const eyes = recipe.eyes.map((element) =>
    transformElement(element, faceTransform),
  );
  const mouth = recipe.mouth.map((element) =>
    transformElement(element, faceTransform),
  );
  const body = layout.body.map((element) => transformElement(element, jitter));
  const limbs = layout.limbs.map((element) => transformElement(element, jitter));

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
    '<g id="head">',
    ...head,
    '</g>',
    '<g id="body">',
    ...body,
    '</g>',
    '<g id="eyes">',
    ...eyes,
    '</g>',
    '<g id="mouth">',
    ...mouth,
    '</g>',
    '<g id="limbs">',
    ...limbs,
    '</g>',
    '</svg>',
  ].join('\n');
}
