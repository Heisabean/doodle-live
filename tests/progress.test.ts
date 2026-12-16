import { describe, expect, it } from 'vitest';
import {
  RETRY_NOTE,
  STOPPED_EARLY_EMPTY,
  STOPPED_EARLY_KEPT,
  canFollowUp,
  completionStatus,
  countShapes,
  drawPhase,
  formatElapsed,
  phaseLabel,
  readDrawMeta,
  retryNote,
} from '../src/progress';

describe('progress helpers', () => {
  it('maps stream state to phases and labels', () => {
    expect(drawPhase(0, false)).toBe('waiting');
    expect(drawPhase(3, false)).toBe('drawing');
    expect(drawPhase(0, true)).toBe('finishing');
    expect(phaseLabel('waiting')).toBe('waiting for first shape');
    expect(phaseLabel('drawing')).toBe('drawing');
    expect(phaseLabel('finishing')).toBe('finishing');
  });

  it('counts shapes but not group tokens', () => {
    const elements = [
      { tag: 'g' },
      { tag: 'path' },
      { tag: 'circle' },
      { tag: 'g' },
      { tag: 'path' },
    ];
    expect(countShapes(elements)).toBe(3);
    expect(countShapes([])).toBe(0);
  });

  it('formats elapsed seconds with one decimal', () => {
    expect(formatElapsed(0)).toBe('0.0 s');
    expect(formatElapsed(2345)).toBe('2.3 s');
    expect(formatElapsed(-50)).toBe('0.0 s');
    expect(formatElapsed(Number.NaN)).toBe('0.0 s');
  });

  it('reads x-doodle-* response headers safely', () => {
    const headers = new Headers({
      'x-doodle-model': 'accounts/fireworks/models/deepseek-v4',
      'x-doodle-attempts': '2',
      'x-doodle-pose': 'sitting',
      'x-doodle-replay': '1',
      'x-doodle-replay-reason': 'no-key',
      'x-doodle-replay-face': 'smirk',
    });
    expect(readDrawMeta(headers)).toEqual({
      model: 'accounts/fireworks/models/deepseek-v4',
      attempts: 2,
      pose: 'sitting',
      replay: true,
      replayReason: 'no-key',
      replayFace: 'smirk',
    });

    expect(readDrawMeta(new Headers())).toEqual({
      model: null,
      attempts: null,
      pose: null,
      replay: false,
      replayReason: null,
      replayFace: null,
    });
    expect(
      readDrawMeta(new Headers({ 'x-doodle-replay-reason': 'no-key' })).replayReason,
    ).toBeNull();
    expect(
      readDrawMeta(new Headers({ 'x-doodle-replay-face': 'smirk' })).replayFace,
    ).toBeNull();
    expect(readDrawMeta(new Headers({ 'x-doodle-attempts': 'abc' })).attempts).toBeNull();
  });

  it('shows the retry note only when attempts is 2', () => {
    expect(retryNote(2)).toBe(RETRY_NOTE);
    expect(retryNote(1)).toBeNull();
    expect(retryNote(null)).toBeNull();
  });

  it('chooses the final status message', () => {
    expect(completionStatus({ finished: true, renderedAnything: true })).toBe('Complete.');
    expect(completionStatus({ finished: true, renderedAnything: false })).toBe(
      'The model returned no shapes.',
    );
    expect(completionStatus({ finished: false, renderedAnything: true })).toBe(
      STOPPED_EARLY_KEPT,
    );
    expect(STOPPED_EARLY_KEPT).toContain('Stopped early - kept the last good drawing');
    expect(completionStatus({ finished: false, renderedAnything: false })).toBe(
      STOPPED_EARLY_EMPTY,
    );
  });

  it('allows follow-ups only for a complete closed drawing', () => {
    expect(canFollowUp('')).toBe(false);
    expect(canFollowUp('<svg><g id="head"><path d="M0 0"/></g>')).toBe(false);
    expect(canFollowUp('<svg><path d="M0 0"/></svg>')).toBe(true);
    expect(canFollowUp('<svg><path d="M0 0"/></svg>\n')).toBe(true);
  });
});
