/**
 * The same ticket again, in a later export. Compared is with what the last import brought and not with the desk as
 * it is now: what somebody changed here in the meantime is no news from there.
 */

import type { DeskEvent, EventType } from '../desk/types';
import type { ImportModel, Message, Person, Ticket } from './types';

export interface Importer {
  list(): Promise<import('./types').ImportRecord[]>;
  write(model: ImportModel, about: About): Promise<import('./types').ImportRecord>;
  /** `keepWorked`: tickets somebody worked on stay, the others go. */
  undo(name: string, keepWorked?: boolean): Promise<import('./types').UndoResult>;
}

/** What an import says about itself. */
export interface About {
  from: string;
  by: string;
  files: string[];
  problems: import('./types').Problem[];
}

const FIELDS = ['subject', 'number', 'channel', 'requester'] as const;
/** Fields people change here as well, and the event that says so. */
export const WORKED = { status: 'status', priority: 'priority', assignee: 'assign', tags: 'tags' } as const satisfies Partial<Record<keyof Ticket, EventType>>;
export type WorkedField = keyof typeof WORKED;
const WORKED_FIELDS = Object.keys(WORKED) as WorkedField[];

export const sameTags = (a: string[] = [], b: string[] = []): boolean => a.length === b.length && a.every((t) => b.includes(t));

/** Two ids for one person: another export may know them by name only. */
export function samePeople(...models: ImportModel[]): (a?: string | null, b?: string | null) => boolean {
  const people = new Map<string, Person>();
  for (const m of models) for (const p of [...m.customers, ...m.team]) people.set(p.id, p);
  return (a, b) => {
    if ((a ?? null) === (b ?? null)) return true;
    const [p, q] = [a && people.get(a), b && people.get(b)];
    if (!p || !q) return false;
    return p.email && q.email ? p.email === q.email : (p.externalId === p.name || q.externalId === q.name) && p.name === q.name;
  };
}

export interface TicketNews {
  merged: Ticket;
  changed: Array<keyof Ticket>;
}

export function ticketNews(last: Ticket, now: Ticket, same: ReturnType<typeof samePeople>): TicketNews {
  const merged: Ticket = { ...last };
  const changed: Array<keyof Ticket> = [];
  const take = <K extends keyof Ticket>(key: K): void => { merged[key] = now[key]; changed.push(key); };
  for (const key of [...FIELDS, ...WORKED_FIELDS]) {
    if (now[key] === undefined) continue;
    if (key === 'tags' ? sameTags(last.tags, now.tags) : key === 'requester' || key === 'assignee' ? same(last[key], now[key]) : last[key] === now[key]) continue;
    take(key);
  }
  if (now.updatedAt > last.updatedAt) take('updatedAt');
  return { merged, changed };
}

/** Of the changed fields, those somebody changed here later than the export knows. They stay as they are here. */
export function keptHere(changed: Array<keyof Ticket>, updatedAt: string, lastChange: Partial<Record<EventType, string>>): Set<WorkedField> {
  return new Set(WORKED_FIELDS.filter((f) => changed.includes(f) && (lastChange[WORKED[f]] ?? '') > updatedAt));
}

export const IMPORT_ACTOR = { kind: 'system', name: 'Import' } as const;

/** Did anybody do something with the ticket? Having it in hand is not enough. */
export const isWork = (e: Pick<DeskEvent, 'type' | 'actor'>): boolean => e.type !== 'claim' && e.type !== 'release' && e.actor.name !== IMPORT_ACTOR.name;

export const messageMark = (m: Message): string => [m.author, m.type, m.createdAt, m.body].join('\n');

/** 2026-12-31-2230-zendesk: names sort by age. */
export function importName(from: string, at: Date, taken: (name: string) => boolean): string {
  const slug = from.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'import';
  const base = `${at.toISOString().slice(0, 16).replace('T', '-').replace(':', '')}-${slug}`;
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    if (!taken(name)) return name;
  }
}
export const isImportName = (name: string): boolean => /^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9-]{1,60}$/.test(name);
