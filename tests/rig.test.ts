// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_NOSE,
  CANONICAL_PUPILS,
  EXPRESSIONS,
  POSE_SKETCHES,
  applyExpression,
  buildPoseSketch,
  compose,
  expressionElements,
  findFace,
  identityTransform,
  jitterTransform,
  readExpression,
  recipeFor,
  rotation,
  scaling,
  similarityFromPoints,
  transformElement,
  transformPath,
  translation,
  type ExpressionKey,
  type Similarity,
} from '../src/server/rig';
import { POSES } from '../src/server/draw';
import { SYSTEM_PROMPT } from '../src/prompt';
import { HERO_CAT_SVG } from '../src/examples/hero-cat';
import { sanitizeSvg } from '../src/svg/sanitize';

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NO_JITTER = () => 0.5;

function groupInner(svg: string, id: string): string {
  const match = new RegExp(
    `<g\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/g>`,
  ).exec(svg);
  if (!match) throw new Error(`missing group ${id}`);
  return match[1]!.trim();
}

function shapeLines(svg: string): string[] {
  return svg
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^<(path|circle|ellipse|rect|polygon|polyline|line)\b/.test(line));
}

function numbersIn(text: string): number[] {
  return (text.match(/-?\d*\.?\d+/g) ?? []).map(Number);
}

function pathNumbers(line: string): number[] {
  const d = /\bd="([^"]*)"/.exec(line)?.[1] ?? '';
  return numbersIn(d);
}

function coordsOfShape(line: string): number[] {
  if (line.startsWith('<circle')) {
    const cx = Number(/\bcx="([^"]*)"/.exec(line)?.[1]);
    const cy = Number(/\bcy="([^"]*)"/.exec(line)?.[1]);
    const r = Number(/\br="([^"]*)"/.exec(line)?.[1]);
    return [cx - r, cx + r, cy - r, cy + r];
  }
  return pathNumbers(line);
}

function expectClose(actual: number, expected: number, tolerance = 0.35): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

const GRAY_FILL = '#9aa0aa';
const PINK_FILL = '#e58a8a';

type ShapeInfo = {
  line: string;
  fill: string;
  stroke: string;
  bbox: { minX: number; maxX: number; minY: number; maxY: number };
};

function shapeInfo(svg: string, id: string): ShapeInfo[] {
  const lines = groupInner(svg, id)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^<(path|circle|ellipse|rect|polygon|polyline|line)\b/.test(line));
  return lines.map((line) => {
    const fill = /\bfill="([^"]*)"/.exec(line)?.[1] ?? '';
    const stroke = /\bstroke="([^"]*)"/.exec(line)?.[1] ?? '';
    let xs: number[];
    let ys: number[];
    if (line.startsWith('<circle')) {
      const cx = Number(/\bcx="([^"]*)"/.exec(line)?.[1]);
      const cy = Number(/\bcy="([^"]*)"/.exec(line)?.[1]);
      const r = Number(/\br="([^"]*)"/.exec(line)?.[1]);
      xs = [cx - r, cx + r];
      ys = [cy - r, cy + r];
    } else {
      const numbers = pathNumbers(line);
      xs = numbers.filter((_value, index) => index % 2 === 0);
      ys = numbers.filter((_value, index) => index % 2 === 1);
    }
    return {
      line,
      fill,
      stroke,
      bbox: {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      },
    };
  });
}

function bboxOf(shapes: ShapeInfo[]): ShapeInfo['bbox'] {
  return {
    minX: Math.min(...shapes.map((shape) => shape.bbox.minX)),
    maxX: Math.max(...shapes.map((shape) => shape.bbox.maxX)),
    minY: Math.min(...shapes.map((shape) => shape.bbox.minY)),
    maxY: Math.max(...shapes.map((shape) => shape.bbox.maxY)),
  };
}

describe('transforms', () => {
  it('builds a similarity that moves one point onto another', () => {
    const move = similarityFromPoints(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 5 },
      { x: 5, y: 15 },
    );
    expect(move).not.toBeNull();
    const map = (p: { x: number; y: number }) => ({
      x: move!.a * p.x - move!.b * p.y + move!.tx,
      y: move!.b * p.x + move!.a * p.y + move!.ty,
    });
    expect(map({ x: 0, y: 0 }).x).toBeCloseTo(5);
    expect(map({ x: 0, y: 0 }).y).toBeCloseTo(5);
    expect(map({ x: 10, y: 0 }).x).toBeCloseTo(5);
    expect(map({ x: 10, y: 0 }).y).toBeCloseTo(15);

    const shift = translation(-3, 4);
    const moved = similarityFromPoints(
      { x: 1, y: 2 },
      { x: 4, y: 2 },
      { x: -2, y: 6 },
      { x: 1, y: 6 },
    );
    expect(moved).toEqual(shift);

    expect(similarityFromPoints({ x: 2, y: 2 }, { x: 2, y: 2 }, { x: 0, y: 0 }, { x: 1, y: 1 })).toBeNull();
  });

  it('composes inner first, then outer', () => {
    const inner = translation(10, 0);
    const outer = rotation(90);
    const combined = compose(outer, inner);
    const point = { x: 0, y: 0 };
    // Inner moves to (10, 0); outer rotates 90° to (0, 10).
    const x = combined.a * point.x - combined.b * point.y + combined.tx;
    const y = combined.b * point.x + combined.a * point.y + combined.ty;
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(10);

    // The reverse order rotates first (still at origin), then translates.
    const reversed = compose(inner, outer);
    const rx = reversed.a * point.x - reversed.b * point.y + reversed.tx;
    const ry = reversed.b * point.x + reversed.a * point.y + reversed.ty;
    expect(rx).toBeCloseTo(10);
    expect(ry).toBeCloseTo(0);
  });

  it('bakes a transform into path and circle coordinates', () => {
    const t = compose(translation(100, 50), scaling(2));
    const path = transformElement(
      '<path d="M10 20 L30 40 C50 60 70 80 90 100 Z" fill="none" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
      t,
    );
    expect(path).toContain('d="M 120 90 L 160 130 C 200 170 240 210 280 250 Z"');
    expect(path).toContain('stroke-width="4"');

    const circle = transformElement(
      '<circle cx="10" cy="20" r="5" fill="#2b2b2b"/>',
      t,
    );
    expect(circle).toContain('cx="120"');
    expect(circle).toContain('cy="90"');
    expect(circle).toContain('r="10"');

    expect(transformPath('M1 1 L2 2 Z', identityTransform())).toBe('M 1 1 L 2 2 Z');
  });

  it('refuses shapes it cannot transform exactly', () => {
    const t = translation(1, 1);
    expect(() =>
      transformElement('<rect x="1" y="2" width="3" height="4"/>', t),
    ).toThrow();
    expect(() =>
      transformElement('<ellipse cx="1" cy="2" rx="3" ry="4"/>', t),
    ).toThrow();
    expect(() =>
      transformElement('<path d="M0 0 Q10 10 20 0 Z"/>', t),
    ).toThrow();
    expect(() =>
      transformElement('<path d="M0 0 A10 10 0 0 1 20 0 Z"/>', t),
    ).toThrow();
    expect(() =>
      transformElement('<path d="m0 0 l10 10 z"/>', t),
    ).toThrow();
    expect(() => transformPath('M0 0 H10 Z', t)).toThrow();
    expect(() => transformElement('<path fill="none"/>', t)).toThrow();
  });
});

describe('expression recipes', () => {
  it.each(EXPRESSIONS)('%s has brows, lids and two level pupils 72 px apart', (key) => {
    const recipe = recipeFor(key);
    const circles = recipe.eyes.filter((line) => line.startsWith('<circle'));
    const paths = recipe.eyes.filter((line) => line.startsWith('<path'));
    expect(circles.length).toBe(2);
    expect(paths.length).toBeGreaterThanOrEqual(4);
    const pupils = circles.map((line) => ({
      cx: Number(/\bcx="([^"]*)"/.exec(line)?.[1]),
      cy: Number(/\bcy="([^"]*)"/.exec(line)?.[1]),
    }));
    expect(pupils[0]!.cy).toBe(pupils[1]!.cy);
    expect(Math.abs(pupils[1]!.cx - pupils[0]!.cx)).toBe(72);
  });

  it('draws grumpy with the mouth corners down and smirk with one corner up', () => {
    const grumpyMouth = recipeFor('grumpy').mouth[0]!;
    const grumpyNumbers = pathNumbers(grumpyMouth);
    // Start corner, two control points, end corner (y grows downward).
    const leftCornerY = grumpyNumbers[1]!;
    const controlY = grumpyNumbers[3]!;
    const rightCornerY = grumpyNumbers[7]!;
    expect(leftCornerY).toBeGreaterThan(controlY);
    expect(rightCornerY).toBeGreaterThan(controlY);

    const smirkMouth = recipeFor('smirk').mouth[0]!;
    const smirkNumbers = pathNumbers(smirkMouth);
    const smirkLeftY = smirkNumbers[1]!;
    const smirkRightY = smirkNumbers[7]!;
    // Right corner pulled up (smaller y) relative to the left corner.
    expect(smirkRightY).toBeLessThan(smirkLeftY);
  });

  it('shares no element between any two expressions', () => {
    const elements = new Map<ExpressionKey, Set<string>>();
    for (const key of EXPRESSIONS) {
      const recipe = recipeFor(key);
      elements.set(key, new Set([...recipe.eyes, ...recipe.mouth]));
    }
    for (let i = 0; i < EXPRESSIONS.length; i += 1) {
      for (let j = i + 1; j < EXPRESSIONS.length; j += 1) {
        const left = elements.get(EXPRESSIONS[i]!)!;
        const right = elements.get(EXPRESSIONS[j]!)!;
        for (const element of left) {
          expect(right.has(element)).toBe(false);
        }
      }
    }
  });

  it('matches the example paths in the system prompt', () => {
    const smirk = recipeFor('smirk');
    const promptLines = SYSTEM_PROMPT.split('\n').map((line) => line.trim());
    for (const element of smirk.mouth) {
      expect(promptLines).toContain(element);
    }
  });

  it.each([
    ['a grumpy cat in a raincoat', 'grumpy'],
    ['우비 입은 심술쟁이 고양이', 'grumpy'],
    ['same cat, now smirking', 'smirk'],
    ['give it a smirk', 'smirk'],
    [' 웃는 고양이', 'happy'],
    ['a happy frog', 'happy'],
    ['a surprised owl', 'surprised'],
    ['놀란 고양이', 'surprised'],
    ['an angry penguin', 'angry'],
    ['화난 고양이', 'angry'],
  ] as const)('reads the expression in %s', (text, expected) => {
    expect(readExpression(text)).toBe(expected);
  });

  it('returns null when the text names no expression', () => {
    expect(readExpression('a sleepy fox wearing a scarf')).toBeNull();
    expect(readExpression('우비 입은 고양이')).toBeNull();
    expect(readExpression('')).toBeNull();
  });
});

describe('pose sketches', () => {
  it('covers exactly the poses the handler can pick', () => {
    expect(Object.keys(POSE_SKETCHES).sort()).toEqual(
      POSES.map((pose) => pose.key).sort(),
    );
    expect(POSES.length).toBe(8);
  });

  it.each(POSES.map((pose) => pose.key))(
    '%s follows the drawing grammar for every expression',
    (poseKey) => {
      for (const expression of EXPRESSIONS) {
        const sketch = buildPoseSketch(poseKey, expression, NO_JITTER);
        const lines = sketch.split('\n');
        expect(lines[0]).toBe(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
        );
        expect(lines[lines.length - 1]).toBe('</svg>');
        // Five groups in order.
        const positions = ['head', 'body', 'eyes', 'mouth', 'limbs'].map((id) =>
          sketch.indexOf(`<g id="${id}">`),
        );
        for (const position of positions) expect(position).toBeGreaterThan(-1);
        expect([...positions].sort((a, b) => a - b)).toEqual(positions);

        // One complete element per line, allowed tags and attributes only.
        const allowedTags = new Set([
          'svg',
          'g',
          'path',
          'circle',
          'ellipse',
          'rect',
          'polygon',
          'polyline',
          'line',
        ]);
        const allowedAttrs = new Set([
          'xmlns',
          'viewbox',
          'width',
          'height',
          'id',
          'fill',
          'stroke',
          'stroke-width',
          'stroke-linecap',
          'stroke-linejoin',
          'opacity',
          'd',
          'cx',
          'cy',
          'r',
          'rx',
          'ry',
          'x',
          'y',
          'x1',
          'y1',
          'x2',
          'y2',
          'points',
          'transform',
        ]);
        for (const line of lines) {
          if (!line.startsWith('<')) continue;
          if (line.startsWith('</')) continue;
          const tags = line.match(/<[a-zA-Z]+/g) ?? [];
          expect(tags.length).toBe(1);
          const tag = tags[0]!.slice(1).toLowerCase();
          expect(allowedTags.has(tag)).toBe(true);
          expect(line.endsWith('/>') || line.endsWith('>')).toBe(true);
          for (const attr of line.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)=/g)) {
            expect(allowedAttrs.has(attr[1]!.toLowerCase())).toBe(true);
          }
          if (/\bstroke="(?!none)/.test(line)) {
            expect(line).toContain('stroke-linecap="round"');
            expect(line).toContain('stroke-linejoin="round"');
          }
        }
        const shapes = shapeLines(sketch);
        expect(shapes.length).toBeLessThanOrEqual(40);
        expect(shapes.length).toBeGreaterThan(15);

        // Coordinates fit inside the canvas.
        for (const line of shapes) {
          for (const value of coordsOfShape(line)) {
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThanOrEqual(512);
          }
        }
      }
    },
  );

  it.each(POSES.map((pose) => pose.key))(
    '%s stays inside the canvas under any jitter',
    (poseKey) => {
      const extremes = () => 0;
      const high = () => 1;
      const mixed = () => 0.999999;
      for (const random of [extremes, high, mixed, seeded(7), seeded(99)]) {
        for (const expression of EXPRESSIONS) {
          const sketch = buildPoseSketch(poseKey, expression, random);
          for (const line of shapeLines(sketch)) {
            for (const value of coordsOfShape(line)) {
              expect(value).toBeGreaterThanOrEqual(0);
              expect(value).toBeLessThanOrEqual(512);
            }
          }
        }
      }
    },
  );

  it.each(POSES.map((pose) => pose.key))(
    '%s survives the page sanitizer with every element',
    (poseKey) => {
      const sketch = buildPoseSketch(poseKey, 'grumpy', seeded(5));
      const clean = sanitizeSvg(sketch);
      expect(clean).not.toBe('');
      const originalShapes = shapeLines(sketch).length;
      const cleanShapes = shapeLines(clean).length;
      expect(cleanShapes).toBe(originalShapes);
      for (const id of ['head', 'body', 'eyes', 'mouth', 'limbs']) {
        expect(clean).toContain(`id="${id}"`);
      }
      // The face is still findable after sanitizing.
      expect(findFace(clean)).not.toBeNull();
    },
  );

  it('lays every pose out differently from the front-facing hero and from each other', () => {
    const heroFace = findFace(HERO_CAT_SVG)!;
    expect(heroFace).not.toBeNull();
    const signatures = new Set<string>();
    const noses: string[] = [];
    const bodies: string[] = [];
    for (const pose of POSES) {
      const sketch = buildPoseSketch(pose.key, 'grumpy', NO_JITTER);
      const face = findFace(sketch)!;
      expect(face).not.toBeNull();
      const noseKey = `${Math.round(face.nose.x)}:${Math.round(face.nose.y)}`;
      // Head position differs from the hero and from every other pose.
      expect(Math.hypot(face.nose.x - heroFace.nose.x, face.nose.y - heroFace.nose.y)).toBeGreaterThan(6);
      expect(noses).not.toContain(noseKey);
      noses.push(noseKey);
      const body = groupInner(sketch, 'body');
      const limbs = groupInner(sketch, 'limbs');
      const signature = `${body}\n${limbs}`;
      expect(signatures.has(signature)).toBe(false);
      signatures.add(signature);
      bodies.push(body + limbs);
      expect(body).not.toBe(groupInner(HERO_CAT_SVG, 'body'));
    }
    // No pose copies the hero's body and limbs.
    const heroSignature = `${groupInner(HERO_CAT_SVG, 'body')}\n${groupInner(HERO_CAT_SVG, 'limbs')}`;
    expect(signatures.has(heroSignature)).toBe(false);
  });

  it('draws sitting as a lowered, seated body on a ground line with splayed feet', () => {
    const sketch = buildPoseSketch('sitting', 'grumpy', NO_JITTER);
    const hero = shapeInfo(HERO_CAT_SVG, 'body');
    const body = shapeInfo(sketch, 'body');
    const limbs = shapeInfo(sketch, 'limbs');
    const bodyBox = bboxOf(body);
    const heroBox = bboxOf(hero);

    // Lowered hip: the body sits lower than the standing hero's.
    expect(bodyBox.maxY).toBeGreaterThan(heroBox.maxY + 10);

    // A wide, flat ground line sits under the body.
    const groundLines = limbs.filter(
      (shape) =>
        shape.fill === 'none' &&
        shape.bbox.maxX - shape.bbox.minX > 250 &&
        shape.bbox.maxY - shape.bbox.minY < 4 &&
        shape.bbox.minY > bodyBox.maxY,
    );
    expect(groundLines.length).toBeGreaterThanOrEqual(1);

    // Two gray legs bend out from the lower body and splay past its sides.
    const legs = limbs.filter(
      (shape) => shape.fill === GRAY_FILL && shape.bbox.minY > 420,
    );
    expect(legs.length).toBeGreaterThanOrEqual(2);
    const leftLeg = legs.find((shape) => shape.bbox.minX < bodyBox.minX - 20);
    const rightLeg = legs.find((shape) => shape.bbox.maxX > bodyBox.maxX + 20);
    expect(leftLeg).toBeDefined();
    expect(rightLeg).toBeDefined();
    // Feet point forward/outward on opposite sides, not tucked under the body.
    expect(leftLeg!.bbox.maxX).toBeLessThan(rightLeg!.bbox.minX);
  });

  it('draws walking as a real stride with opposite arm swing and motion marks', () => {
    const sketch = buildPoseSketch('walking', 'grumpy', NO_JITTER);
    const bodyBox = bboxOf(shapeInfo(sketch, 'body'));
    const limbs = shapeInfo(sketch, 'limbs');
    const bodyCenterX = (bodyBox.minX + bodyBox.maxX) / 2;

    // Stride: one gray leg reaches forward-left and the other pushes back-right,
    // both past the body sides and apart from each other.
    const legs = limbs.filter(
      (shape) => shape.fill === GRAY_FILL && shape.bbox.maxY > 460,
    );
    const forwardLeg = legs.find((shape) => shape.bbox.minX < bodyBox.minX - 30);
    const backLeg = legs.find((shape) => shape.bbox.maxX > bodyBox.maxX + 30);
    expect(forwardLeg).toBeDefined();
    expect(backLeg).toBeDefined();
    expect(forwardLeg!.bbox.maxX).toBeLessThan(backLeg!.bbox.minX);

    // Arms swing opposite to the legs: a gray arm crosses the front of the
    // body toward the forward (left) side while the other trails on the left.
    const arms = limbs.filter(
      (shape) => shape.fill === GRAY_FILL && shape.bbox.maxY < 440,
    );
    const swingingArm = arms.find(
      (shape) =>
        shape.bbox.minX < bodyCenterX - 20 && shape.bbox.maxX > bodyCenterX + 40,
    );
    const trailingArm = arms.find((shape) => shape.bbox.maxX < bodyCenterX);
    expect(swingingArm).toBeDefined();
    expect(trailingArm).toBeDefined();
    expect(swingingArm).not.toBe(trailingArm);

    // Motion marks: at least three short flat strokes trailing behind the body.
    const motionMarks = limbs.filter(
      (shape) =>
        shape.fill === 'none' &&
        shape.bbox.maxY - shape.bbox.minY < 4 &&
        shape.bbox.maxX - shape.bbox.minX >= 30 &&
        shape.bbox.maxX - shape.bbox.minX <= 90 &&
        shape.bbox.minX > bodyBox.maxX,
    );
    expect(motionMarks.length).toBeGreaterThanOrEqual(3);
  });

  it('draws three-quarter turned to one side with the far ear hidden and an offset face', () => {
    const sketch = buildPoseSketch('three-quarter', 'grumpy', NO_JITTER);
    const heroHead = shapeInfo(HERO_CAT_SVG, 'head');
    const head = shapeInfo(sketch, 'head');
    const face = findFace(sketch)!;

    // Far ear hidden: the head drops the far ear outline and its pink inside
    // (plus the far hood rim), leaving only one pink ear inside.
    expect(head.length).toBe(heroHead.length - 3);
    const pink = (shapes: typeof head) =>
      shapes.filter((shape) => shape.fill === PINK_FILL);
    const faceShape = head.find((shape) => shape.fill === GRAY_FILL)!;
    const faceBox = faceShape.bbox;
    const faceCenterY = (faceBox.minY + faceBox.maxY) / 2;
    const earInsets = pink(head).filter(
      (shape) => (shape.bbox.minY + shape.bbox.maxY) / 2 < faceCenterY - 30,
    );
    const heroEarInsets = pink(heroHead).filter(
      (shape) =>
        (shape.bbox.minY + shape.bbox.maxY) / 2 <
        (heroHead.find((item) => item.fill === GRAY_FILL)!.bbox.minY +
          heroHead.find((item) => item.fill === GRAY_FILL)!.bbox.maxY) /
          2 -
          30,
    );
    expect(heroEarInsets.length).toBe(2);
    expect(earInsets.length).toBe(1);

    // Offset face centerline: the nose sits off the gray face's center toward
    // the near side, not centered as on the front-facing hero.
    const faceCenterX = (faceBox.minX + faceBox.maxX) / 2;
    expect(face.nose.x).toBeLessThan(faceCenterX - 10);

    // Head turned: the pupil line is tilted well off horizontal.
    const angle =
      (Math.atan2(
        face.pupils[1].y - face.pupils[0].y,
        face.pupils[1].x - face.pupils[0].x,
      ) *
        180) /
      Math.PI;
    expect(Math.abs(angle)).toBeGreaterThan(8);

    // Body turned: the body sits offset from the head instead of stacked under it.
    const bodyBox = bboxOf(shapeInfo(sketch, 'body'));
    const bodyCenterX = (bodyBox.minX + bodyBox.maxX) / 2;
    const hood = head[0]!;
    const hoodCenterX = (hood.bbox.minX + hood.bbox.maxX) / 2;
    expect(Math.abs(bodyCenterX - hoodCenterX)).toBeGreaterThan(10);
  });

  it('keeps the jitter small', () => {
    const pose = POSES[1]!.key;
    const base = findFace(buildPoseSketch(pose, 'grumpy', NO_JITTER))!;
    for (const seed of [1, 2, 3, 4, 5]) {
      const face = findFace(buildPoseSketch(pose, 'grumpy', seeded(seed)))!;
      const shift = Math.hypot(face.nose.x - base.nose.x, face.nose.y - base.nose.y);
      expect(shift).toBeLessThanOrEqual(8);
    }
    const jitter = jitterTransform(() => 0);
    expect(Math.hypot(jitter.a - 1, jitter.b)).toBeLessThan(0.02);
    const jitterMax = jitterTransform(() => 1);
    expect(Math.hypot(jitterMax.a - 1, jitterMax.b)).toBeLessThan(0.02);
  });
});

describe('face frame', () => {
  it('finds the face of the recorded hero', () => {
    const face = findFace(HERO_CAT_SVG);
    expect(face).not.toBeNull();
    expect(face!.nose.x).toBeCloseTo(256);
    expect(face!.nose.y).toBeCloseTo(236);
    expect(face!.pupils[0]!.x).toBeCloseTo(222);
    expect(face!.pupils[0]!.y).toBeCloseTo(212);
    expect(face!.pupils[1]!.x).toBeCloseTo(302);
    expect(face!.pupils[1]!.y).toBeCloseTo(212);
    // The transform maps the canonical nose onto the hero's nose.
    const mapped = {
      x: face!.transform.a * CANONICAL_NOSE.x - face!.transform.b * CANONICAL_NOSE.y + face!.transform.tx,
      y: face!.transform.b * CANONICAL_NOSE.x + face!.transform.a * CANONICAL_NOSE.y + face!.transform.ty,
    };
    expect(mapped.x).toBeCloseTo(256);
    expect(mapped.y).toBeCloseTo(236);
    expect(face!.transform.a).toBeCloseTo(80 / 72);
  });

  it.each(POSES.map((pose) => pose.key))(
    'recovers the face of the %s sketch',
    (poseKey) => {
      const sketch = buildPoseSketch(poseKey, 'grumpy', seeded(11));
      const face = findFace(sketch);
      expect(face).not.toBeNull();
      const map = (p: { x: number; y: number }, t: Similarity) => ({
        x: t.a * p.x - t.b * p.y + t.tx,
        y: t.b * p.x + t.a * p.y + t.ty,
      });
      const expectedNose = map(CANONICAL_NOSE, face!.transform);
      expectClose(face!.nose.x, expectedNose.x);
      expectClose(face!.nose.y, expectedNose.y);
      const eyes = groupInner(sketch, 'eyes');
      const circles = eyes
        .split('\n')
        .filter((line) => line.startsWith('<circle'))
        .map((line) => ({
          x: Number(/\bcx="([^"]*)"/.exec(line)?.[1]),
          y: Number(/\bcy="([^"]*)"/.exec(line)?.[1]),
        }))
        .sort((a, b) => a.x - b.x);
      const expectedPupils = CANONICAL_PUPILS.map((p) => map(p, face!.transform));
      expectClose(circles[0]!.x, expectedPupils[0]!.x, 0.6);
      expectClose(circles[1]!.x, expectedPupils[1]!.x, 0.6);
      expectClose(circles[0]!.y, expectedPupils[0]!.y, 0.6);
      expectClose(circles[1]!.y, expectedPupils[1]!.y, 0.6);
    },
  );

  it.each(POSES.map((pose) => pose.key))(
    'places a new expression where the %s sketch would draw it',
    (poseKey) => {
      const base = buildPoseSketch(poseKey, 'grumpy', seeded(21));
      const applied = applyExpression(base, 'smirk');
      expect(applied).not.toBeNull();
      const built = buildPoseSketch(poseKey, 'smirk', seeded(21));
      const appliedEyes = groupInner(applied!, 'eyes');
      const appliedMouth = groupInner(applied!, 'mouth');
      const builtEyes = groupInner(built, 'eyes');
      const builtMouth = groupInner(built, 'mouth');
      expect(appliedEyes.split('\n').length).toBe(builtEyes.split('\n').length);
      expect(appliedMouth.split('\n').length).toBe(builtMouth.split('\n').length);
      const appliedNumbers = numbersIn(appliedEyes + appliedMouth);
      const builtNumbers = numbersIn(builtEyes + builtMouth);
      expect(appliedNumbers.length).toBe(builtNumbers.length);
      for (let i = 0; i < appliedNumbers.length; i += 1) {
        expectClose(appliedNumbers[i]!, builtNumbers[i]!, 0.6);
      }
    },
  );

  it('does not drift when Smirk and Grumpy are pressed again and again', () => {
    const direct = applyExpression(HERO_CAT_SVG, 'grumpy')!;
    let current = HERO_CAT_SVG;
    for (let round = 0; round < 6; round += 1) {
      current = applyExpression(current, 'smirk')!;
      current = applyExpression(current, 'grumpy')!;
    }
    expect(current).toBe(direct);
    // Same expression twice is a fixed point too.
    const once = applyExpression(HERO_CAT_SVG, 'smirk')!;
    expect(applyExpression(once, 'smirk')).toBe(once);
  });

  it.each(POSES.map((pose) => pose.key))(
    'applies a stored expression to the %s sketch and nothing else',
    (poseKey) => {
      const base = buildPoseSketch(poseKey, 'grumpy', seeded(31));
      const applied = applyExpression(base, 'surprised');
      expect(applied).not.toBeNull();
      for (const id of ['head', 'body', 'limbs']) {
        expect(groupInner(applied!, id)).toBe(groupInner(base, id));
      }
      expect(groupInner(applied!, 'eyes')).not.toBe(groupInner(base, 'eyes'));
      expect(groupInner(applied!, 'mouth')).not.toBe(groupInner(base, 'mouth'));
      // Applying the stored expression a second time changes nothing.
      expect(applyExpression(applied!, 'surprised')).toBe(applied);
    },
  );

  it('does not apply an expression without a face or without both groups', () => {
    expect(applyExpression('<svg viewBox="0 0 512 512"></svg>', 'smirk')).toBeNull();
    const noEyes = HERO_CAT_SVG.replace(/<g id="eyes">[\s\S]*?<\/g>/, '');
    expect(applyExpression(noEyes, 'smirk')).toBeNull();
    const noMouth = HERO_CAT_SVG.replace(/<g id="mouth">[\s\S]*?<\/g>/, '');
    expect(applyExpression(noMouth, 'smirk')).toBeNull();
    const noPupils = HERO_CAT_SVG.replace(
      /<g id="eyes">[\s\S]*?<\/g>/,
      '<g id="eyes"><path d="M0 0 L1 1"/></g>',
    );
    expect(applyExpression(noPupils, 'smirk')).toBeNull();
    // Identity transform still renders a recipe cleanly.
    const elements = expressionElements('happy', identityTransform());
    expect(elements.eyes.length).toBeGreaterThan(0);
  });

  it('gives up instead of guessing', () => {
    const onePupil = HERO_CAT_SVG.replace(
      /<circle cx="302" cy="212" r="6" fill="#2b2b2b"\/>/,
      '',
    );
    expect(findFace(onePupil)).toBeNull();

    const threePupils = HERO_CAT_SVG.replace(
      '</g>\n<g id="mouth">',
      '<circle cx="256" cy="212" r="3" fill="#2b2b2b"/>\n</g>\n<g id="mouth">',
    );
    expect(findFace(threePupils)).toBeNull();

    // The nose line is the last pink element in the head group.
    const withoutNose = HERO_CAT_SVG.replace(
      '<path d="M248 232 L264 232 L256 244 Z" fill="#e58a8a" stroke="#2b2b2b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
      '',
    );
    expect(withoutNose).not.toBe(HERO_CAT_SVG);
    expect(findFace(withoutNose)).toBeNull();

    const collapsedPupils = HERO_CAT_SVG.replace(
      /<g id="eyes">[\s\S]*?<\/g>/,
      '<g id="eyes"><circle cx="256" cy="212" r="5" fill="#2b2b2b"/><circle cx="256" cy="212" r="5" fill="#2b2b2b"/></g>',
    );
    expect(findFace(collapsedPupils)).toBeNull();

    expect(findFace('not an svg')).toBeNull();
    expect(applyExpression(HERO_CAT_SVG, 'grumpy')).not.toBeNull();
    expect(transformPath('M0 0 L10 0 Z', scaling(2))).toBe('M 0 0 L 20 0 Z');
  });
});
