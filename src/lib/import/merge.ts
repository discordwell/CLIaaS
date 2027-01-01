/**
 * The same ticket again, in a later export. Compared is with what the last import brought and not with the desk as
 * it is now: what somebody changed here in the meantime is no news from there. The browser asks this before the
 * button, the stores when they write, and all of them get the same answer.
 */

import type { DeskEvent, EventType } from '../desk/types';
import { hash } from './text';
import type { Article, Decisions, ImportModel, ImportRecord, Message, Person, Problem, Ticket, UndoResult } from './types';

export interface Importer {
  list(): Promise<ImportRecord[]>;
  /** What is here of the records whose ids begin like this: `zd`, `csv-1x2y3z`. */
  known(prefixes: string[]): Promise<Known>;
  write(model: ImportModel, about: About): Promise<ImportRecord>;
  /** `keepWorked`: tickets somebody worked on stay, the others go. */
  undo(name: string, keepWorked?: boolean): Promise<UndoResult>;
}

/** What an import says about itself. */
export interface About {
  from: string;
  by: string;
  files: string[];
  problems: Problem[];
  decisions?: Decisions;
}

type LastChange = Partial<Record<EventType, string>>;

export interface Known {
  /** As the last import brought them. */
  tickets: Ticket[];
  people: Person[];
  /** Id to mark. */
  messages: Record<string, string>;
  articles: Record<string, string>;
  /** Ticket id to the newest change of each kind that somebody made here. */
  worked: Record<string, LastChange>;
}

export const nothingKnown = (): Known => ({ tickets: [], people: [], messages: {}, articles: {}, worked: {} });

export const messageMark = (m: Message): string => hash([m.author, m.type, m.createdAt, m.body].join('\n'));
export const articleMark = (a: Pick<Article, 'title' | 'body'>): string => hash(`${a.title}\n${a.body}`);

/** `zd-123` of 123 begins with `zd`. */
const prefixOf = (r: { id: string; externalId: string }, kind = ''): string => r.id.slice(0, -`${kind}-${r.externalId}`.length);
export const prefixesOf = (m: ImportModel): string[] =>
  [...new Set([...m.tickets.map((t) => prefixOf(t)), ...[...m.customers, ...m.team].map((p) => prefixOf(p, '-user')), ...m.articles.map((a) => prefixOf(a, '-kb'))])];

const FIELDS = ['subject', 'number', 'channel', 'requester'] as const;
/** Fields people change here as well, and the event that says so. */
export const WORKED = { status: 'status', priority: 'priority', assignee: 'assign', tags: 'tags' } as const satisfies Partial<Record<keyof Ticket, EventType>>;
export type WorkedField = keyof typeof WORKED;
const WORKED_FIELDS = Object.keys(WORKED) as WorkedField[];

export const sameTags = (a: string[] = [], b: string[] = []): boolean => a.length === b.length && a.every((t) => b.includes(t));

/** Two ids for one person: another export may know them by name only. */
function samePeople(...lists: Person[][]): (a?: string | null, b?: string | null) => boolean {
  const people = new Map<string, Person>();
  for (const list of lists) for (const p of list) people.set(p.id, p);
  return (a, b) => {
    if ((a ?? null) === (b ?? null)) return true;
    const [p, q] = [a && people.get(a), b && people.get(b)];
    if (!p || !q) return false;
    return p.email && q.email ? p.email === q.email : (p.externalId === p.name || q.externalId === q.name) && p.name === q.name;
  };
}

const said = (t: Ticket): string | undefined => t.said ?? t.status;

function statusMoved(last: Ticket, now: Ticket, decided: Decisions['statuses'] = {}): boolean {
  if (now.status === undefined) return false;
  if (said(now) === said(last)) {
    // The export says what it said before. Closed here for its silence, the ticket stays so until something happens on it.
    if (last.quiet && !now.quiet) return now.updatedAt > last.updatedAt;
    // And what a word means was decided before; only a decision changes it.
    if (now.said && !now.quiet && !(now.said in decided)) return false;
  }
  return last.status !== now.status;
}

export interface Changed {
  now: Ticket;
  /** The last one with the news on it. */
  merged: Ticket;
  /** What is new and is taken. */
  fields: Array<keyof Ticket>;
  /** What is new there but was changed here as well: it stays as it is here. */
  kept: WorkedField[];
  messages: Message[];
  /** Put away here, and then the customer wrote again. */
  reopens: boolean;
}

export interface Comparison {
  added: Ticket[];
  changed: Changed[];
  unchanged: number;
  people: number;
  articles: number;
}

/** `later`: whoever changed a field last is right. For a helpdesk that stays connected and hears of every change made here. */
export function compare(model: ImportModel, known: Known, { decided, later = false }: { decided?: Decisions['statuses']; later?: boolean } = {}): Comparison {
  const last = new Map(known.tickets.map((t) => [t.id, t]));
  const same = samePeople(known.people, model.customers, model.team);
  const mails = new Map<string, Message[]>();
  for (const m of model.messages) {
    if (!last.has(m.ticketId) || known.messages[m.id] === messageMark(m)) continue;
    const list = mails.get(m.ticketId);
    if (list) list.push(m);
    else mails.set(m.ticketId, [m]);
  }
  const result: Comparison = { added: [], changed: [], unchanged: 0, people: 0, articles: 0 };
  for (const now of model.tickets) {
    const before = last.get(now.id);
    if (!before) { result.added.push(now); continue; }
    const news: Array<keyof Ticket> = [...FIELDS, ...WORKED_FIELDS].filter((f) =>
      now[f] !== undefined && (f === 'status' ? statusMoved(before, now, decided) : f === 'tags' ? !sameTags(before.tags, now.tags) : f === 'requester' || f === 'assignee' ? !same(before[f], now[f]) : before[f] !== now[f]));
    if (now.updatedAt > before.updatedAt) news.push('updatedAt');
    const messages = mails.get(now.id) ?? [];
    if (!news.length && !messages.length) { result.unchanged++; continue; }
    const merged: Ticket = { ...before, ...Object.fromEntries(news.map((f) => [f, now[f]])) };
    if (news.includes('status')) Object.assign(merged, { said: now.said, quiet: now.quiet });
    const here = known.worked[now.id] ?? {};
    const kept = WORKED_FIELDS.filter((f) => news.includes(f) && here[WORKED[f]] && (!later || here[WORKED[f]]! > now.updatedAt));
    result.changed.push({
      now, merged, messages, kept, fields: news.filter((f) => !kept.includes(f as WorkedField)),
      reopens: !!here.status && messages.some((m) => m.type === 'reply' && m.author === now.requester && m.createdAt > here.status!),
    });
  }
  const people = new Set(known.people.map((p) => p.id));
  result.people = [...model.customers, ...model.team].filter((p) => !people.has(p.id)).length;
  result.articles = model.articles.filter((a) => known.articles[a.id] !== articleMark(a)).length;
  return result;
}

export const isNews = (c: Comparison): boolean => c.added.length + c.changed.length + c.people + c.articles > 0;

/** What was decided in earlier imports, the newest first; those from the same helpdesk count more. */
export function decidedBefore(imports: ImportRecord[], from?: string): Decisions {
  const all: Required<Decisions> = { tables: {}, statuses: {}, team: {} };
  for (const r of [...imports].sort((a, b) => Number(a.from === from) - Number(b.from === from) || (a.at < b.at ? -1 : 1))) {
    for (const key of ['tables', 'statuses', 'team'] as const) Object.assign(all[key], r.decisions?.[key]);
  }
  return all;
}

export const IMPORT_ACTOR = { kind: 'system', name: 'Import' } as const;

/** Did anybody do something with the ticket? Having it in hand is not enough. */
export const isWork = (e: Pick<DeskEvent, 'type' | 'actor'>): boolean => e.type !== 'claim' && e.type !== 'release' && e.actor.name !== IMPORT_ACTOR.name;

const stamp = (time: number): string => new Date(time).toISOString().slice(0, 19).replace('T', '-').replaceAll(':', '');

/** 2026-12-31-223005-zendesk. Names sort by age, so no two imports share a second. */
export function importName(from: string, at: Date, newest = ''): string {
  let time = at.getTime();
  while (stamp(time) <= newest.slice(0, 17)) time += 1_000;
  return `${stamp(time)}-${from.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '') || 'import'}`;
}
export const isImportName = (name: string): boolean => /^\d{4}-\d{2}-\d{2}-(\d{4}|\d{6})-[a-z0-9-]{1,60}$/.test(name);

/** In the history of a ticket that came in closed although it is not finished in the helpdesk it comes from. */
export const closedQuietly = (t: Ticket, from: string): Pick<DeskEvent, 'type' | 'why'> =>
  ({ type: 'imported', why: `“${t.said ?? 'open'}” in ${from}, but nobody had written for a long time.` });

export const builtOn = ({ name, from, at }: ImportRecord): UndoResult =>
  ({ ok: false, code: 'built_on', error: `A later import from ${from} changed some of these tickets again. Take that one out first.`, later: { name, from, at } });
