/**
 * SVG sanitizer: DOMPurify with the SVG profile, followed by a strict
 * allowlist pass that also removes script/foreignObject/image/use, every
 * href/xlink:href, `on*` handlers and any `style` containing `url()`.
 */
import DOMPurify from 'dompurify';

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
  // Note: `filter` is intentionally NOT allowed here. The boil filters are
  // added by src/boil/frames.ts AFTER sanitizing, so a model-supplied
  // filter="url(#...)" attribute is stripped along with any <defs>/<filter>.
  'vector-effect',
  'paint-order',
]);

const FORBIDDEN_TAGS = new Set([
  'script',
  'foreignobject',
  'image',
  'use',
  'style',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'a',
]);

const HREF_RE = /(^|:)href$/i;
const JAVASCRIPT_RE = /javascript\s*:/i;
const STYLE_URL_RE = /url\s*\(/i;

function purify(markup: string): string {
  return DOMPurify.sanitize(markup, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: [...FORBIDDEN_TAGS],
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'style'],
    KEEP_CONTENT: false,
    // The grammar requires id="head" and id="body"; DOMPurify's DOM-clobbering
    // guard would drop them because they collide with document.head/body. The
    // allowlist pass below only permits shape/group tags and safe attributes,
    // so disabling this guard does not open a script or URL path.
    SANITIZE_DOM: false,
  }) as unknown as string;
}

/** Remove every attribute that is not on the allowlist or is dangerous. */
function cleanAttributes(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase();
    const value = attribute.value;

    const isHref = HREF_RE.test(name);
    const isEvent = name.startsWith('on');
    const isStyle = name === 'style';
    const hasJavaScript = JAVASCRIPT_RE.test(value);
    const styleHasUrl = isStyle && STYLE_URL_RE.test(value);
    const notAllowed = !ALLOWED_ATTRS.has(name);

    if (isHref || isEvent || isStyle || hasJavaScript || styleHasUrl || notAllowed) {
      element.removeAttribute(attribute.name);
    }
  }
}

function walk(element: Element): void {
  cleanAttributes(element);

  for (const child of Array.from(element.children)) {
    const tag = child.localName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag) || FORBIDDEN_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    walk(child);
  }
}

function parseXml(markup: string): Document | null {
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
  if (document.querySelector('parsererror')) return null;
  return document;
}

/**
 * Sanitize a full SVG document. Returns an empty string if the markup cannot
 * be parsed as SVG.
 */
export function sanitizeSvg(markup: string): string {
  if (!markup || !markup.trim()) return '';

  const purified = purify(markup);
  if (!purified) return '';

  const document = parseXml(purified);
  if (!document) return '';

  const root = document.documentElement;
  if (!root || root.localName.toLowerCase() !== 'svg') return '';

  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', SVG_NS);

  walk(root);
  return new XMLSerializer().serializeToString(root);
}

/**
 * Sanitize a single element fragment (for example one complete `<path .../>`).
 * An opening `<g ...>` token is closed before parsing so it can be sanitized
 * on its own.
 */
export function sanitizeElement(markup: string): string {
  if (!markup || !markup.trim()) return '';

  let fragment = markup.trim();
  if (/^<g\b/i.test(fragment) && !/\/>\s*$/.test(fragment)) {
    fragment += '</g>';
  }

  const safe = sanitizeSvg(`<svg xmlns="${SVG_NS}">${fragment}</svg>`);
  if (!safe) return '';

  const document = parseXml(safe);
  if (!document) return '';

  return Array.from(document.documentElement.children)
    .map((child) => new XMLSerializer().serializeToString(child))
    .join('');
}

export default sanitizeSvg;
