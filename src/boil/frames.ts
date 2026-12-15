/**
 * Line-boil frame builder.
 *
 * Pure string functions (no DOM needed). Each of the 3 frames wraps the
 * already-sanitized character content in a group with an SVG
 * feTurbulence + feDisplacementMap filter. The turbulence seed differs per
 * frame so the outline jitters differently on every frame.
 *
 * The app adds these filters AFTER sanitizing the model output. The sanitizer
 * allowlist is not weakened: model-supplied <defs>/<filter> elements are still
 * stripped, and this builder defensively removes any it finds in its input.
 */

export const BOIL_FRAME_COUNT = 3;
export const BOIL_FPS = 8;
export const BOIL_TILE_SIZE = 512;

/** Default turbulence seeds: one per frame. */
export const BOIL_SEEDS: readonly [number, number, number] = [3, 11, 23];
export const BOIL_BASE_FREQUENCY = 0.028;
export const BOIL_NUM_OCTAVES = 2;
export const BOIL_SCALE = 6;

export type BoilOptions = {
  /** One turbulence seed per frame (3 values). */
  seeds?: readonly number[];
  /** feTurbulence baseFrequency (default 0.028). */
  baseFrequency?: number;
  /** feTurbulence numOctaves (default 2). */
  numOctaves?: number;
  /** feDisplacementMap scale in px (default 6). */
  scale?: number;
  /** Optional tiny per-frame group offsets in px, e.g. [[0,0],[1,0],[-1,0]]. */
  offsets?: ReadonlyArray<readonly [number, number]>;
  /** Prefix for filter ids so multiple sheets in one document stay unique. */
  idPrefix?: string;
  /** Frame width/height (default 512). */
  size?: number;
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Extract the inner markup of a root <svg> document, untouched. */
export function extractSvgInner(markup: string): string {
  if (!markup) return '';
  let content = markup.trim();

  const open = /<svg\b[^>]*>/i.exec(content);
  if (open && open.index >= 0) {
    content = content.slice(open.index + open[0].length);
    const closeIndex = content.toLowerCase().lastIndexOf('</svg>');
    if (closeIndex >= 0) content = content.slice(0, closeIndex);
  }

  return content.trim();
}

/**
 * Extract the character content for a boil frame and defensively drop any
 * <defs>/<filter> blocks so a model-supplied filter can never survive into a
 * boil frame even if the caller forgot to sanitize.
 */
export function extractCharacterContent(markup: string): string {
  let content = extractSvgInner(markup);

  // Remove defs/filter blocks (the sanitizer never emits these, so this is
  // belt-and-braces).
  content = content.replace(/<defs\b[^>]*>[\s\S]*?<\/defs\s*>/gi, '');
  content = content.replace(/<filter\b[^>]*>[\s\S]*?<\/filter\s*>/gi, '');
  // Self-closing or unclosed filter/defs start tags.
  content = content.replace(/<\/?(?:defs|filter|feTurbulence|feDisplacementMap)\b[^>]*>/gi, '');

  return content.trim();
}

function numberOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Build one boil frame SVG string for a given frame index. */
export function buildBoilFrame(
  svgMarkup: string,
  frameIndex: number,
  opts: BoilOptions = {},
): string {
  const seeds = opts.seeds && opts.seeds.length > 0 ? opts.seeds : BOIL_SEEDS;
  const seed = seeds[frameIndex % seeds.length] ?? BOIL_SEEDS[0];
  const size = numberOr(opts.size, BOIL_TILE_SIZE);
  const baseFrequency = numberOr(opts.baseFrequency, BOIL_BASE_FREQUENCY);
  const numOctaves = numberOr(opts.numOctaves, BOIL_NUM_OCTAVES);
  const scale = numberOr(opts.scale, BOIL_SCALE);
  const prefix = opts.idPrefix ?? 'boil';
  const filterId = `${prefix}-f${frameIndex}-s${seed}`;
  const offset = opts.offsets?.[frameIndex] ?? [0, 0];
  const [dx, dy] = offset;

  const content = extractCharacterContent(svgMarkup);

  const inner = `<g filter="url(#${filterId})"><g transform="translate(${dx} ${dy})">${content}</g></g>`;

  return (
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    `<defs><filter id="${filterId}" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${baseFrequency}" numOctaves="${numOctaves}" seed="${seed}" result="boilNoise"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="boilNoise" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/>` +
    `</filter></defs>` +
    `${inner}` +
    `</svg>`
  );
}

/** Build exactly 3 boil frame SVG strings (512x512 by default). */
export function buildBoilFrames(svgMarkup: string, opts: BoilOptions = {}): string[] {
  return [0, 1, 2].map((index) => buildBoilFrame(svgMarkup, index, opts));
}

export default buildBoilFrames;
