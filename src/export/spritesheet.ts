/**
 * 3-frame PNG sprite sheet export.
 *
 * composeSpriteSheetSvg() is a pure string builder; rasterizeSvgToPng() and
 * exportSpriteSheet() use the browser Image + canvas path.
 */
import { BOIL_FRAME_COUNT, BOIL_TILE_SIZE, buildBoilFrames, extractSvgInner } from '../boil/frames';

export type SpriteSheetBackground = 'transparent' | 'white';

export type SpriteSheetOptions = {
  /** Background of the sheet (default transparent). */
  background?: SpriteSheetBackground;
  /** Tile size in px (default 512). */
  tileSize?: number;
};

export type SpriteSheetExport = {
  blob: Blob;
  /** The 3 frame SVG strings that make up the sheet. */
  tiles: string[];
  /** The composed 1536x512 SVG document. */
  sheetSvg: string;
  width: number;
  height: number;
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Compose frames side by side into one SVG. With the default 3 frames of
 * 512px this is a 1536x512 document with tiles at x = 0, 512, 1024.
 */
export function composeSpriteSheetSvg(
  frames: readonly string[],
  opts: SpriteSheetOptions = {},
): string {
  const tileSize = opts.tileSize ?? BOIL_TILE_SIZE;
  const width = tileSize * frames.length;
  const height = tileSize;

  const background =
    opts.background === 'white'
      ? `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
      : '';

  const tiles = frames
    .map((frame, index) => {
      const x = index * tileSize;
      // Keep each frame's <defs>/filter intact: the app added those after
      // sanitizing the model output.
      const content = extractSvgInner(frame);
      return `<svg x="${x}" y="0" width="${tileSize}" height="${tileSize}" viewBox="0 0 ${tileSize} ${tileSize}">${content}</svg>`;
    })
    .join('');

  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${background}${tiles}</svg>`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode the SVG image.'));
    image.src = src;
  });
}

/** Rasterize an SVG string to a PNG Blob in the browser (Image + canvas). */
export async function rasterizeSvgToPng(
  svg: string,
  width: number,
  height: number,
): Promise<Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Rasterization needs a browser environment.');
  }

  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const image = await loadImage(url);
    // Make sure the decoded pixels are ready before drawing (Safari/Firefox
    // and Chrome all settle here; decode() is a no-op if already decoded).
    try {
      await image.decode?.();
    } catch {
      // onload already fired; continue with drawImage.
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D is not available.');

    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
    if (!pngBlob) throw new Error('PNG encoding failed.');
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Build the boil frames for `svg`, compose the 1536x512 sprite sheet SVG and
 * rasterize it to a PNG Blob. Exposed as a unit-testable entry point.
 */
export async function exportSpriteSheet(
  svg: string,
  opts: SpriteSheetOptions = {},
): Promise<SpriteSheetExport> {
  const frames = buildBoilFrames(svg);
  if (frames.length !== BOIL_FRAME_COUNT) {
    throw new Error('Expected 3 boil frames.');
  }
  const tileSize = opts.tileSize ?? BOIL_TILE_SIZE;
  const sheetSvg = composeSpriteSheetSvg(frames, opts);
  const width = tileSize * frames.length;
  const height = tileSize;
  const blob = await rasterizeSvgToPng(sheetSvg, width, height);
  return { blob, tiles: frames, sheetSvg, width, height };
}

export default exportSpriteSheet;
