/** From bytes to text, whatever encoding the export has. Lines that are not UTF-8 are read as Windows-1252, one by one. */

import type { Report } from './report';

export interface Decoded {
  encoding: string;
  /** A picture, a PDF: no text at all. */
  binary: boolean;
  text: AsyncIterable<string>;
}

const HOLD = 1024 * 1024;

function join(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (!a.length) return b;
  const both = new Uint8Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

/** UTF-16 without a mark: every second byte of ordinary text is zero. */
function wide(head: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (head[0] === 0xff && head[1] === 0xfe) return 'utf-16le';
  if (head[0] === 0xfe && head[1] === 0xff) return 'utf-16be';
  let [even, odd] = [0, 0];
  const n = Math.min(head.length, 2000) & ~1;
  for (let i = 0; i < n; i += 2) {
    if (!head[i]) even++;
    if (!head[i + 1]) odd++;
  }
  if (n >= 8 && odd > n / 4 && !even) return 'utf-16le';
  if (n >= 8 && even > n / 4 && !odd) return 'utf-16be';
  return null;
}

/** End of the last whole UTF-8 character. */
function wholeUntil(bytes: Uint8Array): number {
  let i = bytes.length;
  for (let back = 0; back < 4 && i > 0; back++) {
    const b = bytes[--i];
    if (b < 0x80) return bytes.length;
    if (b >= 0xc0) return i + (b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2) <= bytes.length ? bytes.length : i;
  }
  return bytes.length;
}

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const western = new TextDecoder('windows-1252');

/** Length of the UTF-8 character at `i`; 0 when there is none. */
function characterAt(bytes: Uint8Array, i: number): number {
  const b = bytes[i];
  if (b < 0x80) return 1;
  const length = b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
  for (let k = 1; k < length; k++) if ((bytes[i + k] & 0xc0) !== 0x80) return 0;
  return length;
}

/** Whole characters stay UTF-8, single bytes that are none are letters of Windows-1252. */
function mended(bytes: Uint8Array): string {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < bytes.length;) {
    const length = characterAt(bytes, i);
    if (length) { i += length; continue; }
    out.push(new TextDecoder().decode(bytes.subarray(from, i)), western.decode(bytes.subarray(i, i + 1)));
    from = ++i;
  }
  out.push(new TextDecoder().decode(bytes.subarray(from)));
  return out.join('');
}

class Lines {
  /** This line, which goes over several pieces, was counted before. */
  private counted = false;

  constructor(private readonly report: Report, private readonly file: string) {}

  *read(bytes: Uint8Array): Generator<string> {
    try {
      yield strict.decode(bytes);
      this.counted &&= !bytes.includes(10);
      return;
    } catch { /* some line is not UTF-8 */ }
    for (let at = 0; at < bytes.length;) {
      const next = bytes.indexOf(10, at);
      const stop = next < 0 ? bytes.length : next + 1;
      const line = bytes.subarray(at, stop);
      at = stop;
      try {
        yield strict.decode(line);
      } catch {
        const text = mended(line);
        if (!this.counted) {
          const strange = text.search(/[\x80-\uffff]/);
          this.report.add('encoding', { where: this.file, text: text.slice(Math.max(0, strange - 40), strange + 40) });
        }
        this.counted = true;
        yield text;
      }
      if (next >= 0) this.counted = false;
    }
  }
}

export async function decode(bytes: AsyncIterable<Uint8Array>, report: Report, file: string): Promise<Decoded> {
  const chunks = bytes[Symbol.asyncIterator]();
  let head: Uint8Array = new Uint8Array(0);
  let ended = false;
  while (head.length < 2000 && !ended) {
    const { done, value } = await chunks.next();
    if (done) ended = true;
    else head = join(head, value);
  }

  const kind = wide(head);
  if (kind) {
    const decoder = new TextDecoder(kind);
    return {
      encoding: 'UTF-16', binary: false,
      text: (async function* () {
        yield decoder.decode(head, { stream: true });
        for (;;) {
          const { done, value } = await chunks.next();
          if (done) break;
          yield decoder.decode(value, { stream: true });
        }
        yield decoder.decode();
      })(),
    };
  }

  const marked = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf;
  return {
    encoding: 'UTF-8', binary: head.subarray(0, 16).includes(0) || (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44),
    text: (async function* () {
      const lines = new Lines(report, file);
      let rest = marked ? head.subarray(3) : head;
      for (;;) {
        const { done, value } = ended ? { done: true, value: undefined } : await chunks.next();
        if (done) break;
        rest = join(rest, value!);
        // Cut after a line, so that a line is judged as a whole.
        let cut = rest.lastIndexOf(10) + 1;
        if (!cut && rest.length > HOLD) cut = wholeUntil(rest);
        if (!cut) continue;
        yield* lines.read(rest.subarray(0, cut));
        rest = rest.slice(cut);
      }
      if (rest.length) yield* lines.read(rest);
    })(),
  };
}

/** Looks at the beginning of a text without losing it. */
export async function peek(text: AsyncIterable<string>, length: number): Promise<{ head: string; text: AsyncIterable<string> }> {
  const chunks = text[Symbol.asyncIterator]();
  const kept: string[] = [];
  let size = 0;
  while (size < length) {
    const { done, value } = await chunks.next();
    if (done) break;
    kept.push(value);
    size += value.length;
  }
  return {
    head: kept.join('').slice(0, length),
    text: (async function* () {
      yield* kept;
      for (;;) {
        const { done, value } = await chunks.next();
        if (done) return;
        yield value;
      }
    })(),
  };
}
