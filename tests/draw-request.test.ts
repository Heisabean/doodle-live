import { describe, expect, it } from 'vitest';
import { FOLLOW_UPS, buildFollowUpBody, buildGenerateBody } from '../src/drawRequest';

describe('draw request bodies', () => {
  it('builds the generate body from trimmed input', () => {
    expect(buildGenerateBody('  우비 입은 심술쟁이 고양이  ')).toEqual({
      input: '우비 입은 심술쟁이 고양이',
    });
  });

  it('exposes Smirk and Grumpy follow-ups with the exact inputs', () => {
    expect(FOLLOW_UPS.map((item) => item.label)).toEqual(['Smirk', 'Grumpy']);
    expect(FOLLOW_UPS.map((item) => item.input)).toEqual([
      'same character, now smirking',
      'same character, now grumpy',
    ]);
  });

  it('builds a follow-up body containing previousSvg and the right input', () => {
    const previousSvg = '<svg viewBox="0 0 512 512"><g id="head"><path d="M0 0"/></g></svg>';
    const smirk = buildFollowUpBody('smirk', previousSvg);
    expect(smirk).toEqual({
      input: 'same character, now smirking',
      previousSvg,
    });
    expect(JSON.parse(JSON.stringify(smirk)).previousSvg).toBe(previousSvg);

    const grumpy = buildFollowUpBody(FOLLOW_UPS[1]!, previousSvg);
    expect(grumpy.input).toBe('same character, now grumpy');
    expect(grumpy.previousSvg).toBe(previousSvg);
  });

  it('rejects an unknown follow-up key', () => {
    expect(() =>
      buildFollowUpBody('happy' as unknown as 'smirk', '<svg></svg>'),
    ).toThrow(/Unknown follow-up/);
  });
});
