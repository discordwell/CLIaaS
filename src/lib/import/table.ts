/**
 * Spreadsheets: the CSV lists of every helpdesk, and whatever somebody keeps in Excel.
 * What a column means is guessed from its title; whoever imports sees the guess and can change it.
 *
 * Titles: Zendesk https://support.zendesk.com/hc/en-us/articles/4408886165402 (export) and
 * https://developer.zendesk.com/api-reference/ticketing/business-rules/views/ (a view),
 * Freshdesk https://support.freshdesk.com/support/solutions/articles/225158, Intercom
 * https://www.intercom.com/help/en/articles/2046229-export-your-conversation-data, Help Scout
 * https://docs.helpscout.com/article/849-export-reporting-data, Gorgias https://docs.gorgias.com/en-US/export-tickets-404844,
 * Front https://help.front.com/en/articles/2093
 */

import { type Again, type Builder, Intake, type PersonIn } from './builder';
import { hash } from './text';
import type { Field, ReadOptions, Table, TableKind } from './types';

/** Titles in small letters without marks, best first. */
const TITLES: Record<Field, string[]> = {
  id: ['ticket id', 'conversation id', 'conversation api id', 'ticket number', 'ticket no', 'ticket', 'case number', 'case id', 'id', 'number', 'nr', 'no', 'ticketnummer', 'request id', 'key', 'issue key'],
  number: ['conversation no', 'display id'],
  subject: ['subject', 'title', 'summary', 'betreff', 'topic', 'ticket subject', 'raw subject', 'issue', 'asunto', 'objet', 'name of ticket'],
  body: ['description', 'message text', 'message', 'body', 'text', 'content', 'comment', 'extract', 'nachricht', 'beschreibung', 'question', 'details', 'first message', 'message body', 'mensaje', 'preview'],
  status: ['ticket status', 'status', 'state', 'conversation state', 'status category', 'ticket status name', 'estado', 'statut'],
  priority: ['priority', 'priorität', 'prioritaet', 'prioridad', 'urgency', 'severity'],
  requesterName: ['requester', 'requester name', 'customer name', 'full name', 'customer', 'contact name', 'username', 'user name', 'name', 'from name', 'kunde', 'cliente', 'client', 'contact', 'user', 'sender', 'sender name'],
  requesterEmail: ['requester email', 'customer email address', 'customer email', 'email', 'user email', 'contact email', 'email address', 'e mail', 'from', 'contact handle', 'mail', 'sender email', 'from email', 'requester e mail'],
  company: ['company name', 'company', 'organization', 'organisation', 'organization name', 'account name', 'account names', 'firma', 'empresa', 'account'],
  assignee: ['assignee', 'assignee name', 'agent', 'agent name', 'assigned to', 'teammate currently assigned', 'owner', 'zuständig', 'bearbeiter', 'responder'],
  assigneeEmail: ['assignee email', 'agent email'],
  tags: ['tags', 'tag', 'labels', 'conversation tag', 'label', 'etiquetas'],
  createdAt: ['created at', 'created', 'created time', 'created on', 'creation date', 'conversation created at', 'conversation started at', 'requested', 'date created', 'date', 'created date', 'erstellt', 'erstellt am', 'opened', 'opened at', 'segment start date', 'segment start', 'datum', 'fecha', 'signed up', 'first seen'],
  updatedAt: ['updated at', 'updated', 'last update time', 'last modified', 'last updated', 'modified', 'updated on', 'last activity', 'last segment activity', 'geändert', 'updated time', 'last seen'],
  channel: ['channel', 'via', 'source', 'initial channel', 'type of channel', 'kanal'],
  author: ['author', 'comment author', 'message author', 'author name', 'verfasser'],
  authorEmail: ['author email', 'comment author email'],
  messageAt: ['message date', 'comment date', 'sent at', 'message created at', 'comment created at', 'sent'],
  messageId: ['message api id', 'message id', 'comment id'],
  direction: ['direction', 'incoming', 'inbound'],
  private: ['private', 'internal', 'internal note', 'is private', 'public'],
  personId: ['requester id', 'customer id', 'contact id', 'user id', 'external id'],
  phone: ['phone', 'customer phone number', 'phone number', 'mobile', 'telefon', 'work phone'],
  plan: ['plan', 'company plan', 'tier'],
  category: ['category', 'section', 'folder', 'collection'],
};

const LOOKUP = new Map<string, { field: Field; rank: number }>();
for (const [field, titles] of Object.entries(TITLES) as Array<[Field, string[]]>) titles.forEach((t, rank) => { if (!LOOKUP.has(t)) LOOKUP.set(t, { field, rank }); });

const plainTitle = (h: string): string => h.trim().toLowerCase().replace(/[_\-./:#*?]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Is any of these the title of something we know? */
export const known = (headers: string[]): boolean => headers.some((h) => LOOKUP.has(plainTitle(h)));

export function guessColumns(headers: string[]): Array<Field | null> {
  const guesses = headers.map((h) => LOOKUP.get(plainTitle(h)) ?? null);
  const best = new Map<Field, number>();
  guesses.forEach((g, i) => { if (g && (!best.has(g.field) || g.rank < guesses[best.get(g.field)!]!.rank)) best.set(g.field, i); });
  return guesses.map((g, i) => (g && best.get(g.field) === i ? g.field : null));
}

function guessKind(columns: Array<Field | null>, headers: string[]): TableKind {
  const has = (f: Field) => columns.includes(f);
  if (has('subject') && (has('status') || has('requesterEmail') || has('requesterName') || has('priority') || has('createdAt'))) return has('category') && !has('status') && has('body') ? 'articles' : 'tickets';
  if (has('requesterEmail') || (has('requesterName') && has('phone'))) return has('id') && (has('status') || has('body')) ? 'tickets' : 'customers';
  if (has('subject') && has('body') && !headers.some((h) => /ticket|status/i.test(h))) return 'articles';
  return 'tickets';
}

/** Whose list is this? Titles only one product has. */
const SIGNS: Array<{ name: string; source: string; prefix: string; when: RegExp[] }> = [
  { name: 'Zendesk', source: 'zendesk', prefix: 'zd', when: [/^(requester domain|satisfaction score|group stations|summation column|assignee stations|requester wait time in minutes)$/] },
  { name: 'Zendesk', source: 'zendesk', prefix: 'zd', when: [/^(requested|requester updated|assignee updated|ticket form|status category)$/, /^(requester|subject)$/] },
  { name: 'Freshdesk', source: 'freshdesk', prefix: 'fd', when: [/^(created time|last update time|due by time|initial response time|resolution time \(in hrs\)|first response time \(in hrs\))$/, /^ticket id$/] },
  { name: 'Help Scout', source: 'helpscout', prefix: 'hs', when: [/^conversation$/, /^(customer email address|thread count|customer name)$/] },
  { name: 'Intercom', source: 'intercom', prefix: 'ic', when: [/^conversation id$/, /^(conversation started at|conversation state|conversation created at|started by|teammate currently assigned)$/] },
  { name: 'Gorgias', source: 'gorgias', prefix: 'go', when: [/^(initial channel|last used integration name|number of agent messages)$/] },
  { name: 'Front', source: 'front', prefix: 'fr', when: [/^conversation id$/, /^(segment|segment id|contact handle|contact handles during period)$/] },
];

export function productOf(headers: string[]): { name: string; source: string | null; prefix: string } | null {
  const titles = headers.map(plainTitle);
  return SIGNS.find((s) => s.when.every((w) => titles.some((t) => w.test(t)))) ?? null;
}

export const tableKey = (headers: string[]): string => hash(headers.map(plainTitle).join('|'));

/** What a list of this kind cannot do without, as somebody would say it. */
function lacks(kind: TableKind, has: (f: Field) => boolean, known: boolean): string | undefined {
  if (known) return undefined;
  if (kind === 'customers') return has('requesterName') || has('requesterEmail') ? undefined : 'a name or e-mail column';
  if (kind === 'articles') return has('subject') && has('body') ? undefined : 'a title or text column';
  if (has('subject') || has('body') || (has('id') && (has('status') || has('requesterName') || has('requesterEmail')))) return undefined;
  return 'a subject or message column';
}

/** The titles may stand below a line or two about the report. */
export function headerAt(rows: string[][]): number {
  const score = (row: string[]) => row.filter((c) => LOOKUP.has(plainTitle(c))).length;
  let best = 0;
  rows.slice(0, 8).forEach((row, i) => { if (score(row) > score(rows[best])) best = i; });
  return best;
}

export class TableReader {
  readonly table: Table;
  private readonly at: Partial<Record<Field, number>> = {};
  readonly intake: Intake;
  private readonly numbered: boolean;
  readonly name: string;

  constructor(private readonly build: Builder, file: string, headers: string[], options: ReadOptions) {
    const key = tableKey(headers);
    const told = options.tables?.[key];
    const columns = headers.map((_, i) => (told?.columns ? told.columns[i] ?? null : guessColumns(headers)[i]));
    const product = productOf(headers);
    // Help Scout calls the number people see "Conversation #".
    if (product?.prefix === 'hs' && !told?.columns) {
      const seen = headers.findIndex((h) => /^conversation\s*#$/i.test(h.trim()));
      const id = headers.findIndex((h) => /^id$/i.test(h.trim()));
      if (seen >= 0) columns[seen] = id < 0 ? 'id' : 'number';
    }
    columns.forEach((f, i) => { if (f && this.at[f] === undefined) this.at[f] = i; });
    const kind = told?.kind ?? guessKind(columns, headers);
    const missing = lacks(kind, (f) => this.at[f] !== undefined, !!product);
    this.table = { file, key, kind, headers, columns, sample: [], rows: 0, ...(missing ? { lacks: missing } : {}) };
    this.numbered = this.at.id !== undefined;
    this.name = product ? `${product.name} list` : 'Spreadsheet';
    // Two different spreadsheets may both have a ticket 1: what sets them apart is what their columns are called.
    const own = `csv-${hash([this.at.id, this.at.subject, this.at.body].map((i) => (i === undefined ? '' : plainTitle(headers[i]))).join('|')).slice(0, 6)}`;
    this.intake = new Intake(build, product?.prefix ?? own, product?.source ?? null, product?.name ?? 'Spreadsheet', { name: told?.zone ?? options.zone ?? 'UTC', known: false }, told?.dayFirst ?? options.dayFirst);
  }

  row(cells: string[], line: number): void {
    const { table, intake, build } = this;
    const where = `${table.file.split('/').pop()} line ${line}`;
    if (table.lacks) {
      if (table.sample.length < 5) table.sample.push(cells.map((c) => c.slice(0, 200)));
      return;
    }
    if (cells.length > table.headers.length && cells.slice(table.headers.length).some((c) => c.trim())) {
      build.report.add('broken_line', { where, text: `${cells.length} columns instead of ${table.headers.length}: ${cells.join(' | ')}` });
      return;
    }
    if (table.sample.length < 5) table.sample.push(cells.map((c) => (c.length > 200 ? `${c.slice(0, 200)}…` : c)));
    const get = (f: Field): string | undefined => { const i = this.at[f]; return i === undefined ? undefined : (cells[i] ?? '').trim(); };
    const filled = table.columns.filter((f, i) => f && (cells[i] ?? '').trim()).length;
    if (table.kind !== 'tickets' ? !filled : filled < 2) {
      build.report.add('broken_line', { where, text: cells.join(' | ') });
      return;
    }
    table.rows++;

    if (table.kind === 'articles') {
      intake.article({ id: get('id'), title: get('subject'), body: get('body'), ...(get('category') ? { category: [get('category')!] } : {}) });
      return;
    }
    const person: PersonIn = { id: get('personId') || undefined, name: get('requesterName'), email: get('requesterEmail'), phone: get('phone'), company: get('company'), plan: get('plan') };
    if (table.kind === 'customers') {
      intake.person({ ...person, id: person.id || get('id') || undefined, known: true });
      return;
    }

    const requester = person.id || person.name || person.email ? person : null;
    const [assignee, assigneeEmail] = [get('assignee'), get('assigneeEmail')];
    const noOne = !assigneeEmail && (!assignee || /^(-|none|unassigned|no agent|nobody|n\/a)$/i.test(assignee));
    const id = (get('id') ?? '').replace(/^#/, '') || hash([get('subject'), person.email || person.name, get('createdAt')].join('\n'));
    const messages = this.at.messageId !== undefined || this.at.author !== undefined || this.at.messageAt !== undefined;
    const again: Again = messages && build.tickets.has(`${intake.prefix}-${id}`) ? 'newer' : intake.ticket({
      id, number: get('number') || undefined, where, subject: get('subject'), status: get('status'), priority: get('priority'), channel: get('channel'), createdAt: get('createdAt'), updatedAt: get('updatedAt'),
      ...(this.at.requesterName !== undefined || this.at.requesterEmail !== undefined || this.at.personId !== undefined ? { requester } : {}),
      ...(this.at.assignee !== undefined || this.at.assigneeEmail !== undefined ? { assignee: noOne ? null : { name: assignee, email: assigneeEmail } } : {}),
      ...(this.at.tags !== undefined ? { tags: (get('tags') ?? '').split(/[,;|]|\s{2,}/) } : {}),
    });
    const text = get('body');
    if (text === undefined) return;
    const direction = get('direction');
    const ours = direction ? /^(out|sent|false|no|0)/i.test(direction) : false;
    const [author, authorEmail] = [get('author'), get('authorEmail')];
    const secret = get('private');
    const title = plainTitle(table.headers[this.at.private ?? 0]);
    const isPrivate = !!secret && (title === 'public' ? /^(false|no|0|nein)/i.test(secret) : /^(true|yes|1|ja|private|internal)/i.test(secret));
    intake.message({
      id: get('messageId') || undefined, ticket: id, where, text, type: isPrivate ? 'note' : 'reply', createdAt: get('messageAt') || undefined, ...(messages ? {} : { opening: 'always' as const }),
      author: author || authorEmail ? { name: author, email: authorEmail, ...(ours ? { team: true } : {}) } : ours ? { name: assignee || 'Team', team: true } : requester,
    }, messages ? false : again);
  }

  get idless(): boolean { return !this.numbered && this.table.kind === 'tickets'; }
}
