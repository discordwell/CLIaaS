/**
 * The way from the browser to the server: the finished model, line by line, packed, in parts that pass the limit for
 * a request (10 MB, middleware.ts). The export itself never leaves the browser.
 */

import { MODEL_KINDS, emptyModel, type ImportModel, type ModelKind } from './types';

/** Before packing: even text that does not pack at all stays below the limit. */
const PART = 8_000_000;

const pack = async (text: string): Promise<Blob> => new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();

export async function* packed(model: ImportModel): AsyncGenerator<{ blob: Blob; done: number }> {
  const total = MODEL_KINDS.reduce((n, k) => n + model[k].length, 0) || 1;
  let lines: string[] = [];
  let size = 0;
  let count = 0;
  for (const kind of MODEL_KINDS) {
    for (const record of model[kind]) {
      const line = JSON.stringify([kind, record]);
      // Letters of other scripts take up to three bytes.
      const bytes = line.length * 3;
      if (size + bytes > PART * 3 / 2 && lines.length) {
        yield { blob: await pack(lines.join('\n')), done: count / total };
        [lines, size] = [[], 0];
      }
      lines.push(line);
      size += bytes;
      count++;
    }
  }
  if (lines.length) yield { blob: await pack(lines.join('\n')), done: 1 };
}

export function unpackInto(model: ImportModel, text: string): void {
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [kind, record] = JSON.parse(line) as [ModelKind, never];
    if (!MODEL_KINDS.includes(kind)) throw new Error('Not an import.');
    model[kind].push(record);
  }
}

export { emptyModel };
