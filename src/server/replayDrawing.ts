/**
 * Replay drawings shared by the draw function and the page.
 *
 * When no live edit can be made, an expression follow-up (Smirk, Grumpy) still
 * shows the caller's previous drawing with the requested stored recipe placed
 * on its face. A fresh request (or a follow-up whose face cannot be found)
 * falls back to the recorded hero example with no face.
 *
 * This module is bundled for the page as well as the function, so it stays
 * pure and browser-safe: no Node APIs and no regex lookbehind.
 */
import { HERO_CAT_SVG } from '../examples/hero-cat';
import { applyExpression, readExpression, type ExpressionKey } from './rig';

/** Response header naming the stored expression placed on a replay drawing. */
export const REPLAY_FACE_HEADER = 'x-doodle-replay-face';

export type ReplayDrawing = {
  svg: string;
  /** Stored expression placed on the caller's drawing, or null. */
  face: ExpressionKey | null;
};

/**
 * Choose the drawing to stream when no live edit can be made. Accepts the
 * request body as sent by the page (`input` and optional `previousSvg`), or
 * the same fields resolved on the server. A drawing serialized by the browser
 * is accepted as-is.
 */
export function buildReplayDrawing(body: unknown): ReplayDrawing {
  if (!body || typeof body !== 'object') {
    return { svg: HERO_CAT_SVG, face: null };
  }
  const record = body as Record<string, unknown>;
  const input = typeof record.input === 'string' ? record.input : '';
  const previousSvg =
    typeof record.previousSvg === 'string' ? record.previousSvg : null;
  if (!previousSvg) return { svg: HERO_CAT_SVG, face: null };

  const expression = readExpression(input);
  if (!expression) return { svg: HERO_CAT_SVG, face: null };

  const svg = applyExpression(previousSvg, expression);
  if (!svg) return { svg: HERO_CAT_SVG, face: null };
  return { svg, face: expression };
}
