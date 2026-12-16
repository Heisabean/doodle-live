/**
 * Pure progress/status helpers for the page (kept DOM-free so they are easy to
 * test). Used by App.tsx for the slow-route progress UX.
 */

export type DrawPhase = 'waiting' | 'drawing' | 'finishing';

import { REPLAY_FACE_HEADER } from './server/replayDrawing';

export type DrawMeta = {
  model: string | null;
  attempts: number | null;
  pose: string | null;
  replay: boolean;
  replayReason: string | null;
  /** Stored expression placed on the caller's drawing for a replay follow-up. */
  replayFace: string | null;
};

export const MODEL_HEADER = 'x-doodle-model';
export const ATTEMPTS_HEADER = 'x-doodle-attempts';
export const POSE_HEADER = 'x-doodle-pose';
export const REPLAY_HEADER = 'x-doodle-replay';
export const REPLAY_REASON_HEADER = 'x-doodle-replay-reason';

export const STOPPED_EARLY_KEPT = 'Stopped early - kept the last good drawing.';
export const STOPPED_EARLY_EMPTY = 'Stopped early - no drawing received.';
export const RETRY_NOTE = 'first route was slow - retried';

/** Phase from the number of complete shapes seen and whether `</svg>` arrived. */
export function drawPhase(shapeCount: number, finished: boolean): DrawPhase {
  if (finished) return 'finishing';
  return shapeCount > 0 ? 'drawing' : 'waiting';
}

export function phaseLabel(phase: DrawPhase): string {
  if (phase === 'waiting') return 'waiting for first shape';
  if (phase === 'finishing') return 'finishing';
  return 'drawing';
}

/** Elapsed seconds with one decimal, e.g. "3.4 s". */
export function formatElapsed(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  return `${(safe / 1000).toFixed(1)} s`;
}

/** Count completed shapes (group open/close tokens are not shapes). */
export function countShapes(elements: ReadonlyArray<{ tag: string }>): number {
  let count = 0;
  for (const element of elements) {
    if (element.tag !== 'g') count += 1;
  }
  return count;
}

type HeaderReader = { get(name: string): string | null };

/** Read the x-doodle-* response headers safely. */
export function readDrawMeta(headers: HeaderReader): DrawMeta {
  const rawAttempts = headers.get(ATTEMPTS_HEADER);
  const parsedAttempts = rawAttempts === null ? NaN : Number(rawAttempts);
  const attempts = Number.isFinite(parsedAttempts) && parsedAttempts > 0 ? Math.floor(parsedAttempts) : null;

  const model = headers.get(MODEL_HEADER)?.trim() || null;
  const pose = headers.get(POSE_HEADER)?.trim() || null;

  const replay = headers.get(REPLAY_HEADER) === '1';
  const replayReason = replay
    ? headers.get(REPLAY_REASON_HEADER)?.trim() || null
    : null;
  const replayFace = replay
    ? headers.get(REPLAY_FACE_HEADER)?.trim() || null
    : null;

  return {
    model,
    attempts,
    pose,
    replay,
    replayReason,
    replayFace,
  };
}

/** Note shown when the server retried a slow route. */
export function retryNote(attempts: number | null): string | null {
  return attempts === 2 ? RETRY_NOTE : null;
}

/** Final status line once the stream ended. */
export function completionStatus(options: {
  finished: boolean;
  renderedAnything: boolean;
}): string {
  if (!options.finished) {
    return options.renderedAnything ? STOPPED_EARLY_KEPT : STOPPED_EARLY_EMPTY;
  }
  return options.renderedAnything ? 'Complete.' : 'The model returned no shapes.';
}

/** True when a follow-up is allowed: a complete (closed) drawing exists. */
export function canFollowUp(lastCompleteSvg: string): boolean {
  return /<\/svg>\s*$/i.test(lastCompleteSvg.trim());
}
