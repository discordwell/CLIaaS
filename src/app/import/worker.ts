/** Reads the export beside the page, so that the page stays quick. The model stays here; the page sees a summary. */

import type { Imported } from '@/app/api/import/route';
import type { Source } from '@/lib/import/archive';
import { choose, isOpen, lastWords } from '@/lib/import/choose';
import { compare, nothingKnown, prefixesOf, type Changed, type Comparison, type Known } from '@/lib/import/merge';
import { readExport } from '@/lib/import/read';
import { problemsCsv } from '@/lib/import/report';
import type { Case, Choice, Counts, Decisions, ImportModel, Message, Progress, ReadOptions, ReadResult, Ticket } from '@/lib/import/types';
import { countsOf } from '@/lib/import/types';
import { packed } from '@/lib/import/wire';

export interface PreviewTicket {
  id: string;
  number: string;
  subject: string;
  status: string;
  priority: string;
  requester: string;
  assignee: string | null;
  at: string;
  snippet: string;
  messages: Array<Pick<Message, 'id' | 'type' | 'body' | 'createdAt' | 'attachments'> & { from: string; staff: boolean }>;
  more: number;
}
/** What is new in it against what is on the desk already. */
export interface News { added: number; changed: number; unchanged: number; people: number; articles: number; kept: number; changes: Case[] }
/** `news`: null on the sample desk, and when the desk could not be asked. */
export interface Chosen { counts: Counts; preview: PreviewTicket[]; news: News | null }
export type Summary = Omit<ReadResult, 'model'> & {
  counts: Counts; open: number; oldest: string | null; newest: string | null; sources: string[];
  /** Unfinished tickets on which nobody wrote for that many days. */
  silent: Array<[days: number, tickets: number]>;
};

export type Ask =
  | { type: 'read'; files: Source[]; options: ReadOptions; compare: boolean }
  | { type: 'choose'; choice: Choice }
  | { type: 'cases'; kind: string; upTo: number }
  | { type: 'csv' }
  | { type: 'send'; choice: Choice };
export type Tell =
  | { type: 'progress'; progress: Progress }
  | { type: 'read'; summary: Summary }
  | { type: 'chosen'; chosen: Chosen }
  | { type: 'cases'; kind: string; cases: Case[] }
  | { type: 'csv'; csv: Blob }
  | { type: 'sending'; done: number }
  | { type: 'writing' }
  | { type: 'done'; done: Imported }
  | { type: 'failed'; error: string };

const PREVIEW = 12;
/** Cases shown before somebody asks for more. */
const SHOWN = 50;
const SILENT = [91, 183, 365, 730];
const DAY = 86_400_000;
const STATUS: Record<string, string> = { open: 'Open', pending: 'Waiting for customer', on_hold: 'On hold', solved: 'Solved', closed: 'Closed' };

let result: ReadResult | null = null;
let words = new Map<string, string>();
let statuses: Decisions['statuses'];
let known: { of: string; what: Known } | null = null;
let names: string[] = [];
const tell = (message: Tell): void => postMessage(message);

/** What is on the desk already comes here to be compared; the export does not go there before the button. */
async function ask(model: ImportModel): Promise<void> {
  const of = prefixesOf(model).sort().join(',');
  if (known?.of === of) return;
  known = null;
  if (!of) { known = { of, what: nothingKnown() }; return; }
  const response = await fetch(`/api/import/known?of=${encodeURIComponent(of)}`).catch(() => null);
  if (response?.ok) known = { of, what: (await response.json()) as Known };
}

const many = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

/** "status Open to Solved, 1 new message" */
function changeOf({ now, fields, kept, messages, reopens }: Changed, last: Ticket, called: (id?: string | null) => string): Case {
  const show = (f: keyof Ticket, t: Ticket): string => (f === 'status' ? STATUS[t.status ?? 'open'] : f === 'assignee' || f === 'requester' ? called(t[f]) : f === 'tags' ? (t.tags ?? []).join(', ') || 'none' : String(t[f] ?? 'none'));
  const isNew = messages.filter((m) => !known!.what.messages[m.id]).length;
  const text = [
    ...fields.filter((f) => f !== 'updatedAt' && f !== 'number').map((f) => `${f === 'requester' ? 'customer' : f} ${show(f, last)} to ${show(f, now)}`),
    ...(isNew ? [many(isNew, 'new message')] : []), ...(messages.length > isNew ? [many(messages.length - isNew, 'edited message')] : []), ...(reopens ? ['opens again'] : []),
  ].join(', ') || 'touched there, nothing to see';
  return { ticket: now.number ?? now.externalId, text, ...(kept.length ? { done: `You changed ${kept.join(' and ')} here: that stays.` } : {}) };
}

function newsOf(chosen: ImportModel): { news: News; comparison: Comparison } | null {
  if (!known) return null;
  const { what } = known;
  const comparison = compare(chosen, what, { decided: statuses });
  const last = new Map(what.tickets.map((t) => [t.id, t]));
  const people = new Map([...what.people, ...chosen.customers, ...chosen.team].map((p) => [p.id, p.name]));
  const { added, changed, ...rest } = comparison;
  return {
    comparison,
    news: {
      ...rest, added: added.length, changed: changed.length, kept: changed.filter((c) => c.kept.length).length,
      changes: changed.slice(0, 2_000).map((c) => changeOf(c, last.get(c.now.id)!, (id) => (id ? people.get(id) ?? id : 'nobody'))),
    },
  };
}

function preview({ model }: ReadResult, choice: Choice): Chosen {
  const chosen = choose(model, choice, words);
  const compared = newsOf(chosen);
  // Of a later export only what it brings is worth a look.
  const shown = compared?.comparison.unchanged ? [...compared.comparison.changed.map((c) => c.now), ...compared.comparison.added] : chosen.tickets;
  const team = new Set(chosen.team.map((p) => p.id));
  const called = new Map([...chosen.customers, ...chosen.team].map((p) => [p.id, p.name]));
  // The way the inbox sorts: what moved last comes first, open before the rest.
  const first = [...shown].sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, PREVIEW);
  const threads = new Map(first.map((t) => [t.id, [] as Message[]]));
  for (const m of chosen.messages) threads.get(m.ticketId)?.push(m);
  return {
    counts: countsOf(chosen), news: compared?.news ?? null,
    preview: first.map((t) => {
      const thread = threads.get(t.id)!.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      const last = thread.filter((m) => m.type === 'reply').at(-1);
      return {
        id: t.id, number: t.number ?? t.externalId, subject: t.subject || '(no subject)', status: t.status ?? 'open', priority: t.priority ?? 'normal', requester: (t.requester && called.get(t.requester)) || 'Unknown',
        assignee: (t.assignee && called.get(t.assignee)) || null, at: t.updatedAt, snippet: (last?.body ?? '').replace(/\s+/g, ' ').slice(0, 160),
        messages: thread.slice(0, 8).map((m) => ({
          id: m.id, type: m.type, body: m.body.length > 4_000 ? `${m.body.slice(0, 4_000)}…` : m.body, createdAt: m.createdAt, ...(m.attachments ? { attachments: m.attachments } : {}),
          from: m.author.startsWith('agent:') ? m.author.slice(6) : called.get(m.author) ?? 'Unknown', staff: m.author !== t.requester && (team.has(m.author) || m.author.startsWith('agent:')),
        })),
        more: Math.max(0, thread.length - 8),
      };
    }),
  };
}

async function answer(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new Error(response.status === 401 ? 'You are signed out. Sign in again in another tab, then press Import.' : response.status === 403 ? 'Only an admin of this workspace can import.' : typeof body.error === 'string' ? body.error : 'The server did not take it.');
  return body;
}

/** Kept with the import, so that the next export from there is read the same way. */
function decisions({ tables }: ReadResult, { team }: Choice): Decisions {
  return {
    ...(statuses ? { statuses } : {}), ...(team ? { team } : {}),
    tables: Object.fromEntries(tables.filter((t) => !t.lacks).map(({ key, kind, columns, zone, dayFirst }) => [key, { kind, columns, ...(zone ? { zone } : {}), ...(dayFirst !== undefined ? { dayFirst } : {}) }])),
  };
}

async function send(read: ReadResult, choice: Choice): Promise<void> {
  const upload = crypto.randomUUID();
  let parts = 0;
  tell({ type: 'sending', done: 0 });
  for await (const { blob, done } of packed(choose(read.model, choice, words))) {
    await answer(await fetch(`/api/import/parts/${upload}?part=${parts++}`, { method: 'PUT', body: blob, headers: { 'content-type': 'application/octet-stream' } }));
    tell({ type: 'sending', done });
  }
  tell({ type: 'writing' });
  const body = await answer(await fetch('/api/import', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ upload, parts, from: read.from, files: names, problems: read.problems, decisions: decisions(read, choice) }),
  }));
  known = null;
  tell({ type: 'done', done: body as unknown as Imported });
}

onmessage = async ({ data }: MessageEvent<Ask>) => {
  try {
    if (data.type === 'read') {
      result = null;
      names = data.files.map((f) => f.name).slice(0, 100);
      const read = await readExport(data.files, data.options, (progress) => tell({ type: 'progress', progress }));
      result = read;
      statuses = data.options.statuses;
      words = lastWords(read.model);
      if (data.compare) await ask(read.model);
      const { model, cases, ...rest } = read;
      const unfinished = model.tickets.filter(isOpen).map((t) => words.get(t.id)!);
      let [oldest, newest] = [null as string | null, null as string | null];
      for (const t of model.tickets) {
        if (!oldest || t.createdAt < oldest) oldest = t.createdAt;
        if (!newest || t.updatedAt > newest) newest = t.updatedAt;
      }
      tell({
        type: 'read',
        summary: {
          ...rest, cases: Object.fromEntries(Object.entries(cases).map(([kind, all]) => [kind, all.slice(0, SHOWN)])), counts: countsOf(model), open: unfinished.length, oldest, newest,
          sources: [...new Set(model.tickets.flatMap((t) => t.source ?? []))],
          silent: SILENT.map((days): [number, number] => { const from = new Date(Date.now() - days * DAY).toISOString(); return [days, unfinished.filter((at) => at < from).length]; }),
        },
      });
    } else if (result && data.type === 'choose') {
      tell({ type: 'chosen', chosen: preview(result, data.choice) });
    } else if (result && data.type === 'cases') {
      tell({ type: 'cases', kind: data.kind, cases: (result.cases[data.kind] ?? []).slice(0, data.upTo) });
    } else if (result && data.type === 'csv') {
      tell({ type: 'csv', csv: new Blob([problemsCsv(result.problems, result.cases)], { type: 'text/csv' }) });
    } else if (result && data.type === 'send') {
      await send(result, data.choice);
    }
  } catch (err) {
    tell({ type: 'failed', error: err instanceof Error ? err.message : String(err) });
  }
};
