/**
 * A desk in plain files.
 *
 * Tickets, messages, customers and articles are read from export folders and
 * are never rewritten. Everything that happens afterwards is one line in
 * `desk.jsonl`. Several processes (web, CLI, MCP servers) share a desk: each
 * reads the lines it has not seen, and a lock lets one of them write at a time.
 */

import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmdirSync, statSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { calledNow, isNoName } from './customers';
import { applyChange, summarize, type TicketState } from './fold';
import { FILES, liveClaim, newId, planReceived, unpack } from './plan';
import { dataDir } from './paths';
import { searchable } from './searchable';
import { HOUSE_RULES } from './types';
import type {
  ActResult, Activity, Actor, Article, Brought, Change, Changes, DeskMessage, DeskRow, DeskStore, DeskThread, NewTicket, Policy, Priority, Requester, Status,
} from './types';
import { DEFAULT_FIRST_RESPONSE_TARGET_MINUTES } from '../sla-targets';
import type { Rule } from '../automation/engine';

export const DEFAULT_POLICY = {
  mode: 'propose', minConfidence: 0.9, replyWithin: DEFAULT_FIRST_RESPONSE_TARGET_MINUTES as Record<Priority, number>,
} satisfies Policy;

/** The messages of one ticket go to another one, and it is gone from the desk until somebody takes the two apart again. */
interface Merge { id: string; at: string; into: string; from: string; actor: Actor }

type LogLine = (Change & { create?: DeskRow }) | { merge: Merge } | { unmerge: string } | { policy: Policy } | { article: Article } | { articleGone: string } | { rule: Rule } | { ruleGone: string };

export interface FileDesk {
  /** Folders with tickets.jsonl and the rest. Read only. */
  base: string[];
  /** Changes land here. */
  log: string;
  /** Changes that belong to the base (the sample desk has a history). */
  seedLog?: string;
  /** Moves every date of the base: the sample desk always happens today. */
  shiftMs?: number;
  /** The log may not grow beyond this. */
  maxBytes?: number;
}

export class DeskFull extends Error {}

interface RawTicket {
  id: string; externalId?: string; number?: string; subject?: string; status?: string; priority?: string;
  assignee?: string | null; requester?: string; tags?: string[]; source?: string | null; channel?: string;
  createdAt?: string; updatedAt?: string; mergedIntoTicketId?: string;
}
interface RawMessage { id: string; ticketId: string; author?: string; body?: string; type?: string; createdAt?: string; approvedBy?: string; attachments?: DeskMessage['attachments'] }
interface RawPerson { id: string; externalId?: string; name?: string; email?: string; phone?: string; orgId?: string; plan?: string }
interface RawOrg { id: string; externalId?: string; name?: string }
interface RawArticle { id: string; title?: string; body?: string; categoryPath?: string[]; status?: string; visibility?: Article['visibility']; updatedAt?: string }

const DATE_KEYS = new Set(['createdAt', 'updatedAt', 'at', 'until', 'decidedAt']);

export function readLines<T>(path: string, shiftMs = 0): T[] {
  if (!existsSync(path)) return [];
  const reviver = shiftMs
    ? (key: string, value: unknown) =>
        (DATE_KEYS.has(key) && typeof value === 'string' ? new Date(Date.parse(value) + shiftMs).toISOString() : value)
    : undefined;
  const items: T[] = [];
  for (const line of readFileSync(path, 'utf-8').split('\n')) {
    if (!line.trim()) continue;
    try {
      items.push(JSON.parse(line, reviver) as T);
    } catch {
      // One broken line must not hide the other tickets.
    }
  }
  return items;
}

const BASE_FILES = ['tickets.jsonl', 'messages.jsonl', 'customers.jsonl', 'organizations.jsonl', 'kb_articles.jsonl', 'team.jsonl', 'rules.jsonl', 'house-rules.md'];

const requesterKey = (r: Requester): string => r.email?.toLowerCase() ?? r.id ?? r.name;

/** When the import in this folder took place. */
const importDate = (dir: string): string | undefined => {
  try {
    const { name, at } = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf-8')) as { name?: string; at?: string };
    return name ? at : undefined;
  } catch {
    return undefined;
  }
};

const stamp = (path: string): string => {
  try {
    const s = statSync(path);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return '-';
  }
};

/** The desk of this machine: the data folder, what was imported into it, and exports lying in ./exports. */
export function localDesk(dir?: string): FileDesk {
  const home = dir ?? dataDir();
  const base = [home];
  const subfolders = (root: string) => {
    try {
      return readdirSync(root).map((name) => join(root, name)).filter((p) => existsSync(join(p, 'tickets.jsonl')));
    } catch {
      return [];
    }
  };
  // The newest import first: it knows best what became of a ticket. Their names begin with the date.
  base.push(...subfolders(join(home, 'imports')).sort().reverse());
  if (!dir) base.push('./exports', ...subfolders('./exports'));
  return { base: base.filter((p) => existsSync(join(p, 'tickets.jsonl')) || existsSync(join(p, 'house-rules.md'))), log: join(home, 'desk.jsonl') };
}

export function withLock<T>(target: string, run: () => T): T {
  const lock = `${target}.lock`;
  mkdirSync(dirname(target), { recursive: true });
  const giveUp = Date.now() + 5_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      const age = (() => { try { return Date.now() - statSync(lock).mtimeMs; } catch { return 0; } })();
      if (age > 4_000) {
        // Its owner died: writing takes milliseconds.
        try { rmdirSync(lock); } catch { /* somebody else cleaned up */ }
        continue;
      }
      if (Date.now() > giveUp) throw new Error(`The desk is locked: ${lock}`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4);
    }
  }
  try {
    return run();
  } finally {
    try { rmdirSync(lock); } catch { /* taken away as stale */ }
  }
}

export class FileStore implements DeskStore {
  readonly kind = 'files' as const;

  private tickets = new Map<string, TicketState>();
  private byNumber = new Map<string, string>();
  private byRequester = new Map<string, string[]>();
  private team = new Map<string, Actor>();
  private kb = new Map<string, Article>();
  private ruleBook = new Map<string, Rule>();
  private currentPolicy: Policy = DEFAULT_POLICY;
  private baseStamp = '';
  private logOffset = 0;
  private logRest = '';
  /** Ticket of every applied line, in order: the feed for `changes`. */
  private feed: string[] = [];
  private merges = new Map<string, Merge & { gone: TicketState; messageIds: string[]; tags: string[]; undone: boolean }>();
  private refusedChanges = new Set<string>();
  private epoch = '';
  requesters: Requester[] = [];
  /** By id and by address. */
  private knownRequesters = new Map<string, Requester>();
  /** By address and by name. */
  private knownTeammates = new Map<string, { actor: Actor; address?: string }>();

  constructor(private readonly locate: () => FileDesk) {}

  // ---- reading ----

  private refresh(): FileDesk {
    const desk = this.locate();
    const baseStamp = desk.base.flatMap((dir) => BASE_FILES.map((f) => stamp(join(dir, f)))).join('|') + desk.base.join('|');
    let size = 0;
    try { size = statSync(desk.log).size; } catch { /* nothing happened yet */ }
    if (baseStamp !== this.baseStamp || size < this.logOffset) this.loadBase(desk, baseStamp);
    if (size > this.logOffset) this.readLog(desk.log, size);
    return desk;
  }

  private loadBase(desk: FileDesk, baseStamp: string): void {
    this.tickets.clear();
    this.byNumber.clear();
    this.byRequester.clear();
    this.team.clear();
    this.kb.clear();
    this.ruleBook.clear();
    this.requesters = [];
    this.knownRequesters.clear();
    this.knownTeammates.clear();
    this.currentPolicy = DEFAULT_POLICY;
    this.feed = [];
    this.merges.clear();
    this.logOffset = 0;
    this.logRest = '';
    this.baseStamp = baseStamp;
    this.epoch = newId().slice(0, 8);
    for (const dir of desk.base) this.loadFolder(dir, desk.shiftMs ?? 0);
    for (const state of this.tickets.values()) summarize(state);
    if (desk.seedLog) for (const line of readLines<LogLine>(desk.seedLog, desk.shiftMs)) this.apply(line);
  }

  /** Several exports know the same person: one address is one customer, called as in the first import, which is the last to be read. */
  private oneRequester(next: Requester): Requester {
    const address = next.email?.toLowerCase();
    const known = this.knownRequesters.get(next.id!) ?? (address ? this.knownRequesters.get(address) : undefined);
    if (!known) this.requesters.push(next);
    else if (known.id !== next.id) Object.assign(known, { ...known, ...next });
    const person = known ?? next;
    for (const key of [next.id!, address]) if (key && !this.knownRequesters.has(key)) this.knownRequesters.set(key, person);
    return person;
  }

  /** The same for who works here; a list knows them by name only. */
  private oneTeammate(p: RawPerson): Actor {
    const name = p.name || p.email || p.id;
    const address = p.email?.toLowerCase();
    const called = this.knownTeammates.get(name);
    const known = (address && this.knownTeammates.get(address)) || (called && (!address || !called.address) ? called : undefined);
    const person = known ?? { actor: { kind: 'person', name, id: p.id } satisfies Actor };
    if (known) Object.assign(known.actor, { name, id: p.id });
    else this.team.set(p.id, person.actor);
    person.address ??= address;
    for (const key of [address, name]) if (key) this.knownTeammates.set(key, person);
    return person.actor;
  }

  /** What an earlier folder brought already is skipped, whole tickets with their messages. */
  private loadFolder(dir: string, shiftMs: number): void {
    const mine = new Set<string>();
    const orgs = new Map<string, string>();
    for (const o of readLines<RawOrg>(join(dir, 'organizations.jsonl'))) {
      if (!o.name) continue;
      orgs.set(o.id, o.name);
      if (o.externalId) orgs.set(o.externalId, o.name);
    }
    const importedAt = importDate(dir);
    const team = new Map<string, Actor>();
    for (const p of readLines<RawPerson>(join(dir, 'team.jsonl'))) {
      const actor = this.oneTeammate(p);
      for (const key of [p.id, p.externalId, p.email]) if (key) team.set(key, actor);
    }
    const customers = new Map<string, Requester>();
    for (const c of readLines<RawPerson>(join(dir, 'customers.jsonl'))) {
      const requester: Requester = {
        id: c.id, name: c.name?.trim() || c.email || c.id,
        ...(c.email ? { email: c.email } : {}),
        ...(c.phone ? { phone: c.phone } : {}),
        ...(c.orgId && orgs.get(c.orgId) ? { company: orgs.get(c.orgId) } : {}),
        ...(c.plan ? { plan: c.plan } : {}),
      };
      const person = this.oneRequester(requester);
      for (const key of [c.id, c.externalId, c.email]) if (key) customers.set(key, person);
    }
    for (const a of readLines<RawArticle>(join(dir, 'kb_articles.jsonl'))) {
      if (this.kb.has(a.id)) continue;
      this.kb.set(a.id, {
        id: a.id, title: a.title ?? '', body: a.body ?? '', category: a.categoryPath?.join(' / ') ?? '',
        visibility: a.visibility ?? (a.status === 'draft' ? 'draft' : 'public'), ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
      });
    }
    for (const r of readLines<Rule>(join(dir, 'rules.jsonl'))) this.ruleBook.set(r.id, r);
    const rules = join(dir, 'house-rules.md');
    if (existsSync(rules)) this.kb.set('house-rules', { id: 'house-rules', title: HOUSE_RULES, body: readFileSync(rules, 'utf-8').trim(), category: HOUSE_RULES, visibility: 'internal' });

    const assignees = new Set<string>();
    const requesterOf = new Map<string, string>();
    for (const t of readLines<RawTicket>(join(dir, 'tickets.jsonl'), shiftMs)) {
      if (!t.id || t.mergedIntoTicketId) continue;
      const newer = this.tickets.get(t.id);
      if (newer) {
        // It came with an earlier import first.
        if (importedAt && newer.row.importedAt) newer.row.importedAt = importedAt;
        continue;
      }
      mine.add(t.id);
      const createdAt = t.createdAt ?? new Date(0).toISOString();
      const ref = t.requester ?? '';
      requesterOf.set(t.id, ref);
      if (t.assignee) assignees.add(t.assignee);
      const known = t.assignee ? team.get(t.assignee) : undefined;
      const assignee: Actor | null = t.assignee
        ? known ?? { kind: 'person', name: customers.get(t.assignee)?.name ?? t.assignee, id: t.assignee }
        : null;
      if (assignee && !known) this.team.set(assignee.id ?? assignee.name, assignee);
      const requester = customers.get(ref) ?? { name: ref || 'Unknown', ...(ref.includes('@') ? { email: ref } : {}) };
      const row: DeskRow = {
        id: t.id, number: t.number || t.externalId || t.id, ...(t.number && t.externalId ? { externalId: t.externalId } : {}), subject: t.subject || '(no subject)',
        status: (t.status as Status) ?? 'open', priority: (t.priority as Priority) ?? 'normal',
        assignee, requester, tags: t.tags ?? [], source: t.source ?? null, channel: t.channel ?? 'email',
        createdAt, updatedAt: t.updatedAt ?? createdAt, ...(importedAt ? { importedAt } : {}),
        lastAt: createdAt, lastFrom: null, waitingSince: createdAt, snippet: '', messages: 0, proposal: null, claim: null, handoff: null, outgoing: null,
      };
      this.add({ row, messages: [], events: [], proposals: [] });
    }

    for (const m of readLines<RawMessage>(join(dir, 'messages.jsonl'), shiftMs)) {
      const state = mine.has(m.ticketId) ? this.tickets.get(m.ticketId) : undefined;
      if (!state) continue;
      const author = m.author ?? '';
      const from: Actor =
        m.type === 'system' ? { kind: 'system', name: 'System' }
          : author.startsWith('agent:') ? { kind: 'agent', name: author.slice(6) }
            : author && author === requesterOf.get(m.ticketId) ? { kind: 'customer', name: state.row.requester.name, id: state.row.requester.id }
              : team.get(author)
                ?? (customers.has(author) && !assignees.has(author)
                  ? { kind: 'customer', name: customers.get(author)!.name, id: customers.get(author)!.id }
                  : { kind: 'person', name: customers.get(author)?.name ?? (author || 'Unknown'), id: author });
      state.messages.push({
        id: m.id, ticketId: m.ticketId, at: m.createdAt ?? state.row.createdAt, from,
        kind: m.type === 'note' || m.type === 'system' ? m.type : 'reply', body: m.body ?? '',
        ...(m.approvedBy ? { approvedBy: m.approvedBy } : {}),
        ...(m.attachments?.length ? { attachments: m.attachments } : {}),
      });
    }
    for (const id of mine) this.tickets.get(id)!.messages.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  private add(state: TicketState): void {
    const { row } = state;
    this.tickets.set(row.id, state);
    if (!this.byNumber.has(row.number)) this.byNumber.set(row.number, row.id);
    const key = requesterKey(row.requester);
    const list = this.byRequester.get(key);
    if (list) list.push(row.id);
    else this.byRequester.set(key, [row.id]);
  }

  /** Its number stays taken: it may come back. */
  private remove({ row }: TicketState): void {
    this.tickets.delete(row.id);
    const key = requesterKey(row.requester);
    const left = this.byRequester.get(key)?.filter((id) => id !== row.id);
    if (left?.length) this.byRequester.set(key, left);
    else this.byRequester.delete(key);
  }

  private applyMerge(merge: Merge): void {
    const into = this.tickets.get(merge.into);
    const gone = this.tickets.get(merge.from);
    if (!into || !gone || into === gone) return;
    this.remove(gone);
    const { row } = into;
    const tags = gone.row.tags.filter((t) => !row.tags.includes(t));
    this.merges.set(merge.id, { ...merge, gone, tags, messageIds: gone.messages.map((m) => m.id), undone: false });
    into.messages = [...into.messages, ...gone.messages.map((m) => ({ ...m, ticketId: row.id }))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    into.events.push({ id: merge.id, ticketId: row.id, at: merge.at, actor: merge.actor, type: 'merge', to: `#${gone.row.number} ${gone.row.subject}` });
    row.tags = [...row.tags, ...tags];
    row.updatedAt = merge.at;
    summarize(into);
    this.feed.push(row.id, gone.row.id);
  }

  private applyUnmerge(id: string): void {
    const merge = this.merges.get(id);
    const into = merge && this.tickets.get(merge.into);
    if (!merge || !into || merge.undone) return;
    merge.undone = true;
    const moved = new Set(merge.messageIds);
    into.messages = into.messages.filter((m) => !moved.has(m.id));
    into.events = into.events.filter((e) => e.id !== id);
    into.row.tags = into.row.tags.filter((t) => !merge.tags.includes(t));
    summarize(into);
    this.add(merge.gone);
    this.feed.push(into.row.id, merge.gone.row.id);
  }

  private readLog(path: string, size: number): void {
    const fd = openSync(path, 'r');
    const chunk = Buffer.alloc(size - this.logOffset);
    try {
      readSync(fd, chunk, 0, chunk.length, this.logOffset);
    } finally {
      closeSync(fd);
    }
    // Only whole lines count; a line that is still being written is read next time.
    const end = chunk.lastIndexOf(10);
    if (end < 0) return;
    this.logOffset += end + 1;
    for (const line of chunk.subarray(0, end).toString('utf-8').split('\n')) {
      if (!line.trim()) continue;
      try {
        this.apply(JSON.parse(line) as LogLine);
      } catch {
        // A broken line loses that one change, not the desk.
      }
    }
  }

  private apply(line: LogLine): void {
    if ('policy' in line) {
      // A program that knows only some of the fields leaves the others as they are.
      this.currentPolicy = { ...this.currentPolicy, ...line.policy };
      return;
    }
    if ('article' in line) return void this.kb.set(line.article.id, line.article);
    if ('articleGone' in line) return void this.kb.delete(line.articleGone);
    if ('rule' in line) return void this.ruleBook.set(line.rule.id, line.rule);
    if ('ruleGone' in line) return void this.ruleBook.delete(line.ruleGone);
    if ('merge' in line) return this.applyMerge(line.merge);
    if ('unmerge' in line) return this.applyUnmerge(line.unmerge);
    if (!('ticketId' in line)) return;
    if (line.create && !this.tickets.has(line.ticketId)) {
      this.add({ row: { ...line.create }, messages: [], events: [], proposals: [] });
      this.nameCustomer(line.create.requester);
    }
    const state = this.tickets.get(line.ticketId);
    if (!state) return;
    if (applyChange(state, line)) this.feed.push(line.ticketId);
    else this.refusedChanges.add(line.id);
    if (line.patch?.customerName) this.nameCustomer({ ...state.row.requester, name: line.patch.customerName });
  }

  /** Somebody who was only an address so far has said their name. */
  private nameCustomer({ name, id, email }: Requester): void {
    if (isNoName(name) || !(id || email)) return;
    for (const ticket of this.byRequester.get(requesterKey({ name, id, email })) ?? []) {
      const state = this.tickets.get(ticket)!;
      const before = state.row.requester.name;
      if (!isNoName(before)) continue;
      state.row.requester = { ...state.row.requester, name };
      state.messages = state.messages.map((m) => (m.from.kind === 'customer' && m.from.name === before ? { ...m, from: { ...m.from, name } } : m));
      this.feed.push(ticket);
    }
    const known = this.knownRequesters.get(id ?? '') ?? this.knownRequesters.get(email?.toLowerCase() ?? '');
    if (known && isNoName(known.name)) known.name = name;
  }

  private show(row: DeskRow, now = new Date()): DeskRow {
    return { ...row, claim: liveClaim(row.claim, now) };
  }

  private find(ref: string): TicketState | undefined {
    const key = ref.trim().replace(/^#/, '');
    return this.tickets.get(key) ?? this.tickets.get(this.byNumber.get(key) ?? '');
  }

  private view(state: TicketState): DeskThread {
    const { row } = state;
    const key = requesterKey(row.requester);
    const others = (this.byRequester.get(key) ?? [])
      .filter((id) => id !== row.id)
      .map((id) => this.tickets.get(id)!.row)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 20)
      .map(({ id, number, subject, status, createdAt }) => ({ id, number, subject, status, createdAt }));
    return { ticket: this.show(row), messages: [...state.messages], events: [...state.events], proposals: [...state.proposals], others };
  }

  async rows(): Promise<DeskRow[]> {
    this.refresh();
    const now = new Date();
    return [...this.tickets.values()].map((s) => this.show(s.row, now));
  }

  async thread(ref: string): Promise<DeskThread | null> {
    this.refresh();
    const state = this.find(ref);
    return state ? this.view(state) : null;
  }

  async search(words: string[]): Promise<DeskRow[]> {
    this.refresh();
    if (!words.length) return [];
    const now = new Date();
    return [...this.tickets.values()]
      .filter(({ row, messages }) => {
        const { name, email, company } = row.requester;
        const text = searchable([row.number, row.subject, name, email, company, ...row.tags, ...messages.map((m) => m.body)].join('\n'));
        return words.every((w) => text.includes(w));
      })
      .map((s) => this.show(s.row, now))
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
      .slice(0, 200);
  }

  /** Every message, or those of one ticket. For the older readers of the store. */
  async messages(ref?: string): Promise<DeskMessage[]> {
    this.refresh();
    if (ref) return [...(this.find(ref)?.messages ?? [])];
    return [...this.tickets.values()].flatMap((s) => s.messages);
  }

  async people(): Promise<Actor[]> {
    this.refresh();
    return [...this.team.values()];
  }

  async articles(): Promise<Article[]> {
    return (await this.library()).filter((a) => a.visibility !== 'draft');
  }

  async library(): Promise<Article[]> {
    this.refresh();
    return [...this.kb.values()].map((a) => (a.category === HOUSE_RULES && a.visibility !== 'draft' ? { ...a, visibility: 'internal' } : a));
  }

  async rules(): Promise<Rule[]> {
    this.refresh();
    return [...this.ruleBook.values()];
  }

  async customers(): Promise<Requester[]> {
    this.refresh();
    const known = new Set(this.requesters.map(requesterKey));
    // Whoever first wrote here has a ticket, but no line in customers.jsonl.
    const others = [...this.byRequester].filter(([key]) => !known.has(key)).map(([, ids]) => this.tickets.get(ids[0])!.row.requester);
    return [...this.requesters, ...others];
  }

  async activity(since: Date): Promise<Activity> {
    this.refresh();
    const from = since.toISOString();
    const states = [...this.tickets.values()];
    return {
      messages: states.filter((s) => s.messages.some((m) => m.at >= from))
        .flatMap((s) => s.messages.map(({ ticketId, at, from: by, kind, approvedBy }) => ({ ticketId, at, from: by, kind, approvedBy }))),
      events: states.flatMap((s) => s.events.filter((e) => e.at >= from)),
      proposals: states.flatMap((s) => s.proposals.filter((p) => p.at >= from || (p.decidedAt ?? '') >= from)),
    };
  }

  async policy(): Promise<Policy> {
    this.refresh();
    return this.currentPolicy;
  }

  async changes(cursor: string | null): Promise<Changes> {
    this.refresh();
    const here = `${this.epoch}:${this.feed.length}`;
    if (!cursor) return { cursor: here, rows: [] };
    const [epoch, seen] = cursor.split(':');
    if (epoch !== this.epoch) return { cursor: here, rows: [], reset: true };
    const now = new Date();
    const ids = [...new Set(this.feed.slice(Number(seen) || 0))];
    const gone = ids.filter((id) => !this.tickets.has(id));
    return { cursor: here, rows: ids.flatMap((id) => this.tickets.get(id)?.row ?? []).map((row) => this.show(row, now)), ...(gone.length ? { gone } : {}) };
  }

  // ---- writing ----

  private write(desk: FileDesk, line: LogLine): void {
    const text = `${JSON.stringify(line)}\n`;
    if (desk.maxBytes && this.logOffset + text.length > desk.maxBytes) throw new DeskFull('This sample desk is full. Start a new one.');
    appendFileSync(desk.log, text, 'utf-8');
    this.refresh();
  }

  async transact(ref: string, plan: (thread: DeskThread) => Change | ActResult): Promise<ActResult | { change: Change; thread: DeskThread }> {
    return withLock(this.locate().log, () => {
      const desk = this.refresh();
      const state = this.find(ref);
      if (!state) return { ok: false, code: 'not_found', error: `There is no ticket ${ref}.` } as ActResult;
      const planned = plan(this.view(state));
      if ('ok' in planned) return planned;
      this.write(desk, planned);
      if (this.refusedChanges.delete(planned.id)) {
        return { ok: false, code: 'conflict', error: 'Somebody was quicker.' } as ActResult;
      }
      return { change: planned, thread: this.view(state) };
    });
  }

  async create(input: NewTicket, actor: Actor, at: Date): Promise<DeskThread> {
    const { brought } = input;
    const { more, bytes } = unpack(brought);
    await this.keep(bytes);
    return withLock(this.locate().log, () => {
      const desk = this.refresh();
      const before = brought && this.tickets.get(brought.id);
      if (before) return this.view(before);
      const iso = at.toISOString();
      const highest = [...this.byNumber.keys()].reduce((max, n) => (/^\d{1,12}$/.test(n) ? Math.max(max, Number(n)) : max), 1000);
      const { id: knownId, email, phone } = input.requester;
      const [earlier] = email ? this.byRequester.get(email.toLowerCase()) ?? [] : [];
      const known = this.knownRequesters.get(knownId ?? email?.toLowerCase() ?? '') ?? (earlier ? this.tickets.get(earlier)!.row.requester : undefined);
      const name = calledNow(known?.name, input.requester.name) ?? email ?? 'Unknown';
      const requester: Requester = { ...(phone ? { phone } : {}), ...(known ?? (email ? { email } : {})), name };
      const id = brought?.id ?? newId();
      const message: DeskMessage = {
        id: brought?.id ?? newId(), ticketId: id, at: iso, kind: 'reply', body: input.body.trim(),
        from: { kind: 'customer', name: requester.name, ...(requester.id ? { id: requester.id } : {}) }, ...more,
      };
      const row: DeskRow = {
        id, number: String(highest + 1), subject: input.subject.trim(), status: 'open', priority: input.priority ?? 'normal',
        assignee: input.assignee ?? null, requester, tags: input.tags ?? [], source: null, channel: input.channel ?? 'form',
        createdAt: iso, updatedAt: iso, lastAt: iso, lastFrom: 'customer', waitingSince: iso, snippet: '', messages: 0,
        proposal: null, claim: null, handoff: null, outgoing: null,
      };
      this.write(desk, {
        id: newId(), ticketId: id, at: iso, create: row, message,
        events: [{ id: newId(), ticketId: id, at: iso, actor, type: 'created', messageId: message.id }],
      });
      return this.view(this.tickets.get(id)!);
    });
  }

  async receive(ref: string, body: string, at: Date, brought?: Brought): Promise<DeskThread | null> {
    await this.keep(unpack(brought).bytes);
    const done = await this.transact(ref, (thread) => planReceived(thread, body, at, brought));
    return 'thread' in done ? done.thread : done.ok ? this.thread(ref) : null;
  }

  private folder(): string {
    return join(dirname(this.locate().log), 'files');
  }

  async keep(files: Array<{ id: string; bytes: Buffer }>): Promise<void> {
    if (!files.length) return;
    mkdirSync(this.folder(), { recursive: true });
    for (const { id, bytes } of files) writeFileSync(join(this.folder(), id), bytes, { mode: 0o600 });
  }

  async file(id: string): Promise<{ name: string; type: string; bytes: Buffer } | null> {
    this.refresh();
    for (const { messages } of this.tickets.values()) {
      const found = messages.flatMap((m) => m.attachments ?? []).find((a) => a.url === FILES + id);
      const path = join(this.folder(), id);
      if (found && existsSync(path)) return { name: found.name, type: found.type ?? 'application/octet-stream', bytes: readFileSync(path) };
    }
    return null;
  }

  /** Returns how many messages came over, for each merge. */
  merge(intoRef: string, fromRefs: string[], actor: Actor): Array<{ id: string; messageIds: string[]; tags: string[] }> {
    return withLock(this.locate().log, () => {
      const desk = this.refresh();
      const into = this.find(intoRef);
      const from = fromRefs.map((ref) => this.find(ref));
      if (!into || from.some((t) => !t)) throw new Error('One of these tickets is not here.');
      if (from.includes(into) || new Set(from).size < from.length) throw new Error('A ticket cannot be merged with itself.');
      if ([into, ...from].some((t) => t!.row.outgoing)) throw new Error('An answer to one of these tickets is on its way. Try again in a moment.');
      return from.map((t) => {
        const id = newId();
        this.write(desk, { merge: { id, at: new Date().toISOString(), into: into.row.id, from: t!.row.id, actor } });
        return this.merges.get(id)!;
      });
    });
  }

  unmerge(id: string): void {
    withLock(this.locate().log, () => {
      const desk = this.refresh();
      const merge = this.merges.get(id);
      if (!merge || merge.undone) throw new Error('These tickets are apart already.');
      if (!this.tickets.has(merge.into)) throw new Error('That ticket went into another one itself. Take that apart first.');
      this.write(desk, { unmerge: id });
    });
  }

  async mergedInto(ticketId: string): Promise<string | null> {
    this.refresh();
    return [...this.merges.values()].find((m) => !m.undone && m.from === ticketId)?.into ?? null;
  }

  mergesOf(ticketId: string): Array<Merge & { messageIds: string[]; undone: boolean }> {
    this.refresh();
    return [...this.merges.values()].filter((m) => m.into === ticketId);
  }

  private append(line: LogLine): void {
    withLock(this.locate().log, () => this.write(this.refresh(), line));
  }

  async setPolicy(policy: Policy): Promise<void> {
    this.append({ policy });
  }

  async saveArticle(article: Article): Promise<void> {
    this.append({ article });
  }

  async removeArticle(id: string): Promise<void> {
    this.append({ articleGone: id });
  }

  async saveRule(rule: Rule): Promise<void> {
    this.append({ rule });
  }

  async removeRule(id: string): Promise<void> {
    this.append({ ruleGone: id });
  }
}

declare global {
  var __cliaasFileDesks: Map<string, FileStore> | undefined;
}

/** One store per desk and process: it keeps the tickets in memory. */
export function openFileStore(key: string, locate: () => FileDesk, keep = 200): FileStore {
  const open = (globalThis.__cliaasFileDesks ??= new Map());
  const known = open.get(key);
  if (known) {
    open.delete(key);
    open.set(key, known);
    return known;
  }
  const store = new FileStore(locate);
  open.set(key, store);
  if (open.size > keep) open.delete(open.keys().next().value!);
  return store;
}
