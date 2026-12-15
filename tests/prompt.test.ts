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

  it('fixes the raincoat-cat hero template on the canonical reference', () => {
    for (const phrase of [
      'hood',
      'rabbit-like ears',
      'pink (#e58a8a) insides',
      'ring around the head',
      'round gray (#9aa0aa) face',
      'pink triangle nose',
      'half-lidded eyes glancing sideways',
      'one-sided sneering smirk',
      'center seam line',
      'two round #e0a92e buttons',
      'gray curled tail on the right',
      'arm nub',
      'top ~60%',
      'bottom ~35%',
      'front view',
    ]) {
      expect(SYSTEM_PROMPT.toLowerCase()).toContain(phrase.toLowerCase());
    }
    for (const color of ['#f2c14e', '#e0a92e', '#9aa0aa', '#2b2b2b', '#e58a8a']) {
      expect(SYSTEM_PROMPT).toContain(color);
    }
    // The earlier pointed-ears / grumpy-frown default wording is gone; the
    // smirk is now the default and a frown is only a follow-up example.
    expect(SYSTEM_PROMPT).not.toContain('pointed cat ears');
    expect(SYSTEM_PROMPT).not.toContain('Grumpy face');
  });

  it('keeps expression follow-ups scoped to eyes and mouth', () => {
    expect(SYSTEM_PROMPT).toContain('id="eyes"');
    expect(SYSTEM_PROMPT).toContain('id="mouth"');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('change only #eyes and #mouth');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('grumpy frown');
  });

  it('describes the smirk follow-up edit', () => {
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('smirk');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('half-lidded');
    expect(SYSTEM_PROMPT).toContain('id="eyes"');
    expect(SYSTEM_PROMPT).toContain('id="mouth"');
  });

  it('asks for a hand-drawn sketchy style with round caps', () => {
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('hand-drawn');
    expect(SYSTEM_PROMPT).toContain('stroke-linecap="round"');
    expect(SYSTEM_PROMPT).toContain('stroke-linejoin="round"');
    expect(SYSTEM_PROMPT.toLowerCase()).not.toContain('clean strokes');
    expect(SYSTEM_PROMPT.toLowerCase()).toContain('keep fills flat');
  });

  it('stays identical to prompts/system.md', () => {
    const markdown = readFileSync(
      new URL('../prompts/system.md', import.meta.url),
      'utf8',
    );
    expect(markdown.trim()).toBe(SYSTEM_PROMPT.trim());
  });
});
