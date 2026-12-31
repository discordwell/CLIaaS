/**
 * Puts the pieces of an export together. The readers hand in records in any
 * order and from several files; `finish` joins them, mends what can be mended
 * and counts what was wrong.
 */

import type { Status, Priority } from '../desk/types';
import { dayComesFirst, isNumbersOnly, readDate } from './dates';
import type { Report } from './report';
import { clean, hash, htmlToText, looksLikeHtml } from './text';
import { emptyModel, type Attachment, type ImportModel, type Message, type Person, type ReadOptions, type Teammate, type Ticket } from './types';

export interface PersonIn {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Id of the organization, or only its name. */
  org?: string | null;
  company?: string | null;
  plan?: string | null;
  /** The export says so. */
  team?: boolean;
  /** A record of its own, not only mentioned in a ticket. */
  known?: boolean;
}
export type PersonRef = PersonIn | string | null | undefined;

export interface BodyIn {
  text?: string | null;
  html?: string | null;
  attachments?: Attachment[];
}

export interface TicketIn {
  id: string;
  number?: string;
  subject?: string | null;
  status?: string | null;
  priority?: string | null;
  assignee?: PersonRef;
  requester?: PersonRef;
  tags?: string[];
  channel?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  /** Spam, or deleted there. */
  gone?: boolean;
  where: string;
}

export interface MessageIn extends BodyIn {
  id?: string;
  /** The id as it stands in a folder of our own. */
  ownId?: string;
  ticket: string;
  author?: PersonRef;
  /** Software wrote it. */
  bot?: string;
  type: Message['type'];
  createdAt?: unknown;
  /** The ticket's own text, as old as the ticket. `alone`: the export has it among the messages as well, if it has any. */
  opening?: 'always' | 'alone';
  where: string;
}

interface TicketDraft extends Omit<Ticket, 'createdAt' | 'updatedAt' | 'requester' | 'assignee'> {
  requester?: string | null;
  assignee?: string | null;
  created: When;
  updated: When;
  intake: Intake;
  where: string;
}
interface MessageDraft extends Omit<Message, 'createdAt'> {
  created: When;
  opening?: 'always' | 'alone';
  intake: Intake;
  where: string;
}
interface PersonDraft extends Person {
  team?: boolean;
  /** Place among the people the export describes; 0: it only mentions them. */
  known: number;
}

/** Was this ticket in the export before, in an older or a newer version? Its messages are then no duplicates of their own. */
export type Again = false | 'newer' | 'older';

/** A moment, a text that needs the whole column to be understood, or nothing usable. */
type When = number | string | null;

const DAY = 86_400_000;
const LONG = 50_000;
const LONGEST = 1_000_000;
const OLDEST = Date.UTC(1990, 0, 1);

const words = (value: string): string => value.trim().toLowerCase().replace(/[_\s-]+/g, ' ');

const STATUS: Record<string, Status> = {
  new: 'open', open: 'open', active: 'open', reopened: 'open', unassigned: 'open', assigned: 'open', unresolved: 'open', 'in progress': 'open', 'to do': 'open', todo: 'open',
  'waiting on us': 'open', 'being processed': 'open', 'customer responded': 'open',
  pending: 'pending', waiting: 'pending', snoozed: 'pending', 'waiting on customer': 'pending', 'waiting for customer': 'pending', 'awaiting your reply': 'pending', 'awaiting reply': 'pending',
  'awaiting customer': 'pending', 'on hold': 'on_hold', hold: 'on_hold', 'waiting on third party': 'on_hold', 'waiting for third party': 'on_hold', paused: 'on_hold',
  solved: 'solved', resolved: 'solved', done: 'solved', completed: 'solved', complete: 'solved', fixed: 'solved', answered: 'solved',
  closed: 'closed', archived: 'closed', cancelled: 'closed', canceled: 'closed',
  offen: 'open', neu: 'open', 'in bearbeitung': 'open', wartend: 'pending', gelöst: 'solved', erledigt: 'solved', geschlossen: 'closed',
  abierto: 'open', nuevo: 'open', pendiente: 'pending', resuelto: 'solved', cerrado: 'closed',
  ouvert: 'open', nouveau: 'open', 'en attente': 'pending', résolu: 'solved', fermé: 'closed',
};
const PRIORITY: Record<string, Priority> = {
  urgent: 'urgent', critical: 'urgent', highest: 'urgent', blocker: 'urgent', p1: 'urgent',
  high: 'high', major: 'high', p2: 'high', important: 'high', priority: 'high',
  normal: 'normal', medium: 'normal', default: 'normal', p3: 'normal', none: 'normal', '-': 'normal', 'not priority': 'normal', moderate: 'normal', standard: 'normal',
  low: 'low', lowest: 'low', minor: 'low', p4: 'low', trivial: 'low',
};
const CHANNEL: Record<string, string> = {
  email: 'email', mail: 'email', 'outbound email': 'email', 'e mail': 'email', incoming: 'email',
  web: 'web', 'web form': 'web', portal: 'web', form: 'web', 'web widget': 'web', 'feedback widget': 'web', 'help center': 'web', 'helpdesk': 'web', 'contact form': 'web',
  chat: 'chat', messaging: 'chat', conversation: 'chat', messenger: 'chat', 'native messaging': 'chat', beaconchat: 'chat', beacon: 'chat', push: 'chat', 'live chat': 'chat',
  phone: 'phone', voice: 'phone', voicemail: 'phone', 'phone call': 'phone', aircall: 'phone', 'phone call (incoming)': 'phone',
  api: 'api', 'web service': 'api', sms: 'sms', whatsapp: 'whatsapp', facebook: 'facebook', 'facebook post': 'facebook', 'facebook messenger': 'facebook',
  instagram: 'instagram', 'instagram comment': 'instagram', twitter: 'twitter', 'twitter dm': 'twitter', slack: 'slack', telegram: 'telegram',
};

const FORMULA = /^\s*[=+@-]\s*(?:[A-Za-z][\w.]*\s*\(|cmd\s*\||\w+\|)/;

/** One product's records in one file: how its ids are written and its dates are to be read. */
export class Intake {
  dayFirst: boolean | null = null;
  ambiguous = false;

  constructor(
    private readonly build: Builder,
    /** `zd`, `fd`: the first part of every id. */
    readonly prefix: string,
    readonly source: string | null,
    readonly label: string,
    /** Dates without a zone are in this one; `known` when the product documents it. */
    readonly zone: { name: string; known: boolean },
  ) {}

  when(raw: unknown): When {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'string' && isNumbersOnly(raw)) {
      const first = dayComesFirst(raw);
      if (first === null) this.ambiguous = true;
      else this.dayFirst ??= first;
      return raw;
    }
    const read = readDate(raw, this.zone.name, true);
    if (read?.naive && !this.zone.known) this.build.report.add('no_zone', String(raw));
    return read?.at ?? null;
  }

  settle(when: When, usualDayFirst: boolean): number | null {
    if (typeof when !== 'string') return when;
    const read = readDate(when, this.zone.name, this.dayFirst ?? usualDayFirst);
    if (read?.naive && !this.zone.known) this.build.report.add('no_zone', when);
    if (this.dayFirst === null && dayComesFirst(when) === null) this.build.report.add('day_or_month', when);
    return read?.at ?? null;
  }

  person(ref: PersonRef): string | null { return this.build.person(this, ref); }
  ticket(t: TicketIn): Again { return this.build.ticket(this, t); }
  message(m: MessageIn, again: Again = false): void { this.build.message(this, m, again); }

  organization(o: { id?: string; name?: string | null; domains?: string[] }): string | null {
    const name = this.build.words(o.name);
    if (!name) return null;
    const externalId = o.id || name;
    const id = `${this.prefix}-org-${externalId}`;
    this.build.organizations.set(id, { id, externalId, source: this.source, name, ...(o.domains?.length ? { domains: o.domains } : {}) });
    return id;
  }

  article(a: { id?: string; title?: string | null; body?: string | null; category?: string[] }): void {
    const title = this.build.words(a.title) || '(no title)';
    const externalId = a.id || hash(title);
    const id = `${this.prefix}-kb-${externalId}`;
    const raw = a.body ?? '';
    this.build.articles.set(id, {
      id, externalId, source: this.source, title, body: this.build.clean(looksLikeHtml(raw) ? htmlToText(raw) : raw),
      ...(a.category?.length ? { categoryPath: a.category } : {}),
    });
  }
}

export class Builder {
  readonly tickets = new Map<string, TicketDraft>();
  readonly messages = new Map<string, MessageDraft>();
  readonly people = new Map<string, PersonDraft>();
  readonly organizations = new Map<string, ImportModel['organizations'][number]>();
  readonly articles = new Map<string, ImportModel['articles'][number]>();
  private readonly gone = new Set<string>();
  private described = 0;

  constructor(readonly report: Report, readonly options: ReadOptions = {}) {}

  clean(raw: string, example?: string): string {
    const { text, bad } = clean(raw);
    if (bad) this.report.add('bad_characters', example ?? text);
    return text;
  }

  /** One line: a name, a subject. */
  words(raw: string | null | undefined): string {
    if (!raw) return '';
    const text = this.clean(String(raw)).replace(/\s+/g, ' ').trim();
    if (FORMULA.test(text)) this.report.add('formula', text);
    return text;
  }

  status(raw: string | null | undefined, where: string): Status | undefined {
    if (raw === null || raw === undefined || !raw.trim()) return undefined;
    const known = STATUS[words(raw)];
    if (known) return known;
    this.report.add('unknown_status', `${where}: ${raw}`, raw.trim());
    return this.options.statuses?.[raw.trim()] ?? 'open';
  }

  priority(raw: string | null | undefined, where: string): Priority | undefined {
    if (raw === null || raw === undefined || !raw.trim()) return undefined;
    const known = PRIORITY[words(raw)];
    if (!known) this.report.add('unknown_priority', `${where}: ${raw}`, raw.trim());
    return known ?? 'normal';
  }

  person(intake: Intake, ref: PersonRef): string | null {
    const p: PersonIn = typeof ref === 'string' ? { id: ref } : ref ?? {};
    let name = this.words(p.name);
    let email = p.email?.trim().toLowerCase() || undefined;
    const both = /^(.*?)\s*<([^<>\s]+@[^<>\s]+)>$/.exec(name);
    if (both) { name = both[1].replace(/^["']|["']$/g, ''); email ??= both[2].toLowerCase(); }
    else if (!email && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(name)) { email = name.toLowerCase(); name = ''; }
    if (email && !email.includes('@')) email = undefined;
    const externalId = p.id || email || name;
    if (!externalId) return null;
    const id = `${intake.prefix}-user-${externalId}`;
    const orgId = p.org ? `${intake.prefix}-org-${p.org}` : p.company ? intake.organization({ name: p.company }) ?? undefined : undefined;
    const known = this.people.get(id);
    const phone = p.phone ? this.words(String(p.phone)) : undefined;
    if (!known) {
      this.people.set(id, {
        id, externalId, source: intake.source, name, known: p.known ? ++this.described : 0,
        ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(orgId ? { orgId } : {}), ...(p.plan ? { plan: this.words(p.plan) } : {}), ...(p.team !== undefined ? { team: p.team } : {}),
      });
      return id;
    }
    if (name && (p.known || !known.name)) known.name = name;
    if (email && (p.known || !known.email)) known.email = email;
    if (phone) known.phone = phone;
    if (orgId) known.orgId = orgId;
    if (p.plan) known.plan = this.words(p.plan);
    if (p.team !== undefined) known.team = p.team;
    if (p.known) known.known ||= ++this.described;
    return id;
  }

  ticket(intake: Intake, t: TicketIn): Again {
    const id = `${intake.prefix}-${t.id}`;
    if (t.gone) {
      if (!this.gone.has(id)) this.report.add('gone', `${t.where}: ${t.subject ?? t.id}`);
      this.gone.add(id);
      return false;
    }
    const channel = t.channel ? CHANNEL[words(t.channel)] ?? 'other' : undefined;
    const draft: TicketDraft = {
      id, externalId: t.id, source: intake.source, intake, where: t.where,
      created: intake.when(t.createdAt), updated: intake.when(t.updatedAt),
      ...(t.number && t.number !== t.id ? { number: t.number } : {}),
      ...(t.subject !== undefined && t.subject !== null ? { subject: this.words(t.subject) } : {}),
      ...(channel ? { channel } : {}),
      ...(t.tags ? { tags: [...new Set(t.tags.map((x) => this.words(x)).filter(Boolean))] } : {}),
      ...(t.assignee !== undefined ? { assignee: this.person(intake, t.assignee) } : {}),
      ...(t.requester !== undefined ? { requester: this.person(intake, t.requester) } : {}),
    };
    const before = this.tickets.get(id);
    if (before) {
      this.report.add('duplicate_ticket', `${t.where}: #${t.number ?? t.id} ${draft.subject ?? ''}`);
      if (typeof before.updated === 'number' && typeof draft.updated === 'number' && draft.updated < before.updated) return 'older';
    }
    const status = this.status(t.status, t.where);
    const priority = this.priority(t.priority, t.where);
    if (status) draft.status = status;
    if (priority) draft.priority = priority;
    this.tickets.set(id, before ? { ...before, ...draft } : draft);
    return before ? 'newer' : false;
  }

  message(intake: Intake, m: MessageIn, again: Again): void {
    const ticketId = `${intake.prefix}-${m.ticket}`;
    const html = m.html ?? (m.text && looksLikeHtml(m.text) ? m.text : null);
    let body = this.clean(html ? htmlToText(html) : m.text ?? '').replace(/^\n+|\s+$/g, '');
    const attachments = m.attachments?.filter((a) => a.name || a.url);
    if (!body) {
      if (!attachments?.length) {
        if (!again && !m.opening) this.report.add('empty_message', m.where);
        return;
      }
      // Somebody sent only a file: its name is what there is to read.
      body = attachments.map((a) => `[${a.name}]`).join('\n');
    } else if (/^\s*=\s*[A-Za-z][\w.]*\s*\(/.test(body)) {
      this.report.add('formula', body);
    }
    const author = m.bot ? `agent:${m.bot}` : this.person(intake, m.author) ?? '';
    const created = intake.when(m.createdAt);
    const id = m.ownId ?? `${intake.prefix}-msg-${m.id ?? hash(`${m.ticket}\n${author}\n${created}\n${body}`)}`;
    if (this.messages.has(id)) {
      if (!again) this.report.add('duplicate_message', `${m.where}: ${body}`);
      if (again !== 'newer' || this.messages.get(id)!.body === body) return;
    } else if (body.length > LONGEST) {
      this.report.add('cut_message', `${m.where}: ${body.slice(0, 100)}`);
      body = body.slice(0, LONGEST);
    } else if (body.length > LONG) {
      this.report.add('long_message', `${m.where}, ${body.length.toLocaleString('en-US')} characters: ${body.slice(0, 80)}`);
    }
    this.messages.set(id, {
      id, ticketId, author, body, type: m.type, created, opening: m.opening, intake, where: m.where, ...(attachments?.length ? { attachments } : {}),
    });
  }

  finish(): { model: ImportModel; people: Teammate[] } {
    const model = emptyModel();
    const usualDayFirst = this.options.dayFirst ?? !this.options.zone?.startsWith('America/');
    const { report } = this;

    // Two records with one mail address are one person.
    const same = new Map<string, string>();
    const byEmail = new Map<string, PersonDraft>();
    for (const p of [...this.people.values()].sort((a, b) => (a.known || Infinity) - (b.known || Infinity) || 0)) {
      if (!p.email) continue;
      const first = byEmail.get(p.email);
      if (!first) { byEmail.set(p.email, p); continue; }
      if (p.known) report.add('duplicate_person', `${p.name} and ${first.name}: ${p.email}`);
      same.set(p.id, first.id);
      first.name ||= p.name;
      first.phone ??= p.phone;
      first.orgId ??= p.orgId;
      first.team ??= p.team;
      this.people.delete(p.id);
    }
    const whois = (id: string | null | undefined): string | null => (id ? same.get(id) ?? id : null);

    // Messages find their tickets.
    const threads = new Map<string, MessageDraft[]>();
    for (const m of this.messages.values()) {
      if (!this.tickets.has(m.ticketId)) {
        if (!this.gone.has(m.ticketId)) report.add('orphan_message', `${m.where}: ${m.body}`);
        continue;
      }
      const thread = threads.get(m.ticketId);
      if (thread) thread.push(m);
      else threads.set(m.ticketId, [m]);
      if (!m.author.startsWith('agent:')) m.author = whois(m.author) ?? '';
    }

    // Who works here? What the export says counts, then what people did.
    const reason = new Map<string, string>();
    const elsewhere = new Map<string, Set<string>>();
    for (const t of this.tickets.values()) {
      t.requester = t.requester === undefined ? undefined : whois(t.requester);
      t.assignee = t.assignee === undefined ? undefined : whois(t.assignee);
      if (t.assignee) reason.set(t.assignee, 'Has tickets assigned');
      for (const m of threads.get(t.id) ?? []) {
        if (!m.author || m.author.startsWith('agent:')) continue;
        if (m.type === 'note' && !reason.has(m.author)) reason.set(m.author, 'Writes internal notes');
        if (m.author !== t.requester && t.requester) {
          const others = elsewhere.get(m.author) ?? new Set();
          if (others.size < 3) others.add(t.requester);
          elsewhere.set(m.author, others);
        }
      }
    }
    const people: Teammate[] = [];
    const team = new Set<string>();
    for (const p of this.people.values()) {
      const answers = (elsewhere.get(p.id)?.size ?? 0) >= 2;
      const told = p.team;
      const why = told ? 'The export says so' : reason.get(p.id) ?? (answers ? 'Writes on tickets of other people' : '');
      const isTeam = told ?? (reason.has(p.id) || (answers && !p.known));
      if (isTeam) team.add(p.id);
      if (!p.name && !p.email) {
        report.add('unknown_person', `${p.id}`);
        p.name = `${p.source ? p.source[0].toUpperCase() + p.source.slice(1) : 'Person'} ${p.externalId}`;
      }
      if (isTeam || (why && told !== false)) {
        people.push({ id: p.id, name: p.name || p.email!, ...(p.email ? { email: p.email } : {}), team: isTeam, why });
      }
    }

    // Dates: the last one of the export stands in where nothing better is known, so that a second import finds the same.
    const now = Date.now() + DAY;
    let latest = OLDEST;
    const settle = (when: When, intake: Intake): number | null | 'future' => {
      const at = intake.settle(when, usualDayFirst);
      if (at === null || at < OLDEST) return null;
      if (at > now) return 'future';
      if (at > latest) latest = at;
      return at;
    };
    interface Dates { created: number | null | 'future'; updated: number | null | 'future'; messages: Array<number | null | 'future'> }
    const dates = new Map<string, Dates>();
    for (const t of this.tickets.values()) {
      dates.set(t.id, {
        created: settle(t.created, t.intake), updated: settle(t.updated, t.intake),
        messages: (threads.get(t.id) ?? []).map((m) => settle(m.created, m.intake)),
      });
    }

    let unknown = false;
    let silent = 0;
    for (const t of this.tickets.values()) {
      const { intake, where, created: _c, updated: rawUpdated, requester, assignee, ...rest } = t;
      const d = dates.get(t.id)!;
      const thread = threads.get(t.id) ?? [];
      const isNumber = (x: unknown): x is number => typeof x === 'number';
      const known = d.messages.filter(isNumber);
      let created = d.created;
      if (!isNumber(created)) {
        report.add(created === 'future' ? 'future_date' : 'no_date', `${where}: ${t.subject ?? t.id}`);
        created = known.length ? Math.min(...known) : isNumber(d.updated) ? d.updated : latest;
      }
      let before = created;
      const real = thread.some((m) => m.opening !== 'alone' && m.type !== 'system');
      let shown = 0;
      let lastAt = created;
      let firstCustomer: string | null = null;
      thread.forEach((m, i) => {
        let at = d.messages[i];
        if (!isNumber(at)) {
          if (!m.opening) report.add(at === 'future' ? 'future_date' : 'no_date', `${m.where}: ${m.body}`);
          at = m.opening ? created : before;
        }
        before = at;
        if (m.opening === 'alone' && real) return;
        shown++;
        if (at > lastAt) lastAt = at;
        if (!firstCustomer && m.author && m.type === 'reply' && !team.has(m.author) && !m.author.startsWith('agent:')) firstCustomer = m.author;
        const { created: _w, opening: _o, intake: _i, where: _where, ...message } = m;
        model.messages.push({ ...message, createdAt: new Date(at).toISOString() });
      });
      if (!shown) silent++;

      if (d.updated === 'future') report.add('future_date', `${where}: ${t.subject ?? t.id}`);
      else if (d.updated === null && rawUpdated !== null) report.add('no_date', `${where}: ${t.subject ?? t.id}`);
      const updated = Math.max(isNumber(d.updated) ? d.updated : lastAt, created);

      let asked = requester ?? firstCustomer;
      if (!asked && requester === null) {
        report.add('no_requester', `${where}: ${t.subject ?? t.id}`);
        asked = `${intake.prefix}-user-unknown`;
        if (!unknown || !this.people.has(asked)) this.people.set(asked, { id: asked, externalId: 'unknown', source: intake.source, name: 'Unknown', known: 0 });
        unknown = true;
      }
      if (asked) for (let i = model.messages.length - shown; i < model.messages.length; i++) model.messages[i].author ||= asked;
      model.tickets.push({
        ...rest,
        ...(asked ? { requester: asked } : {}),
        ...(assignee !== undefined ? { assignee } : {}),
        createdAt: new Date(created).toISOString(), updatedAt: new Date(updated).toISOString(),
      });
    }
    if (silent && silent === this.tickets.size) for (let i = 0; i < silent; i++) report.add('no_messages');
    report.explain('no_zone', `Read as ${this.options.zone ?? 'UTC'}.`);
    report.explain('day_or_month', usualDayFirst ? 'The day is taken to come first.' : 'The month is taken to come first.');

    for (const p of this.people.values()) {
      const { known: _k, team: _t, orgId, ...rest } = p;
      const person: Person = { ...rest, name: p.name || p.email!, ...(orgId && this.organizations.has(orgId) ? { orgId } : {}) };
      (team.has(p.id) ? model.team : model.customers).push(person);
    }
    model.organizations = [...this.organizations.values()];
    model.articles = [...this.articles.values()];
    people.sort((a, b) => Number(b.team) - Number(a.team) || a.name.localeCompare(b.name));
    return { model, people };
  }
}
