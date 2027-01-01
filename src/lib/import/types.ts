/**
 * An import: what the readers find in an export, before anything is stored.
 *
 * The records are the lines of a desk folder (see desk/file-store.ts), so the
 * file writer stores them as they are. A field that is `undefined` was not in
 * the export; it never overwrites what the desk knows. `null` means empty.
 */

import type { Priority, Status } from '../desk/types';

export interface Ticket {
  id: string;
  /** Its id in the helpdesk it comes from. */
  externalId: string;
  /** What people call it, where that is not the id (Help Scout). */
  number?: string;
  source: string | null;
  channel?: string;
  subject?: string;
  status?: Status;
  /** What the export calls it, where somebody had to decide what that means here. */
  said?: string;
  /** Not finished there, but nobody wrote for so long that it was to come in closed. */
  quiet?: true;
  priority?: Priority;
  assignee?: string | null;
  requester?: string;
  tags?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Attachment {
  name: string;
  url?: string;
  size?: number;
  type?: string;
}

export interface Message {
  id: string;
  ticketId: string;
  /** Id of a person, or `agent:Name` for software. */
  author: string;
  body: string;
  type: 'reply' | 'note' | 'system';
  createdAt: string;
  attachments?: Attachment[];
}

export interface Person {
  id: string;
  externalId: string;
  source: string | null;
  name: string;
  email?: string;
  phone?: string;
  orgId?: string;
  plan?: string;
}

export interface Organization {
  id: string;
  externalId: string;
  source: string | null;
  name: string;
  domains?: string[];
}

export interface Article {
  id: string;
  externalId: string;
  source: string | null;
  title: string;
  body: string;
  categoryPath?: string[];
}

export interface ImportModel {
  tickets: Ticket[];
  messages: Message[];
  customers: Person[];
  team: Person[];
  organizations: Organization[];
  articles: Article[];
}

export type ModelKind = keyof ImportModel;
export const MODEL_KINDS: readonly ModelKind[] = ['organizations', 'team', 'customers', 'articles', 'tickets', 'messages'];

export const emptyModel = (): ImportModel => ({ tickets: [], messages: [], customers: [], team: [], organizations: [], articles: [] });

export type Counts = Record<ModelKind, number>;
export const countsOf = (m: ImportModel): Counts =>
  ({ tickets: m.tickets.length, messages: m.messages.length, customers: m.customers.length, team: m.team.length, organizations: m.organizations.length, articles: m.articles.length });

/** `lost`: something of the export does not come in. `changed`: it comes in, but not as it stands there. */
export type Level = 'lost' | 'changed' | 'info';

/** One of the many: where it stands, in which ticket, what was seen, and what is done where that is not the same for all. */
export interface Case {
  where?: string;
  ticket?: string;
  text?: string;
  done?: string;
}

export interface Problem {
  kind: string;
  level: Level;
  count: number;
  /** "12 lines could not be read" */
  title: string;
  /** What is done about it. */
  done: string;
  /** Every distinct value with its count, where that helps (unknown statuses). */
  values?: Array<[string, number]>;
}

export const FIELDS = [
  'id', 'number', 'subject', 'body', 'status', 'priority', 'requesterName', 'requesterEmail', 'company', 'assignee', 'assigneeEmail', 'tags', 'createdAt', 'updatedAt',
  'channel', 'author', 'authorEmail', 'messageAt', 'messageId', 'direction', 'private', 'personId', 'phone', 'plan', 'category',
] as const;
export type Field = (typeof FIELDS)[number];

export type TableKind = 'tickets' | 'customers' | 'articles';

/** A spreadsheet: what each column was taken for. Whoever imports can change it. */
export interface Table {
  file: string;
  /** The same for every list with these titles: what was chosen for one holds for the next. */
  key: string;
  kind: TableKind;
  /** Set when dates carry no time zone: the one they are read in. */
  zone?: string;
  /** Set when 03/04 can be both: how it is read. */
  dayFirst?: boolean;
  /** The list has nothing a ticket, a customer or an article could be made of: this is missing. */
  lacks?: string;
  headers: string[];
  columns: Array<Field | null>;
  /** The first rows, to recognise the columns by. */
  sample: string[][];
  rows: number;
}

export interface SeenFile {
  name: string;
  /** "Zendesk tickets", "Spreadsheet", "Not an export" */
  what: string;
  records: number;
  encoding?: string;
}

/** Somebody who may be a teammate, and why we think so. */
export interface Teammate {
  id: string;
  name: string;
  email?: string;
  team: boolean;
  why: string;
}

export interface TableChoice {
  kind?: TableKind;
  columns?: Array<Field | null>;
  zone?: string;
  dayFirst?: boolean;
}

/** What a person decided about an export. Kept with the import, and the next one from there begins with it. */
export interface Decisions {
  /** By `Table.key`. */
  tables?: Record<string, TableChoice>;
  /** What to make of a status this program does not know. */
  statuses?: Record<string, Status>;
  /** Person id: is a teammate (true) or a customer (false), against the guess. */
  team?: Record<string, boolean>;
}

export interface ReadOptions extends Omit<Decisions, 'team'> {
  /** Time zone of dates that carry none, where nothing is said for the table. */
  zone?: string;
  /** Is 03/04 the third of April? Asked only where the dates themselves leave it open. */
  dayFirst?: boolean;
}

export interface Progress {
  /** 0 to 1. */
  done: number;
  file: string;
  tickets: number;
  messages: number;
}

export interface ReadResult {
  model: ImportModel;
  /** Where it comes from, the largest part first: "Zendesk", "Freshdesk and Help Scout". */
  from: string;
  /** Why there is nothing to take in. */
  nothing?: string;
  files: SeenFile[];
  tables: Table[];
  people: Teammate[];
  problems: Problem[];
  /** One by one, by `Problem.kind`. */
  cases: Record<string, Case[]>;
}

export interface Choice {
  onlyOpen?: boolean;
  /** ISO date: tickets that moved since then. */
  since?: string;
  /** ISO date: unfinished tickets on which nobody wrote since then come in closed. */
  quiet?: string;
  team?: Decisions['team'];
}

/** An import that took place. */
export interface ImportRecord {
  name: string;
  from: string;
  at: string;
  by: string;
  files: string[];
  /** New tickets, changed ones, and those that were here already as they are. */
  added: number;
  updated: number;
  unchanged: number;
  counts: Counts;
  problems: Problem[];
  decisions?: Decisions;
  tookMs?: number;
}

export type UndoResult =
  | { ok: true; tickets: number; kept: string[] }
  | { ok: false; code: 'not_found' | 'worked_on' | 'built_on'; error: string; tickets?: string[]; /** The one that has to go first. */ later?: Pick<ImportRecord, 'name' | 'from' | 'at'> };
