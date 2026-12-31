/** Counting what is wrong with an export. Every kind of dirt has one entry here, and says what is done about it. */

import type { Level, Problem } from './types';

const s = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const KINDS = {
  broken_line: ['lost', (n) => s(n, 'record is broken', 'records are broken'), 'Left out. The rest of the file was read.'],
  truncated: ['lost', (n) => s(n, 'file ends in the middle', 'files end in the middle'), 'Everything before the break was read. Download it again.'],
  orphan_message: ['lost', (n) => s(n, 'message belongs to a ticket', 'messages belong to tickets') + ' that is not in the export', 'Left out.'],
  empty_message: ['lost', (n) => s(n, 'message has', 'messages have') + ' no text', 'Left out.'],
  gone: ['lost', (n) => s(n, 'ticket is', 'tickets are') + ' marked as spam or deleted', 'Left out.'],
  unknown_record: ['lost', (n) => s(n, 'record is', 'records are') + ' of a kind this program does not take in', 'Left out.'],
  unknown_file: ['lost', (n) => s(n, 'file is', 'files are') + ' not an export', 'Left out.'],
  unsafe_path: ['lost', (n) => s(n, 'file in the archive points', 'files in the archive point') + ' outside of it', 'Left out.'],
  locked: ['lost', (n) => s(n, 'file is', 'files are') + ' protected by a password', 'Left out. Unpack it first.'],
  zip_bomb: ['lost', (n) => s(n, 'packed file grows', 'packed files grow') + ' out of all proportion', 'Reading it was stopped.'],

  duplicate_ticket: ['changed', (n) => s(n, 'ticket is', 'tickets are') + ' in the export twice', 'The newer one counts.'],
  duplicate_message: ['changed', (n) => s(n, 'message is', 'messages are') + ' in the export twice', 'Taken once.'],
  duplicate_person: ['changed', (n) => s(n, 'person has', 'people have') + ' the mail address of somebody else', 'Taken as one person.'],
  no_requester: ['changed', (n) => s(n, 'ticket does', 'tickets do') + ' not say who asked', 'The customer is called Unknown.'],
  unknown_person: ['changed', (n) => s(n, 'person is', 'people are') + ' mentioned but not in the export', 'They get a number for a name.'],
  no_date: ['changed', (n) => s(n, 'date is', 'dates are') + ' missing or cannot be read', 'The nearest known date of the ticket is used.'],
  future_date: ['changed', (n) => s(n, 'date lies', 'dates lie') + ' in the future', 'The nearest known date of the ticket is used.'],
  unknown_status: ['changed', (n) => s(n, 'ticket has', 'tickets have') + ' a status this program does not know', 'They come in as open.'],
  unknown_priority: ['changed', (n) => s(n, 'ticket has', 'tickets have') + ' a priority this program does not know', 'They come in as normal.'],
  cut_message: ['changed', (n) => s(n, 'message is', 'messages are') + ' longer than a million characters', 'Cut there.'],
  bad_characters: ['changed', (n) => s(n, 'text contains', 'texts contain') + ' characters that cannot be stored', 'Those characters are left out.'],

  encoding: ['info', (n) => s(n, 'line is', 'lines are') + ' not in UTF-8', 'Read as Windows-1252, so that é and ü stay what they are.'],
  no_zone: ['info', (n) => s(n, 'date has', 'dates have') + ' no time zone', ''],
  day_or_month: ['info', (n) => s(n, 'date could be', 'dates could be') + ' day/month or month/day', ''],
  long_message: ['info', (n) => s(n, 'message is', 'messages are') + ' longer than 50,000 characters', 'Kept whole.'],
  formula: ['info', (n) => s(n, 'field looks', 'fields look') + ' like a spreadsheet formula', 'Kept as text. Nothing is ever calculated.'],
  no_messages: ['info', (n) => s(n, 'ticket has', 'tickets have') + ' no text: this file is only the list', 'They come in with subject and customer. Use the full export for the conversations.'],
} satisfies Record<string, [Level, (n: number) => string, string]>;

export type ProblemKind = keyof typeof KINDS;

const ORDER: Level[] = ['lost', 'changed', 'info'];
const clip = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
};

export class Report {
  private readonly seen = new Map<ProblemKind, { count: number; example?: string; done?: string; values?: Map<string, number> }>();

  add(kind: ProblemKind, example?: string, value?: string): void {
    let entry = this.seen.get(kind);
    if (!entry) this.seen.set(kind, (entry = { count: 0, ...(example ? { example: clip(example) } : {}) }));
    entry.count++;
    if (value === undefined) return;
    entry.values ??= new Map();
    if (entry.values.has(value) || entry.values.size < 50) entry.values.set(value, (entry.values.get(value) ?? 0) + 1);
  }

  /** What is done about it, where that depends on the file. */
  explain(kind: ProblemKind, done: string): void {
    const entry = this.seen.get(kind);
    if (entry) entry.done = done;
  }

  count(kind: ProblemKind): number {
    return this.seen.get(kind)?.count ?? 0;
  }

  problems(): Problem[] {
    return [...this.seen].map(([kind, { count, example, done, values }]): Problem => {
      const [level, title, usual] = KINDS[kind];
      return {
        kind, level, count, title: title(count), done: done ?? usual,
        ...(example ? { example } : {}),
        ...(values ? { values: [...values].sort((a, b) => b[1] - a[1]) } : {}),
      };
    }).sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level) || b.count - a.count);
  }
}
