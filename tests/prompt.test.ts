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

  it('keeps the raincoat-cat character family identity without fixed layout', () => {
    for (const phrase of [
      'hood',
      'rabbit-like ears',
      'pink (#e58a8a) insides',
      'ring around the head',
      'round gray (#9aa0aa) face',
      'pink triangle nose',
      'center seam line',
      'two round #e0a92e buttons',
      'gray curled tail',
      'gray arm/paw shapes',
      'fresh drawing',
    ]) {
      expect(SYSTEM_PROMPT.toLowerCase()).toContain(phrase.toLowerCase());
    }
    for (const color of ['#f2c14e', '#e0a92e', '#9aa0aa', '#2b2b2b', '#e58a8a']) {
      expect(SYSTEM_PROMPT).toContain(color);
    }
    // The fixed near-copy layout wording is gone.
    for (const removed of [
      'front view',
      'top ~60%',
      'bottom ~35%',
      'y ~',
      'x 156-356',
      'arm nub',
    ]) {
      expect(SYSTEM_PROMPT.toLowerCase()).not.toContain(removed);
    }
    expect(SYSTEM_PROMPT).not.toContain('pointed cat ears');
    expect(SYSTEM_PROMPT).not.toContain('Grumpy face');
    // The request text wins over the default expression.
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('request text wins');
  });

  it('keeps expression follow-ups scoped to eyes and mouth', () => {
    expect(SYSTEM_PROMPT).toContain('id="eyes"');
    expect(SYSTEM_PROMPT).toContain('id="mouth"');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('change only #eyes and #mouth');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('grumpy frown');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('brows live in');
  });

  it('keeps motion follow-ups scoped to body and limbs', () => {
    expect(SYSTEM_PROMPT).toContain('id="body"');
    expect(SYSTEM_PROMPT).toContain('id="limbs"');
    expect(SYSTEM_PROMPT).toContain('id="head"');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('motion follow-ups');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('waving, walking, jumping');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('identical');
  });

  it('describes the smirk recipe concretely', () => {
    const lower = SYSTEM_PROMPT.toLowerCase();
    expect(lower).toContain('smirk');
    expect(lower).toContain('asymmetric');
    expect(lower).toContain('half-lidded');
    expect(lower).toContain('one brow');
    expect(lower).toContain('cheek-crease tick');
    expect(lower).toContain('no symmetric curves');
    expect(lower).toContain('pulled sharply up');
    expect(SYSTEM_PROMPT).toContain('id="eyes"');
    expect(SYSTEM_PROMPT).toContain('id="mouth"');
    // Two example mouth paths in the recipe.
    const mouthExamples = SYSTEM_PROMPT.split('Example smirk mouth paths')[1] ?? '';
    expect((mouthExamples.match(/<path /g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('asks for a hand-drawn sketchy style with round caps', () => {
    const lower = SYSTEM_PROMPT.toLowerCase();
    expect(lower).toContain('hand-drawn');
    expect(SYSTEM_PROMPT).toContain('stroke-linecap="round"');
    expect(SYSTEM_PROMPT).toContain('stroke-linejoin="round"');
    expect(lower).not.toContain('clean strokes');
    expect(lower).toContain('keep fills flat');
  });

  it('asks for the hand-drawn sketch details (pencil pass, hatch, wobble)', () => {
    const lower = SYSTEM_PROMPT.toLowerCase();
    expect(lower).toContain('pencil');
    expect(lower).toContain('hatch');
    expect(lower).toContain('round caps');
    expect(lower).toContain('misregistered outlines');
    expect(lower).toContain('overshoot');
    expect(lower).toContain('wobble');
    expect(lower).toContain('opacity');
    expect(lower).toContain('3 and 8');
    expect(lower).toContain('24-34');
  });

  it('stays identical to prompts/system.md', () => {
    const markdown = readFileSync(
      new URL('../prompts/system.md', import.meta.url),
      'utf8',
    );
    expect(markdown.trim()).toBe(SYSTEM_PROMPT.trim());
  });
});
