/**
 * Rows of a CSV or TSV file as spreadsheets really write it: any separator,
 * quotes, line breaks inside of fields, quotes that nobody closed.
 */

import type { Report } from './report';

const SEPARATORS = [',', ';', '\t', '|'];
/** A quoted field longer than this was never closed. */
const LONGEST_ROW = 4_000_000;

interface Row {
  cells: string[];
  next: number;
}

/** Reads one row at `at`. Null: the row goes on beyond the end of `text`. */
function rowAt(text: string, at: number, sep: number, whole: boolean): Row | null {
  const cells: string[] = [];
  for (;;) {
    if (text.charCodeAt(at) === 34) {
      const parts: string[] = [];
      let from = at + 1;
      for (;;) {
        const quote = text.indexOf('"', from);
        if (quote < 0) return null;
        const after = text.charCodeAt(quote + 1);
        if (after === 34) {
          parts.push(text.slice(from, quote + 1));
          from = quote + 2;
        } else if (after === sep || after === 10 || after === 13 || Number.isNaN(after)) {
          if (Number.isNaN(after) && !whole) return null;
          parts.push(text.slice(from, quote));
          at = quote + 1;
          break;
        } else {
          // A quote in the middle that nobody doubled.
          parts.push(text.slice(from, quote + 1));
          from = quote + 1;
        }
      }
      cells.push(parts.join(''));
    } else {
      let end = at;
      for (; end < text.length; end++) {
        const c = text.charCodeAt(end);
        if (c === sep || c === 10 || c === 13) break;
      }
      if (end >= text.length && !whole) return null;
      cells.push(text.slice(at, end));
      at = end;
    }
    if (text.charCodeAt(at) === sep) { at++; continue; }
    if (text.charCodeAt(at) === 13) {
      if (at + 1 >= text.length && !whole) return null;
      at++;
    }
    if (text.charCodeAt(at) === 10) at++;
    return { cells, next: at };
  }
}

/** The separator that cuts the first rows into the same number of columns. */
export function separatorOf(head: string): string {
  const named = /^sep=(.)\r?\n/i.exec(head);
  if (named) return named[1];
  let best = ',';
  let most = 0;
  for (const sep of SEPARATORS) {
    const widths: number[] = [];
    for (let at = 0; at < head.length && widths.length < 12;) {
      const row = rowAt(head, at, sep.charCodeAt(0), false);
      if (!row) break;
      if (row.cells.length > 1 || row.cells[0].trim()) widths.push(row.cells.length);
      at = row.next;
    }
    if (!widths.length) widths.push(head.split('\n', 1)[0].split(sep).length);
    const width = Math.max(...widths);
    const score = width < 2 ? 0 : width * (widths.filter((w) => w === width).length / widths.length) ** 2;
    if (score > most) [best, most] = [sep, score];
  }
  return best;
}

export interface CsvRow {
  cells: string[];
  line: number;
}

export async function* csvRows(text: AsyncIterable<string>, head: string, report: Report, file: string): AsyncGenerator<CsvRow> {
  const sep = separatorOf(head).charCodeAt(0);
  let buf = '';
  let at = 0;
  let line = 1;
  const chunks = text[Symbol.asyncIterator]();
  for (let ended = false; ;) {
    while (at < buf.length) {
      let row = rowAt(buf, at, sep, ended);
      if (!row && (ended || buf.length - at > LONGEST_ROW)) {
        // An opened quote swallowed the rest: give up this line only.
        const next = buf.indexOf('\n', at);
        report.add('broken_line', { where: `${file} line ${line}`, text: buf.slice(at, at + 200) });
        row = { cells: [], next: next < 0 ? buf.length : next + 1 };
      }
      if (!row) break;
      if (row.cells.some((c) => c.trim())) yield { cells: row.cells, line };
      for (let n = buf.indexOf('\n', at); n >= 0 && n < row.next; n = buf.indexOf('\n', n + 1)) line++;
      at = row.next;
    }
    if (ended) return;
    buf = buf.slice(at);
    at = 0;
    const { done, value } = await chunks.next();
    if (done) ended = true;
    else buf += value;
  }
}
