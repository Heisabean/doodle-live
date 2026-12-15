/**
 * Incremental SVG parser for streamed model output.
 *
 * It accepts arbitrary text chunks and emits only complete elements. Shapes
 * (path, circle, ellipse, rect, polygon, polyline, line) are emitted once their
 * start tag is closed — a partially streamed `d` attribute is never emitted.
 * Groups are emitted as an opening `<g ...>` token and a closing `</g>` token,
 * so callers can render nested content as it arrives.
 *
 * Leading prose and Markdown code fences are ignored, and a truncated stream
 * simply keeps the elements that completed.
 */

export const SHAPE_TAGS = [
  'path',
  'circle',
  'ellipse',
  'rect',
  'polygon',
  'polyline',
  'line',
  'g',
] as const;

const ALLOWED_TAGS = new Set<string>(SHAPE_TAGS);

export const SVG_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">';

export type ParsedElement = {
  /** Lower-case tag name; `g` is used for both open and close group tokens. */
  tag: string;
  /** Complete markup fragment. */
  markup: string;
};

/**
 * Wrap the completed elements in a 512x512 SVG. Any group left open by a
 * truncated stream is closed so the result is always valid markup.
 */
export function assembleSvg(
  elements: ReadonlyArray<ParsedElement | string>,
): string {
  const markups = elements.map((element) =>
    typeof element === 'string' ? element : element.markup,
  );

  let openGroups = 0;
  for (const markup of markups) {
    if (/^<g\b/i.test(markup) && !/\/>\s*$/.test(markup)) openGroups += 1;
    else if (/^<\/g\s*>/i.test(markup)) openGroups -= 1;
  }

  const closingGroups = '</g>'.repeat(Math.max(0, openGroups));
  return `${SVG_OPEN}${markups.join('\n')}${closingGroups}</svg>`;
}

/** Find the `>` that closes a tag, ignoring `>` inside quoted attributes. */
function findTagEnd(input: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < input.length; i += 1) {
    const char = input[i];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === '>') return i;
  }
  return -1;
}

const FIRST_TAG_RE = /<(path|circle|ellipse|rect|polygon|polyline|line|g)\b/i;

export class SvgStreamParser {
  private buffer = '';
  private started = false;
  private stopped = false;
  private elements: ParsedElement[] = [];

  /**
   * Feed a chunk of text. Returns only the elements that became complete with
   * this chunk (possibly none).
   */
  push(chunk: string): ParsedElement[] {
    if (this.stopped) return [];
    if (chunk) this.buffer += chunk;
    const emitted: ParsedElement[] = [];
    this.scan(emitted);
    return emitted;
  }

  /** All complete elements seen so far, in order. */
  get all(): ParsedElement[] {
    return [...this.elements];
  }

  /** Number of complete elements seen so far. */
  get count(): number {
    return this.elements.length;
  }

  /** Whether the parser has seen a closing `</svg>` or was stopped. */
  get finished(): boolean {
    return this.stopped;
  }

  /** The completed elements assembled into a valid 512x512 SVG document. */
  markup(): string {
    return assembleSvg(this.elements);
  }

  reset(): void {
    this.buffer = '';
    this.started = false;
    this.stopped = false;
    this.elements = [];
  }

  private emit(tag: string, markup: string, out: ParsedElement[]): void {
    const element: ParsedElement = { tag, markup };
    this.elements.push(element);
    out.push(element);
  }

  /**
   * Skip everything up to the opening `<svg>` tag (or the first allowed shape
   * if the model omitted the wrapper). Keeps a small tail while waiting for a
   * tag that is split across chunks.
   */
  private findStart(): boolean {
    const svgIndex = this.buffer.indexOf('<svg');
    const firstTag = FIRST_TAG_RE.exec(this.buffer);

    if (svgIndex < 0 && !firstTag) {
      const tail = this.buffer.slice(-12);
      const lastOpen = tail.lastIndexOf('<');
      this.buffer = lastOpen >= 0 ? tail.slice(lastOpen) : '';
      return false;
    }

    if (svgIndex >= 0 && (!firstTag || svgIndex <= firstTag.index)) {
      const end = findTagEnd(this.buffer, svgIndex);
      if (end < 0) return false;
      this.buffer = this.buffer.slice(end + 1);
    } else if (firstTag) {
      this.buffer = this.buffer.slice(firstTag.index);
    }

    this.started = true;
    return true;
  }

  private scan(out: ParsedElement[]): void {
    while (!this.stopped) {
      if (!this.started && !this.findStart()) return;

      this.buffer = this.buffer.replace(/^\s+/, '');
      if (!this.buffer) return;

      if (this.buffer.startsWith('</svg')) {
        this.stopped = true;
        this.buffer = '';
        return;
      }

      if (this.buffer.startsWith('<!--')) {
        const end = this.buffer.indexOf('-->');
        if (end < 0) return;
        this.buffer = this.buffer.slice(end + 3);
        continue;
      }

      if (this.buffer.startsWith('</g')) {
        const end = this.buffer.indexOf('>');
        if (end < 0) return;
        this.buffer = this.buffer.slice(end + 1);
        this.emit('g', '</g>', out);
        continue;
      }

      if (this.buffer.startsWith('</') || this.buffer.startsWith('<!') || this.buffer.startsWith('<?')) {
        // Closing tags for shapes we already emitted, doctypes, processing
        // instructions: drop the token.
        const end = this.buffer.indexOf('>');
        if (end < 0) return;
        this.buffer = this.buffer.slice(end + 1);
        continue;
      }

      if (!this.buffer.startsWith('<')) {
        // Prose between elements. Drop up to the next tag start.
        const next = this.buffer.indexOf('<');
        if (next < 0) {
          this.buffer = '';
          return;
        }
        this.buffer = this.buffer.slice(next);
        continue;
      }

      const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:_-]*)/.exec(this.buffer);
      if (!tagMatch) {
        // A lone or malformed `<`; wait for the next chunk.
        if (this.buffer.length <= 1) return;
        this.buffer = this.buffer.slice(1);
        continue;
      }

      const end = findTagEnd(this.buffer, 0);
      if (end < 0) return; // tag is still streaming

      const tag = tagMatch[1].toLowerCase();
      const raw = this.buffer.slice(0, end + 1);
      this.buffer = this.buffer.slice(end + 1);

      if (tag === 'svg' || !ALLOWED_TAGS.has(tag)) {
        // Duplicate/nested svg wrapper or an unsupported tag: skip it. Shapes
        // are emitted once their start tag is complete, which is safe because
        // they have no children; groups are handled as open/close tokens.
        continue;
      }

      this.emit(tag, raw, out);
    }
  }
}

export default SvgStreamParser;
