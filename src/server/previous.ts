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

const SVG_NS = 'http://www.w3.org/2000/svg';

const ALLOWED_TAGS = new Set([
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

const ALLOWED_ATTRS = new Set([
  'xmlns',
  'viewbox',
  'width',
  'height',
  'id',
  'class',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-miterlimit',
  'opacity',
  'transform',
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
  'clip-path',
  'clip-rule',
  'mask',
  'vector-effect',
  'paint-order',
]);

/** Attribute names longer than this are dropped without being looked up. */
const MAX_ATTR_NAME_CHARS = 32;
const MAX_VALUE_CHARS = 4000;
const MAX_SHORT_VALUE_CHARS = 240;
const MAX_ELEMENTS = 4000;

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const NUMBER_LIST_RE =
  /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:[\s,]+[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)*$/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const CLASS_RE = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const COLOR_RE =
  /^(?:none|currentcolor|transparent|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|[A-Za-z]{1,20}|rgba?\([0-9.,%\s]{1,60}\)|hsla?\([0-9.,%\sdeg]{1,60}\))$/;
const PATH_DATA_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]+$/;
const URL_REF_RE = /^url\(#[A-Za-z_][A-Za-z0-9_-]{0,39}\)$/;
const TRANSFORM_RE =
  /^(?:(?:translate|scale|rotate|skewX|skewY|matrix)\(\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[\s,]+[+-]?(?:\d+(?:\.\d+)?|\.\d+))*\s*\)\s*)+$/;
const PAINT_ORDER_RE = /^(?:normal|fill|stroke|markers)(?:\s+(?:normal|fill|stroke|markers))*$/;
const BAD_VALUE_CHARS_RE = /[<>"&\u0000-\u001f\u007f]/;

function isNumber(value: string): boolean {
  return NUMBER_RE.test(value);
}

function isLength(value: string): boolean {
  const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(?:px|%)?$/.exec(value);
  return match !== null && Number(match[1]) >= 0;
}

function isNonNegativeNumber(value: string): boolean {
  return isNumber(value) && Number(value) >= 0;
}

function isUnitInterval(value: string): boolean {
  if (!isNumber(value)) return false;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1;
}

function isViewBox(value: string): boolean {
  const parts = value.trim().split(/[\s,]+/);
  if (parts.length !== 4) return false;
  if (!parts.every((part) => isNumber(part))) return false;
  const width = Number(parts[2]);
  const height = Number(parts[3]);
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

function isColor(value: string): boolean {
  return COLOR_RE.test(value) || URL_REF_RE.test(value);
}

function isKeyword(value: string, keywords: readonly string[]): boolean {
  return keywords.includes(value);
}

function isValidAttributeValue(name: string, value: string): boolean {
  if (value.length === 0) return false;
  if (value.length > MAX_VALUE_CHARS) return false;
  if (BAD_VALUE_CHARS_RE.test(value)) return false;

  const short = value.length <= MAX_SHORT_VALUE_CHARS;
  switch (name) {
    case 'xmlns':
      return value === SVG_NS;
    case 'viewbox':
      return short && isViewBox(value);
    case 'width':
    case 'height':
      return short && isLength(value);
    case 'id':
      return IDENT_RE.test(value);
    case 'class':
      return short && CLASS_RE.test(value);
    case 'fill':
    case 'stroke':
      return short && isColor(value);
    case 'fill-opacity':
    case 'stroke-opacity':
    case 'opacity':
      return short && isUnitInterval(value);
    case 'fill-rule':
    case 'clip-rule':
      return isKeyword(value, ['nonzero', 'evenodd']);
    case 'stroke-width':
    case 'stroke-miterlimit':
    case 'r':
    case 'rx':
    case 'ry':
      return short && isNonNegativeNumber(value);
    case 'stroke-dashoffset':
    case 'cx':
    case 'cy':
    case 'x':
    case 'y':
    case 'x1':
    case 'y1':
    case 'x2':
    case 'y2':
      return short && isNumber(value);
    case 'stroke-linecap':
      return isKeyword(value, ['butt', 'round', 'square']);
    case 'stroke-linejoin':
      return isKeyword(value, ['miter', 'round', 'bevel']);
    case 'stroke-dasharray':
      return short && (value === 'none' || NUMBER_LIST_RE.test(value));
    case 'transform':
      return short && TRANSFORM_RE.test(value);
    case 'd':
      return (
        value.trim().length > 0 &&
        /^[MmLlHhVvCcSsQqTtAaZz]/.test(value.trim()) &&
        PATH_DATA_RE.test(value)
      );
    case 'points':
      return NUMBER_LIST_RE.test(value);
    case 'clip-path':
    case 'mask':
      return value === 'none' || URL_REF_RE.test(value);
    case 'vector-effect':
      return isKeyword(value, ['none', 'non-scaling-stroke']);
    case 'paint-order':
      return short && PAINT_ORDER_RE.test(value);
    default:
      return false;
  }
}

type Attr = { name: string; value: string };
type ElementNode = { tag: string; attrs: Attr[]; children: ElementNode[] };

function isWhitespace(char: string | undefined): boolean {
  return (
    char === ' ' ||
    char === '\n' ||
    char === '\t' ||
    char === '\r' ||
    char === '\f'
  );
}

function isTagNameChar(char: string | undefined): boolean {
  if (char === undefined) return false;
  const code = char.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    (code >= 48 && code <= 57) || // 0-9
    char === '-' ||
    char === '_'
  );
}

/**
 * Parse the attributes of one open tag starting right after the tag name.
 * Reads left to right; stops at `>` or `/>`. Attributes need not be separated
 * by whitespace after a closing quote. A name is the whole token up to `=`,
 * whitespace, `/` or `>`, so `data-d` never yields `d`.
 */
function parseAttributes(
  source: string,
  start: number,
): { attrs: Attr[]; end: number; selfClosing: boolean } | null {
  const length = source.length;
  let index = start;
  const attrs: Attr[] = [];
  const seen = new Set<string>();

  while (index < length) {
    while (index < length && isWhitespace(source[index])) index += 1;
    if (index >= length) return null;

    const char = source[index];
    if (char === '>') return { attrs, end: index + 1, selfClosing: false };
    if (char === '/') {
      if (source[index + 1] === '>') {
        return { attrs, end: index + 2, selfClosing: true };
      }
      index += 1;
      continue;
    }

    const nameStart = index;
    while (index < length) {
      const current = source[index];
      if (
        isWhitespace(current) ||
        current === '=' ||
        current === '>' ||
        current === '/'
      ) {
        break;
      }
      index += 1;
    }
    const rawName = source.slice(nameStart, index);
    if (rawName.length === 0) {
      index += 1;
      continue;
    }

    while (index < length && isWhitespace(source[index])) index += 1;
    if (source[index] !== '=') {
      // Boolean attribute with no value: drop it and continue.
      continue;
    }
    index += 1;
    while (index < length && isWhitespace(source[index])) index += 1;
    if (index >= length) return null;

    let value = '';
    const quote = source[index];
    if (quote === '"' || quote === "'") {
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
        if (isWhitespace(current) || current === '>') break;
        if (current === '/' && source[index + 1] === '>') break;
        index += 1;
      }
      value = source.slice(valueStart, index);
    }

    const name = rawName.toLowerCase();
    if (
      name.length > MAX_ATTR_NAME_CHARS ||
      !ALLOWED_ATTRS.has(name) ||
      seen.has(name)
    ) {
      continue;
    }
    if (isValidAttributeValue(name, value)) {
      seen.add(name);
      attrs.push({ name, value });
    }
  }
  return null;
}

function parseMarkup(markup: string): ElementNode | null {
  const length = markup.length;
  let index = 0;
  let root: ElementNode | null = null;
  let closedRoot = false;
  let nodeCount = 0;
  const stack: ElementNode[] = [];

  const append = (node: ElementNode): boolean => {
    if (closedRoot) return false;
    nodeCount += 1;
    if (nodeCount > MAX_ELEMENTS) return false;
    if (stack.length === 0) {
      if (root !== null) return false;
      root = node;
    } else {
      stack[stack.length - 1]!.children.push(node);
    }
    return true;
  };

  while (index < length) {
    const next = markup.indexOf('<', index);
    if (next < 0) break;
    index = next;

    if (markup.startsWith('<!--', index)) {
      const end = markup.indexOf('-->', index + 4);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (markup.startsWith('<![CDATA[', index)) {
      const end = markup.indexOf(']]>', index + 9);
      if (end < 0) return null;
      index = end + 3;
      continue;
    }
    if (markup.startsWith('<!', index) || markup.startsWith('<?', index)) {
      const end = markup.indexOf('>', index + 2);
      if (end < 0) return null;
      index = end + 1;
      continue;
    }

    if (markup[index + 1] === '/') {
      let cursor = index + 2;
      while (cursor < length && isWhitespace(markup[cursor])) cursor += 1;
      const nameStart = cursor;
      while (cursor < length && isTagNameChar(markup[cursor])) cursor += 1;
      const rawName = markup.slice(nameStart, cursor).toLowerCase();
      while (cursor < length && isWhitespace(markup[cursor])) cursor += 1;
      if (markup[cursor] !== '>') return null;
      index = cursor + 1;

      if (!ALLOWED_TAGS.has(rawName)) continue;
      const top = stack[stack.length - 1];
      if (!top || top.tag !== rawName) return null;
      stack.pop();
      if (stack.length === 0) {
        if (rawName !== 'svg') return null;
        closedRoot = true;
      }
      continue;
    }

    let cursor = index + 1;
    const nameStart = cursor;
    while (cursor < length && isTagNameChar(markup[cursor])) cursor += 1;
    const rawName = markup.slice(nameStart, cursor).toLowerCase();
    if (rawName.length === 0) return null;

    const parsed = parseAttributes(markup, cursor);
    if (!parsed) return null;
    index = parsed.end;

    if (!ALLOWED_TAGS.has(rawName)) continue;

    if (closedRoot) return null;
    if (rawName === 'svg' && stack.length > 0) return null;
    if (stack.length === 0 && rawName !== 'svg') return null;

    const node: ElementNode = {
      tag: rawName,
      attrs: parsed.attrs,
      children: [],
    };
    if (!append(node)) return null;
    if (!parsed.selfClosing) {
      // Track every open allowed tag (including a shape written as
      // <path ...></path>) so its closing tag balances. Content inside a
      // shape is dropped when the shape is serialized.
      stack.push(node);
    }
  }

  if (stack.length !== 0) return null;
  if (!root || !closedRoot) return null;
  if ((root as ElementNode).tag !== 'svg') return null;
  return root;
}

/** Canonical output spelling; SVG attribute names are case-sensitive. */
function outputAttrName(name: string): string {
  return name === 'viewbox' ? 'viewBox' : name;
}

function serializeAttrs(attrs: Attr[]): string {
  let out = '';
  for (const attr of attrs) {
    out += ` ${outputAttrName(attr.name)}="${attr.value}"`;
  }
  return out;
}

function serializeNode(node: ElementNode, lines: string[]): void {
  if (node.tag === 'svg' || node.tag === 'g') {
    lines.push(`<${node.tag}${serializeAttrs(node.attrs)}>`);
    for (const child of node.children) serializeNode(child, lines);
    lines.push(`</${node.tag}>`);
  } else {
    // Shapes are always written self-closing; anything nested inside a shape
    // was dropped during parsing.
    lines.push(`<${node.tag}${serializeAttrs(node.attrs)}/>`);
  }
}

/**
 * Rebuild `markup` from allowed SVG tags and typed attribute values, one
 * element per line. Returns null when it is not one complete drawing.
 */
export function canonicalizeDrawing(markup: string): string | null {
  if (typeof markup !== 'string' || markup.trim().length === 0) return null;
  const root = parseMarkup(markup);
  if (!root) return null;
  if (!root.attrs.some((attr) => attr.name === 'xmlns')) {
    root.attrs.unshift({ name: 'xmlns', value: SVG_NS });
  }
  const lines: string[] = [];
  serializeNode(root, lines);
  return lines.join('\n');
}
