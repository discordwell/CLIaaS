/**
 * The desk: tickets as a team of people and agents works on them.
 *
 * Every change is one `Change` on one ticket. The file store appends it as one
 * line, the database store writes it in one transaction. Web, CLI and MCP all
 * go through `Desk` (desk.ts), so an answer means the same thing everywhere.
 */

import type { Rule } from '../automation/engine';

export type Status = 'open' | 'pending' | 'on_hold' | 'solved' | 'closed';
export type Priority = 'low' | 'normal' | 'high' | 'urgent';

export const STATUSES: readonly Status[] = ['open', 'pending', 'on_hold', 'solved', 'closed'];
export const PRIORITIES: readonly Priority[] = ['urgent', 'high', 'normal', 'low'];

/** Who did something. An `agent` is software that works tickets; a `person` is a teammate. */
export interface Actor {
  kind: 'person' | 'agent' | 'customer' | 'rule' | 'system';
  name: string;
  id?: string;
}

/** Somebody one can give a ticket to. */
export interface Teammate extends Actor {
  /** Has not signed in yet, and sees nothing until then. */
  invited?: true;
}

export interface Requester {
  id?: string;
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  plan?: string;
}

/** Somebody has this ticket in hand right now. Runs out by itself. */
export interface Claim {
  actor: Actor;
  until: string;
}

/** An agent stopped and says why a person has to take over. */
export interface Handoff {
  actor: Actor;
  why: string;
  at: string;
}

/** An answer somebody has decided on. The desk sends it at `goesAt`; until then it can be taken back. */
export interface Outgoing {
  /** Chosen by whoever asks. The message gets it as its own id, so an answer that is asked for twice goes out once. */
  id: string;
  at: string;
  goesAt: string;
  actor: Actor;
  action: Extract<Action, { type: 'reply' | 'approve' }>;
  /** What the customer will read, and how the ticket will stand then. */
  body: string;
  sets: Pick<NonNullable<Change['patch']>, 'status' | 'priority' | 'assignee' | 'tags'>;
}

export interface Source {
  id: string;
  title: string;
  /** The sentence the answer rests on. */
  quote?: string;
}

/** Side changes that go out together with a reply. */
export interface Edits {
  status?: Status;
  priority?: Priority;
  assignee?: Actor | null;
  addTags?: string[];
  removeTags?: string[];
}

/** A reply an agent wrote and a person has to decide on. */
export interface Proposal {
  id: string;
  ticketId: string;
  at: string;
  actor: Actor;
  body: string;
  /** Why this answer: short facts the agent found, one per entry. */
  reasons: string[];
  sources: Source[];
  /** What the agent could not make sure of. */
  doubt?: string;
  /** 0 to 1. */
  confidence: number;
  edits?: Edits;
  state: 'waiting' | 'sent' | 'rejected' | 'replaced';
  decidedBy?: Actor;
  decidedAt?: string;
  /** What was really sent, when the person changed the text. */
  sentBody?: string;
  rejectedBecause?: string;
}

export interface DeskMessage {
  id: string;
  ticketId: string;
  at: string;
  from: Actor;
  kind: 'reply' | 'note' | 'system';
  body: string;
  /** Set when an agent wrote it and a person released it. */
  approvedBy?: string;
  /** How a reply written here went on to the customer. Unknown for imported ones. */
  delivery?: Delivery;
  /** Files of an imported message stay where they were: this is the link. Those of a mail are kept here; without `url` the file was too large. */
  attachments?: Array<{ name: string; url?: string; size?: number; type?: string }>;
  /** Set when it came by mail. */
  mail?: {
    from: string;
    /** Who else got it, as written there: `Bob Shop <bob@shop.com>`. */
    cc?: string[];
    /** What stood below the text: signature and earlier mails. */
    rest?: string;
  };
}

/** A file as it arrives. Without `bytes` only its name is kept; a size of 0 is an unknown one. */
export interface NewFile {
  name: string;
  type: string;
  size: number;
  bytes?: Buffer;
}

/** What a message brings along that was not written here. */
export interface Brought {
  /** Chosen by whoever brings it: the same mail read twice is stored once. */
  id: string;
  at: Date;
  /** Somebody else than the customer of the ticket. */
  from?: Actor;
  /** What the customer calls themselves: takes the place of an address, never of a name. */
  name?: string;
  mail?: DeskMessage['mail'];
  files?: NewFile[];
}

export type EventType =
  | 'created' | 'reply' | 'note'
  | 'status' | 'priority' | 'assign' | 'tags'
  | 'propose' | 'approve' | 'reject'
  | 'claim' | 'release' | 'handoff'
  /** An answer is on its way, was taken back by its author, or could not go any more. `messageId` is its id. */
  | 'hold' | 'withdraw' | 'held_back'
  /** `to` names the ticket whose messages came here. */
  | 'merge'
  | 'delivery_failed' | 'resent' | 'undo'
  /** The customer said how we did: `to` is 1 to 5, `why` their words. */
  | 'rated'
  /** An import did something about it; `why` says what. */
  | 'imported';

/** One line of a ticket's history: who, what, and why. */
export interface DeskEvent {
  id: string;
  ticketId: string;
  at: string;
  actor: Actor;
  type: EventType;
  from?: string | null;
  to?: string | null;
  /** On `assign`: who had it before, so that undo gives it back to exactly them. */
  was?: Actor | null;
  why?: string;
  messageId?: string;
  proposalId?: string;
  /** Event this one took back. */
  undoes?: string;
}

/** What the list shows. Small on purpose: ten thousand of these go to the browser. */
export interface DeskRow {
  id: string;
  number: string;
  /** What the helpdesk it came from calls it, where that is not the number (Help Scout). */
  externalId?: string;
  subject: string;
  status: Status;
  priority: Priority;
  assignee: Actor | null;
  requester: Requester;
  tags: string[];
  /** Helpdesk it was imported from; null when it began here. */
  source: string | null;
  channel: string;
  createdAt: string;
  updatedAt: string;
  /** When an import first brought it. */
  importedAt?: string;
  /** Last message that the customer can see. */
  lastAt: string;
  lastFrom: 'customer' | 'us' | null;
  /** We spoke last, and the answer only lies here: nothing was connected that could carry it. */
  unsent?: true;
  /** The customer's first message after our last one: writing again does not make somebody wait less. Null when we spoke last. */
  waitingSince: string | null;
  snippet: string;
  messages: number;
  proposal: { id: string; confidence: number; actor: Actor } | null;
  claim: Claim | null;
  handoff: Handoff | null;
  outgoing: Outgoing | null;
}

export interface DeskThread {
  ticket: DeskRow;
  messages: DeskMessage[];
  events: DeskEvent[];
  /** Newest first. */
  proposals: Proposal[];
  /** Other tickets of the same requester, newest first. */
  others: Array<Pick<DeskRow, 'id' | 'number' | 'subject' | 'status' | 'createdAt'>>;
  /** Where a reply would go. Filled by `Desk`, so that nobody mails a customer by surprise. */
  sends?: Pick<Delivery, 'via' | 'to'>;
}

/** One step on one ticket. Applied completely or not at all. */
export interface Change {
  id: string;
  ticketId: string;
  at: string;
  events: DeskEvent[];
  message?: DeskMessage;
  /** New or changed proposals, whole. */
  proposals?: Proposal[];
  patch?: {
    status?: Status;
    priority?: Priority;
    assignee?: Actor | null;
    tags?: string[];
    claim?: Claim | null;
    handoff?: Handoff | null;
    outgoing?: Outgoing | null;
    /** For this customer, on all their tickets. */
    customerName?: string;
  };
  /** What became of a message stored before. */
  delivered?: { messageId: string; delivery: Delivery };
  /** Holds only while this proposal is still waiting: two approvals send one reply. */
  needsWaiting?: string;
}

/** Wait so many seconds before sending. Asked again with the same id, the desk says what became of it. */
export interface Hold { id: string; seconds: number }

export type Action =
  | { type: 'reply'; body: string; edits?: Edits; seen?: string; hold?: Hold; confidence?: number; reasons?: string[]; sources?: Source[]; doubt?: string }
  | { type: 'note'; body: string }
  | ({ type: 'set'; why?: string } & Edits)
  | { type: 'propose'; body: string; reasons: string[]; sources?: Source[]; doubt?: string; confidence: number; edits?: Edits; seen?: string }
  | { type: 'approve'; proposalId?: string; body?: string; edits?: Edits; seen?: string; hold?: Hold }
  /** Takes back an answer that is held. May come before the answer itself: then that is refused. */
  | { type: 'withdraw'; id: string }
  | { type: 'reject'; proposalId?: string; why?: string }
  /** `alone`: refused also when the same agent has it already, in another run. */
  | { type: 'claim'; minutes?: number; alone?: boolean }
  | { type: 'release' }
  /** `to`: the person who should take over, where that is known. */
  | { type: 'handoff'; why: string; to?: Actor }
  | { type: 'undo'; eventId?: string };

/** Where a reply went after it was stored. */
export interface Delivery {
  /** `here`: stored in CLIaaS only, nothing is connected that could carry it further. */
  via: 'email' | 'helpdesk' | 'here';
  /** Missing while it is being handed over, and for good when the program was stopped in that moment. */
  ok?: boolean;
  to?: string;
  error?: string;
}

export type ActResult =
  | {
      ok: true;
      /** What happened, which is not always what was asked: an agent's reply may wait for approval, a person's for its time. */
      did: Action['type'] | 'hold';
      ticket: DeskRow;
      events: DeskEvent[];
      message?: DeskMessage;
      proposal?: Proposal;
      delivery?: Delivery;
    }
  | {
      ok: false;
      code: 'not_found' | 'invalid' | 'conflict';
      error: string;
      /** On a conflict: what arrived in the meantime. */
      newer?: DeskMessage[];
    };

export interface NewTicket {
  subject: string;
  body: string;
  /** With an `id` it is the customer we know by it, and the rest only adds what we did not know. */
  requester: { id?: string; name?: string; email?: string; phone?: string };
  priority?: Priority;
  tags?: string[];
  channel?: string;
  assignee?: Actor | null;
  brought?: Brought;
}

export interface Article {
  id: string;
  title: string;
  body: string;
  category: string;
  /** Customers read `public` ones (also when nothing is said), agents answer from both, a draft is for nobody yet. */
  visibility?: 'public' | 'internal' | 'draft';
  updatedAt?: string;
}

/** What happened on the desk since a given moment, for the reports. */
export interface Activity {
  /** Replies and notes of every ticket on which something was written since then: also the older ones, without their text. */
  messages: Array<Pick<DeskMessage, 'ticketId' | 'at' | 'from' | 'kind' | 'approvedBy'>>;
  events: DeskEvent[];
  /** Written or decided since then. */
  proposals: Proposal[];
}

/** Category of the articles that tell the team, people and agents, how to answer. Not for customers, never a source. */
export const HOUSE_RULES = 'House rules';

/** May agents send by themselves? */
export interface Policy {
  mode: 'propose' | 'send';
  /** With `send`: below this an agent's reply waits for a person. */
  minConfidence: number;
  /** Minutes in which a customer should have an answer. */
  replyWithin?: Record<Priority, number>;
}

export interface Changes {
  /** Give it back on the next call. */
  cursor: string;
  rows: DeskRow[];
  /** Tickets that are no longer there: merged into another one. */
  gone?: string[];
  /** The whole list changed (an import ran): load it again. */
  reset?: boolean;
}

export interface DeskStore {
  readonly kind: 'files' | 'database';
  rows(): Promise<DeskRow[]>;
  /** By id or by number. */
  thread(ref: string): Promise<DeskThread | null>;
  /** Tickets in which every word occurs: number, subject, customer, tags or any message. Newest first, at most 200. The words as `searchable` (searchable.ts) makes them. */
  search(words: string[]): Promise<DeskRow[]>;
  /** Reads the ticket, lets `plan` decide, writes the change; nothing can come in between. */
  transact(ref: string, plan: (thread: DeskThread) => Change | ActResult): Promise<ActResult | { change: Change; thread: DeskThread }>;
  create(input: NewTicket, actor: Actor, at: Date): Promise<DeskThread>;
  /** The customer writes on an existing ticket. */
  receive(ref: string, body: string, at: Date, brought?: Brought): Promise<DeskThread | null>;
  /** The ticket this one was merged into: whoever answers an old mail still means it. */
  mergedInto(ticketId: string): Promise<string | null>;
  /** Keeps the bytes of files that a message is about to name. */
  keep(files: Array<{ id: string; bytes: Buffer }>): Promise<void>;
  /** A file of this desk. */
  file(id: string): Promise<{ name: string; type: string; bytes: Buffer } | null>;
  /** Also who is only invited: whoever came with an import has tickets already. */
  people(): Promise<Teammate[]>;
  articles(): Promise<Article[]>;
  policy(): Promise<Policy>;
  setPolicy(policy: Policy): Promise<void>;
  changes(cursor: string | null): Promise<Changes>;
  /** Everybody who can write to us, also those without a ticket. */
  customers(): Promise<Requester[]>;
  /** Every article, drafts too. `articles` leaves those out. */
  library(): Promise<Article[]>;
  /** Writes a new one or changes the one with this id. */
  saveArticle(article: Article): Promise<void>;
  removeArticle(id: string): Promise<void>;
  /** In the order in which they run. */
  rules(): Promise<Rule[]>;
  saveRule(rule: Rule): Promise<void>;
  removeRule(id: string): Promise<void>;
  activity(since: Date): Promise<Activity>;
}
