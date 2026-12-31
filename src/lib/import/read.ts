/** Reads an export: any number of files, whatever they are. Runs in a worker of the browser and in the terminal alike. */

import { openAll, TooBig, type Source } from './archive';
import { Builder, Intake } from './builder';
import { csvRows } from './csv';
import { decode, peek } from './decode';
import { jsonRecords, type Found } from './json';
import { freshdesk } from './products/freshdesk';
import { helpscout } from './products/helpscout';
import { intercom } from './products/intercom';
import { front, gorgias } from './products/others';
import { emptyOwn, ownKind, settleOwn } from './products/own';
import type { Product } from './products/shape';
import { zendesk } from './products/zendesk';
import { Report } from './report';
import { headerAt, TableReader } from './table';
import type { Progress, ReadOptions, ReadResult, SeenFile, Table } from './types';
import { sheetRows } from './xlsx';
import { xmlRecords } from './xml';

/** The most particular ones first: Zendesk's `requester_id` is in many others as well. */
const PRODUCTS: Product[] = [freshdesk, helpscout, intercom, gorgias, front, zendesk];
const HEAD = 64 * 1024;
const PROGRESS_MS = 100;

const isFlat = (v: Record<string, unknown>): boolean => Object.values(v).every((x) => typeof x !== 'object' || x === null);

/** Counts what is taken out of the files, for the bar. */
function watched(source: Source, onBytes: (n: number) => void): Source {
  const { blob } = source;
  const watch = (b: Blob): Blob => new Proxy(b, {
    get(target, key) {
      if (key === 'stream') return () => target.stream().pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, out) { onBytes(chunk.length); out.enqueue(chunk); } }));
      if (key === 'slice') return (...args: [number?, number?]) => { const part = target.slice(...args); return part.size > 100_000 ? watch(part) : part; };
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { name: source.name, blob: watch(blob) };
}

export async function readExport(sources: Source[], options: ReadOptions = {}, onProgress?: (p: Progress) => void): Promise<ReadResult> {
  const report = new Report();
  const build = new Builder(report, options);
  const own = emptyOwn();
  const files: SeenFile[] = [];
  const tables: Table[] = [];
  const found = new Map<string, number>();
  const intakes = new Map<string, Intake>();
  const intakeOf = (p: Product): Intake => {
    let intake = intakes.get(p.prefix);
    if (!intake) intakes.set(p.prefix, (intake = new Intake(build, p.prefix, p.source, p.name, { name: 'UTC', known: true })));
    return intake;
  };

  const total = sources.reduce((sum, s) => sum + s.blob.size, 0) || 1;
  let bytes = 0;
  let told = 0;
  let current = '';
  const tell = (force = false): void => {
    const now = Date.now();
    if (!onProgress || (!force && now - told < PROGRESS_MS)) return;
    told = now;
    onProgress({ done: Math.min(1, bytes / total), file: current, tickets: build.tickets.size + own.tickets.length, messages: build.messages.size + own.messages.length });
  };

  const rows = async (name: string, all: AsyncIterable<{ cells: string[]; line: number }>, seen: SeenFile): Promise<void> => {
    let reader: TableReader | null = null;
    let first: Array<{ cells: string[]; line: number }> = [];
    const begin = (): TableReader => {
      const at = headerAt(first.map((r) => r.cells));
      const headers = (first[at]?.cells ?? []).map((c) => c.trim());
      while (headers.length > 1 && !headers[headers.length - 1]) headers.pop();
      const r = new TableReader(build, name, headers, options);
      tables.push(r.table);
      for (const { cells, line } of first.slice(at + 1)) r.row(cells, line);
      first = [];
      return r;
    };
    for await (const row of all) {
      if (reader) reader.row(row.cells, row.line);
      else {
        if (/^sep=/i.test(row.cells[0]) && first.length === 0) continue;
        first.push(row);
        if (first.length >= 9) reader = begin();
      }
      tell();
    }
    if (!reader && first.length) reader = begin();
    if (!reader) return;
    seen.what = reader.name;
    seen.records = reader.table.rows;
    found.set(reader.name, (found.get(reader.name) ?? 0) + reader.table.rows);
  };

  const records = async (name: string, all: AsyncIterable<Found>, seen: SeenFile): Promise<void> => {
    const kinds = new Map<string, number>();
    let last: Product | null = null;
    const flat: Array<Record<string, unknown>> = [];
    for await (const f of all) {
      const kind = ownKind(name, f.value);
      let what: string | null = null;
      if (kind) {
        own[kind].push(f.value);
        what = `CLIaaS ${kind}`;
      } else {
        const order: Product[] = last ? [last, ...PRODUCTS] : PRODUCTS;
        for (const p of order) {
          const took = p.take(f, intakeOf(p));
          if (!took) continue;
          last = p;
          what = `${p.name} ${took}`;
          found.set(p.name, (found.get(p.name) ?? 0) + 1);
          break;
        }
      }
      if (what) kinds.set(what, (kinds.get(what) ?? 0) + 1);
      else if (isFlat(f.value) && Object.keys(f.value).length > 2) flat.push(f.value);
      else report.add('unknown_record', `${f.where}: ${Object.keys(f.value).slice(0, 8).join(', ')}`, f.key || undefined);
      tell();
    }
    if (flat.length && !kinds.size) {
      // A list of plain objects is a spreadsheet in other clothes.
      const headers = [...new Set(flat.slice(0, 200).flatMap((r) => Object.keys(r)))];
      await rows(name, (async function* () {
        yield { cells: headers, line: 0 };
        for (const [i, r] of flat.entries()) yield { cells: headers.map((h) => (r[h] === null || r[h] === undefined ? '' : String(r[h]))), line: i + 1 };
      })(), seen);
      return;
    }
    for (const r of flat) report.add('unknown_record', `${name}: ${Object.keys(r).slice(0, 8).join(', ')}`);
    seen.records = [...kinds.values()].reduce((a, b) => a + b, 0);
    seen.what = [...kinds].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 3).join(', ') || 'Nothing to take in';
  };

  for await (const file of openAll(sources.map((s) => watched(s, (n) => { bytes += n; })), report)) {
    const { name } = file;
    current = name;
    tell(true);
    const seen: SeenFile = { name, what: 'Not an export', records: 0 };
    try {
      if ('sheets' in file) {
        for await (const sheet of sheetRows(file.sheets)) await rows(sheet.name ? `${name} (${sheet.name})` : name, sheet.rows, seen);
        files.push(seen);
        continue;
      }
      const wrong = report.count('encoding');
      const short = name.split('/').pop()!;
      const decoded = await decode(file.bytes, report, short);
      seen.encoding = decoded.encoding;
      if (decoded.binary) {
        report.add('unknown_file', name);
        files.push(seen);
        continue;
      }
      const { head, text } = await peek(decoded.text, HEAD);
      const start = head.trimStart();
      if (!start) seen.what = 'Empty';
      else if (/^<!doctype html|^<html|^\{\\rtf/i.test(start)) report.add('unknown_file', name);
      else if (/\/manifest\.json$|^manifest\.json$/.test(name) && head.length < 20_000) seen.what = 'Notes about the export';
      else if (/^[[{]/.test(start)) await records(name, jsonRecords(text, head, report, short), seen);
      else if (start.startsWith('<')) await records(name, xmlRecords(text, report, short), seen);
      else if (/[,;\t|]/.test(start.split('\n', 1)[0]) || /^sep=/i.test(start)) await rows(name, csvRows(text, head, report, short), seen);
      else report.add('unknown_file', name);
      if (report.count('encoding') > wrong) seen.encoding = 'Windows-1252';
    } catch (err) {
      report.add(err instanceof TooBig ? 'zip_bomb' : 'truncated', `${name}: ${err instanceof Error ? err.message : String(err)}`);
    }
    files.push(seen);
  }

  if (own.tickets.length + own.customers.length + own.messages.length + own.articles.length) {
    settleOwn(own, build);
    found.set('CLIaaS', own.tickets.length || 1);
  }
  const { model, people } = build.finish();
  bytes = total;
  tell(true);
  const from = [...found].sort((a, b) => b[1] - a[1])[0]?.[0].replace(/ list$/, '') ?? '';
  return { model, from, files, tables, people, problems: report.problems() };
}
