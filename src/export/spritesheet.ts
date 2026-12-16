/**
 * 3-frame PNG sprite sheet export.
 *
 * composeSpriteSheetSvg() / composePlainSpriteSheetSvg() are pure string
 * builders. exportSpriteSheet() rasterizes in the browser, checks the PNG
 * pixels, and falls back to baking the line boil in JavaScript on canvas when
 * SVG filters are ignored, the filtered image cannot be decoded, or the
 * canvas is unreadable.
 */
import {
  BOIL_BASE_FREQUENCY,
  BOIL_FRAME_COUNT,
  BOIL_NUM_OCTAVES,
  BOIL_SCALE,
  BOIL_SEEDS,
  BOIL_TILE_SIZE,
  buildBoilFrames,
  extractCharacterContent,
  extractSvgInner,
} from '../boil/frames';
import { displaceImage } from './displace';
import { verifySpriteSheetPixels, type SpriteSheetVerification } from './verify';

export type SpriteSheetBackground = 'transparent' | 'white';

/** Which raster path produced the exported PNG. */
export type ExportPath = 'svg' | 'canvas';

/**
 * `auto` (default) tries the SVG filter path, verifies the pixels and bakes
 * the boil on canvas if needed. `svg` / `canvas` force one path and never
 * fall back.
 */
export type ExportMode = 'auto' | 'svg' | 'canvas';

export type SpriteSheetOptions = {
  /** Background of the sheet (default transparent). */
  background?: SpriteSheetBackground;
  /** Tile size in px (default 512). */
  tileSize?: number;
  /** Raster path selection (default auto). */
  mode?: ExportMode;
};

export type SpriteSheetExport = {
  blob: Blob;
  /** The 3 frame SVG strings that make up the sheet. */
  tiles: string[];
  /** The composed SVG document (with SVG filters; with background if asked). */
  sheetSvg: string;
  width: number;
  height: number;
  /** Which path produced the PNG: SVG filters or the JS canvas bake. */
  path: ExportPath;
  /** Result of the sprite sheet pixel check on the exported pixels. */
  verification: SpriteSheetVerification;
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

/**
 * Build one plain tile: the sanitized character content with no <defs>,
 * filter or boil wrapper. Used as the source for the JavaScript canvas bake.
 */
export function buildPlainTile(svgMarkup: string, size: number = BOIL_TILE_SIZE): string {
  const content = extractCharacterContent(svgMarkup);
  return (
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">` +
    `${content}</svg>`
  );
}

/**
 * Compose the plain character (no filters) into one transparent sheet of
 * tiles, ready to be rasterized and displaced on canvas.
 */
export function composePlainSpriteSheetSvg(
  svgMarkup: string,
  opts: Pick<SpriteSheetOptions, 'tileSize'> = {},
): string {
  const tileSize = opts.tileSize ?? BOIL_TILE_SIZE;
  const count = BOIL_FRAME_COUNT;
  const width = tileSize * count;
  const height = tileSize;
  const content = extractCharacterContent(svgMarkup);
  const tiles = Array.from({ length: count }, (_, index) => {
    const x = index * tileSize;
    return `<svg x="${x}" y="0" width="${tileSize}" height="${tileSize}" viewBox="0 0 ${tileSize} ${tileSize}">${content}</svg>`;
  }).join('');
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${tiles}</svg>`;
}

/** Encode an SVG string as a base64 data: URL that decodes back to the same text. */
export function svgToDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode the SVG image.'));
    image.src = src;
  });
}

/**
 * Load an SVG string as an Image. Tries a blob: URL first and falls back to a
 * data: URL for browsers that refuse blob: images.
 */
async function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    return await loadImage(url);
  } catch {
    // Fall through to the data: URL below.
  } finally {
    URL.revokeObjectURL(url);
  }
  return loadImage(svgToDataUrl(svg));
}

async function decodeImage(image: HTMLImageElement): Promise<void> {
  try {
    await image.decode?.();
  } catch {
    // onload already fired; continue with drawImage.
  }
}

async function drawSvgToCanvas(
  svg: string,
  width: number,
  height: number,
): Promise<{ canvas: HTMLCanvasElement; context: CanvasRenderingContext2D }> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Rasterization needs a browser environment.');
  }
  const image = await loadSvgImage(svg);
  await decodeImage(image);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available.');
  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return { canvas, context };
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  }).then((blob) => {
    if (!blob) throw new Error('PNG encoding failed.');
    return blob;
  });
}

/** Rasterize an SVG string to a PNG Blob in the browser (Image + canvas). */
export async function rasterizeSvgToPng(
  svg: string,
  width: number,
  height: number,
): Promise<Blob> {
  const { canvas } = await drawSvgToCanvas(svg, width, height);
  return canvasToPngBlob(canvas);
}

async function compositeBackground(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  background: SpriteSheetBackground | undefined,
): Promise<HTMLCanvasElement> {
  if (background !== 'white') return canvas;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const context = out.getContext('2d');
  if (!context) throw new Error('Canvas 2D is not available.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(canvas, 0, 0, width, height);
  return out;
}

type FilteredResult = {
  blob: Blob;
  verification: SpriteSheetVerification;
};

/** SVG feTurbulence/feDisplacementMap path: rasterize, then verify pixels. */
async function renderFiltered(
  frames: readonly string[],
  opts: SpriteSheetOptions,
  tileSize: number,
  width: number,
  height: number,
): Promise<FilteredResult> {
  // Rasterize the transparent sheet so the pixel check looks at the tiles
  // themselves; a white background is composited afterwards on canvas.
  const rasterSvg = composeSpriteSheetSvg(frames, { tileSize });
  const { canvas, context } = await drawSvgToCanvas(rasterSvg, width, height);
  // Throws SecurityError on a tainted canvas; the caller falls back to canvas.
  const pixels = context.getImageData(0, 0, width, height);
  const verification = verifySpriteSheetPixels(pixels.data, width, tileSize, frames.length);
  const finalCanvas = await compositeBackground(canvas, width, height, opts.background);
  const blob = await canvasToPngBlob(finalCanvas);
  return { blob, verification };
}

/** Canvas fallback: draw the plain character, then displace pixels per tile. */
async function renderCanvasBake(
  svg: string,
  frames: readonly string[],
  opts: SpriteSheetOptions,
  tileSize: number,
  width: number,
  height: number,
): Promise<SpriteSheetExport> {
  const plainSheetSvg = composePlainSpriteSheetSvg(svg, { tileSize });
  const { context } = await drawSvgToCanvas(plainSheetSvg, width, height);

  let source: ImageData;
  try {
    source = context.getImageData(0, 0, width, height);
  } catch {
    throw new Error('Could not read the sprite sheet pixels from the canvas.');
  }

  const baked = new Uint8ClampedArray(source.data.length);
  const rowBytes = tileSize * 4;
  const tileBytes = tileSize * rowBytes;

  for (let tile = 0; tile < frames.length; tile += 1) {
    const tilePixels = new Uint8ClampedArray(tileBytes);
    for (let y = 0; y < tileSize; y += 1) {
      const srcStart = (y * width + tile * tileSize) * 4;
      tilePixels.set(source.data.subarray(srcStart, srcStart + rowBytes), y * rowBytes);
    }
    const displaced = displaceImage(tilePixels, tileSize, tileSize, {
      seed: BOIL_SEEDS[tile % BOIL_SEEDS.length] ?? tile + 1,
      scale: BOIL_SCALE,
      baseFrequency: BOIL_BASE_FREQUENCY,
      octaves: BOIL_NUM_OCTAVES,
    });
    for (let y = 0; y < tileSize; y += 1) {
      const dstStart = (y * width + tile * tileSize) * 4;
      baked.set(displaced.subarray(y * rowBytes, (y + 1) * rowBytes), dstStart);
    }
  }

  const verification = verifySpriteSheetPixels(baked, width, tileSize, frames.length);
  if (!verification.ok) {
    throw new Error(`Canvas boil failed the pixel check: ${verification.failures.join('; ')}`);
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = width;
  outCanvas.height = height;
  const outContext = outCanvas.getContext('2d');
  if (!outContext) throw new Error('Canvas 2D is not available.');
  if (opts.background === 'white') {
    outContext.fillStyle = '#ffffff';
    outContext.fillRect(0, 0, width, height);
  }

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = width;
  tempCanvas.height = height;
  const tempContext = tempCanvas.getContext('2d');
  if (!tempContext) throw new Error('Canvas 2D is not available.');
  let tempImage: ImageData;
  if (typeof tempContext.createImageData === 'function') {
    tempImage = tempContext.createImageData(width, height);
    tempImage.data.set(baked);
  } else if (typeof ImageData === 'function') {
    tempImage = new ImageData(baked, width, height);
  } else {
    tempImage = { data: baked, width, height } as ImageData;
  }
  tempContext.putImageData(tempImage, 0, 0);
  outContext.drawImage(tempCanvas, 0, 0, width, height);

  const blob = await canvasToPngBlob(outCanvas);
  const sheetSvg = composeSpriteSheetSvg(frames, opts);
  return {
    blob,
    tiles: [...frames],
    sheetSvg,
    width,
    height,
    path: 'canvas',
    verification,
  };
}

/**
 * Build the boil frames for `svg`, compose the sprite sheet SVG and rasterize
 * it to a PNG Blob.
 *
 * In `auto` mode the SVG filter path is tried first; its pixels are checked
 * (tiles non-empty and different from each other). If the filters were
 * ignored, the image cannot be decoded, or the canvas is unreadable, the boil
 * is baked in JavaScript on canvas instead. `mode: 'svg'` / `'canvas'` forces
 * one path and never falls back.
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
  const width = tileSize * frames.length;
  const height = tileSize;
  const mode = opts.mode ?? 'auto';

  if (mode === 'svg') {
    const { blob, verification } = await renderFiltered(frames, opts, tileSize, width, height);
    if (!verification.ok) {
      throw new Error(
        `SVG filter sprite sheet failed the pixel check: ${verification.failures.join('; ')}`,
      );
    }
    return {
      blob,
      tiles: frames,
      sheetSvg: composeSpriteSheetSvg(frames, opts),
      width,
      height,
      path: 'svg',
      verification,
    };
  }

  if (mode === 'canvas') {
    return renderCanvasBake(svg, frames, opts, tileSize, width, height);
  }

  try {
    const { blob, verification } = await renderFiltered(frames, opts, tileSize, width, height);
    if (verification.ok) {
      return {
        blob,
        tiles: frames,
        sheetSvg: composeSpriteSheetSvg(frames, opts),
        width,
        height,
        path: 'svg',
        verification,
      };
    }
  } catch {
    // Filtered image or canvas unreadable; bake on canvas below.
  }

  return renderCanvasBake(svg, frames, opts, tileSize, width, height);
}

export default exportSpriteSheet;
