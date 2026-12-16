/**
 * Request bodies posted to /api/draw. Pure functions so the follow-up contract
 * (right input + previousSvg) is testable without rendering the page.
 */

export type GenerateBody = { input: string };
export type FollowUpBody = { input: string; previousSvg: string };

export type FollowUp = {
  key: 'smirk' | 'grumpy';
  label: string;
  input: string;
};

export const FOLLOW_UPS: readonly FollowUp[] = [
  { key: 'smirk', label: 'Smirk', input: 'same character, now smirking' },
  { key: 'grumpy', label: 'Grumpy', input: 'same character, now grumpy' },
];

export function buildGenerateBody(input: string): GenerateBody {
  return { input: input.trim() };
}

export function buildFollowUpBody(
  followUp: FollowUp | FollowUp['key'],
  previousSvg: string,
): FollowUpBody {
  const resolved =
    typeof followUp === 'string'
      ? FOLLOW_UPS.find((item) => item.key === followUp)
      : followUp;
  if (!resolved) throw new Error(`Unknown follow-up: ${String(followUp)}`);
  return { input: resolved.input, previousSvg };
}
