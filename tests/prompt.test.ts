import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SYSTEM_PROMPT } from '../src/prompt';

const GROUP_IDS = ['head', 'body', 'eyes', 'mouth', 'limbs'];

describe('system prompt contract', () => {
  it('declares the 512x512 viewBox', () => {
    expect(SYSTEM_PROMPT).toContain('viewBox="0 0 512 512"');
  });

  it('declares all five group ids', () => {
    for (const id of GROUP_IDS) {
      expect(SYSTEM_PROMPT).toContain(`id="${id}"`);
    }
  });

  it('declares the allowed element set and the element cap', () => {
    for (const tag of [
      'path',
      'circle',
      'ellipse',
      'rect',
      'polygon',
      'polyline',
      'line',
      'g',
    ]) {
      expect(SYSTEM_PROMPT).toContain(tag);
    }
    expect(SYSTEM_PROMPT).toContain('40');
  });

  it('forbids text, scripts and external references', () => {
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('text');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('script');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('href');
  });

  it('stays identical to prompts/system.md', () => {
    const markdown = readFileSync(
      new URL('../prompts/system.md', import.meta.url),
      'utf8',
    );
    expect(markdown.trim()).toBe(SYSTEM_PROMPT.trim());
  });
});
