/**
 * Records out of JSON as helpdesks and people's own scripts write it: one
 * object per line, one array, or pages like `{"tickets": [...], "next_page": …}`,
 * also several of these one after the other. Read as a stream, record by record;
 * a broken record costs only itself.
 */

import type { Report } from './report';

export interface Found {
  /** Name it was filed under: `tickets`, `helpdesk_ticket`; empty when there was none. */
  key: string;
  value: Record<string, unknown>;
  where: string;
}

/** Keys that hold a list of records, or lead to one. */
const LISTS = new Set([
  'tickets', 'users', 'organizations', 'comments', 'conversations', 'contacts', 'companies', 'admins', 'agents', 'articles', 'customers', 'messages', 'threads',
  'items', 'data', 'results', '_results', 'records', 'rows', '_embedded',
]);
/** Say nothing about what is in them. */
const VAGUE = new Set(['items', 'data', 'results', '_results', 'records', 'rows', '_embedded']);
const SINGLE = new Set(['ticket', 'helpdesk_ticket', 'user', 'organization', 'comment', 'article', 'contact', 'company', 'customer', 'agent', 'conversation']);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What a record of any product has; a page of records has none of these. */
const isRecord = (v: Record<string, unknown>): boolean => 'id' in v || 'display_id' in v || 'externalId' in v;

function* explode(value: unknown, key: string, where: string): Generator<Found> {
  if (Array.isArray(value)) {
    for (const v of value) yield* explode(v, key, where);
  } else if (isObject(value)) {
    if (!isRecord(value)) {
      const keys = Object.keys(value);
      const ticket = value.ticket_id ?? value.ticketId;
      if (keys.length === 1 && SINGLE.has(keys[0]) && isObject(value[keys[0]])) {
        yield { key: keys[0], value: value[keys[0]] as Record<string, unknown>, where };
        return;
      }
      const lists = keys.filter((k) => LISTS.has(k) && typeof value[k] === 'object' && value[k] !== null);
      if (lists.length) {
        for (const k of lists) {
          for (const f of explode(value[k], VAGUE.has(k) ? key : k, where)) {
            // Comments from the Zendesk API do not say which ticket they belong to; the page around them may.
            yield ticket !== undefined && !('ticket_id' in f.value) ? { ...f, value: { ...f.value, ticket_id: ticket } } : f;
          }
        }
        return;
      }
    }
    yield { key, value, where };
  }
}

const parses = (line: string): boolean => {
  try {
    const v: unknown = JSON.parse(line);
    return typeof v === 'object' && v !== null && Object.keys(v).length > 0;
  } catch {
    return false;
  }
};

export function jsonRecords(text: AsyncIterable<string>, head: string, report: Report, file: string): AsyncGenerator<Found> {
  const first = head.split('\n', 8).map((l) => l.trim()).filter(Boolean);
  const byLine = first.length > 0 && (parses(first[0]) || (!first[0].startsWith('[') && first.some(parses)));
  return byLine ? fromLines(text, report, file) : fromStream(text, report, file);
}

async function* fromLines(text: AsyncIterable<string>, report: Report, file: string): AsyncGenerator<Found> {
  let rest: string[] = [];
  let number = 0;
  const read = function* (raw: string, last: boolean): Generator<Found> {
    number++;
    const line = raw.trim();
    if (!line) return;
    const where = `${file} line ${number}`;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      report.add(last ? 'truncated' : 'broken_line', { where, text: line.slice(0, 200) });
      return;
    }
    yield* explode(value, '', where);
  };
  for await (const chunk of text) {
    let at = 0;
    for (let next = chunk.indexOf('\n'); next >= 0; next = chunk.indexOf('\n', at)) {
      const line = rest.length ? rest.join('') + chunk.slice(at, next) : chunk.slice(at, next);
      rest = [];
      yield* read(line, false);
      at = next + 1;
    }
    if (at < chunk.length) rest.push(chunk.slice(at));
  }
  if (rest.length) yield* read(rest.join(''), true);
}

const [QUOTE, BACKSLASH, NEWLINE, OPEN, CLOSE, OPEN_LIST, CLOSE_LIST, COLON] = [...'"\\\n{}[]:'].map((c) => c.charCodeAt(0));

/** An object or a list around the records. */
interface Level {
  list: boolean;
  key: string;
}

async function* fromStream(text: AsyncIterable<string>, report: Report, file: string): AsyncGenerator<Found> {
  let buf = '';
  let at = 0;
  let line = 1;
  let lineAt = 0;
  /** Next end of a line in `buf`; -1: none. */
  let newline = -1;
  let ended = false;
  const around: Level[] = [];
  /** Start of the record in `buf`; -1 between records. */
  let start = -1;
  let startLine = 1;
  let indent = '';
  /** Not yet clear whether this object is a record or a page of records. */
  let open = false;
  let inside: number[] = [];
  let word = '';
  /** Key we are under, per depth of an open object. */
  let keys: string[] = [];
  /** After a broken record, until the next one is in sight. */
  let lost = false;

  const move = (to: number): void => {
    for (let n = buf.indexOf('\n', at); n >= 0 && n < to; n = buf.indexOf('\n', n + 1)) { line++; lineAt = n + 1; }
    at = to;
  };
  const found = (): boolean => {
    const onLine = buf.indexOf(`\n${indent}{`, Math.max(0, at - 1));
    const inLine = newline < 0 ? buf.indexOf('},{', at) : -1;
    lost = onLine < 0 && inLine < 0;
    move(onLine >= 0 ? onLine + 1 + indent.length : inLine >= 0 ? inLine + 2 : Math.max(at, buf.length - indent.length - 3));
    return !lost;
  };
  const broken = (): void => {
    report.add('broken_line', { where: `${file} line ${startLine}`, text: buf.slice(start, start + 200) });
    start = -1;
    open = false;
    inside = [];
    lost = true;
  };

  const chunks = text[Symbol.asyncIterator]();
  for (;;) {
    let more = false;
    while (at < buf.length && !more) {
      if (newline >= 0 && newline < at) newline = buf.indexOf('\n', at);
      if (lost && !found()) break;
      const c = buf.charCodeAt(at);
      if (c === QUOTE) {
        let end = at + 1;
        for (;;) {
          end = buf.indexOf('"', end);
          if (end < 0) break;
          let slashes = 0;
          while (buf.charCodeAt(end - 1 - slashes) === BACKSLASH) slashes++;
          if (slashes % 2 === 0) break;
          end++;
        }
        if (newline >= 0 && (end < 0 || newline < end) && start >= 0) {
          // No string of valid JSON goes over the end of a line.
          at = newline;
          broken();
          continue;
        }
        if (end < 0) { more = true; continue; }
        if (open || start < 0) word = buf.slice(at + 1, Math.min(end, at + 60));
        at = end + 1;
        continue;
      }
      if (c === NEWLINE) {
        if (start >= 0 && inside.length > 1) {
          if (buf.length < at + indent.length + 2 && !ended) { more = true; continue; }
          if (buf.startsWith(`${indent}{`, at + 1)) { broken(); continue; }
        }
        line++;
        lineAt = at + 1;
      } else if (c === OPEN) {
        if (start < 0) {
          start = at;
          startLine = line;
          const before = buf.slice(Math.max(lineAt, at - 40), at);
          indent = /^\s*$/.test(before) ? before : '';
          open = !around[around.length - 1]?.list;
          keys = [];
        }
        inside.push(OPEN);
      } else if (c === OPEN_LIST) {
        const key = start < 0 ? word : keys[inside.length - 1] ?? '';
        if (start < 0) {
          around.push({ list: true, key: around.length ? key : '' });
        } else if (open && inside.length <= 2 && LISTS.has(key)) {
          // It is a page: what follows are its records.
          const outer = inside.length > 1 ? keys[0] : '';
          for (let i = 0; i < inside.length; i++) around.push({ list: false, key: '' });
          around.push({ list: true, key: !VAGUE.has(key) ? key : LISTS.has(outer) && !VAGUE.has(outer) ? outer : '' });
          start = -1;
          open = false;
          inside = [];
        } else {
          inside.push(OPEN_LIST);
        }
      } else if (c === CLOSE || c === CLOSE_LIST) {
        if (start < 0) {
          around.pop();
        } else if (inside.pop() !== (c === CLOSE ? OPEN : OPEN_LIST)) {
          broken();
          continue;
        } else if (!inside.length) {
          const where = `${file} line ${startLine}`;
          const raw = buf.slice(start, at + 1);
          const under = around[around.length - 1];
          start = -1;
          open = false;
          let value: unknown;
          try {
            value = JSON.parse(raw);
          } catch {
            report.add('broken_line', { where, text: raw.slice(0, 200) });
            at++;
            continue;
          }
          for (const f of explode(value, under?.key ?? '', where)) {
            // Beside the lists a page has counters and cursors.
            if (!under || under.list || isRecord(f.value)) yield f;
          }
        }
      } else if (c === COLON && open) {
        if (inside.length === 1 && (word === 'id' || word === 'display_id')) open = false;
        else keys[inside.length - 1] = word;
      }
      at++;
    }
    if (ended) break;
    const from = start >= 0 ? start : at;
    buf = buf.slice(from);
    at -= from;
    lineAt -= from;
    if (start >= 0) start = 0;
    const { done, value } = await chunks.next();
    if (done) ended = true;
    else buf += value;
    newline = buf.indexOf('\n', at);
  }
  if (start >= 0 || around.length) report.add('truncated', { where: `${file} line ${startLine}`, text: buf.slice(Math.max(start, 0), Math.max(start, 0) + 200) });
}
