/**
 * The desk as this browser knows it. `rows` is what the server said last; what
 * the person just did lies on top as `edits` until the server has answered, and
 * falls off again when it refuses.
 */

import type { FirstDay } from '@/app/api/desk/route';
import { snippetOf } from '@/lib/desk/fold';
import { newId, planChange } from '@/lib/desk/plan';
import type { ActResult, Action, Actor, Changes, Delivery, DeskRow, DeskThread, Edits, NewTicket, Outgoing, Policy, Teammate } from '@/lib/desk/types';
import { Memory, type Decision, type TextKind } from './memory';
import { keepReplyTimes, newest, readyToSearch } from './views';
import { sentText } from './words';

export interface Step { ref: string; action: Action }
type Failure = { ok: false; code: 'not_found' | 'invalid' | 'conflict' | 'offline' | 'signed_out'; error: string; newer?: unknown[] };
export type Outcome = Extract<ActResult, { ok: true }> | Failure;

interface Overlay { id: number; ids: ReadonlySet<string>; change: (row: DeskRow) => DeskRow }

/** A decision of which this page waits to hear the end. */
export interface Pending extends Decision {
  /** By the clock of this machine. */
  goesAt: number;
  /** The desk could not be reached yet. */
  unheard: boolean;
  tries: number;
  overlay: number;
  timer?: ReturnType<typeof setTimeout>;
}

interface Undoable { ids: string[]; out?: Pending; run: () => void }

export interface Notice {
  text: string;
  /** Instead of the text: how long this can still be taken back. */
  out?: Pending;
  tone: 'plain' | 'bad';
  undo?: boolean;
  /** Opens this ticket. */
  ticketId?: string;
  href?: { to: string; name: string };
}

const HOLD_SECONDS = 5;
const AT_ONCE = 500;
const KEEP_THREADS = 300;
const OFFLINE: Failure = { ok: false, code: 'offline', error: 'No connection. Nothing was changed.' };

export function applyEdits(row: DeskRow, edits: Edits): DeskRow {
  const gone = new Set((edits.removeTags ?? []).map((t) => t.toLowerCase()));
  const have = new Set(row.tags.map((t) => t.toLowerCase()));
  const tags = edits.addTags || edits.removeTags
    ? [...row.tags.filter((t) => !gone.has(t.toLowerCase())), ...(edits.addTags ?? []).filter((t) => !have.has(t.toLowerCase()))]
    : row.tags;
  const settled = edits.assignee?.kind === 'person' || edits.status === 'solved' || edits.status === 'closed';
  return {
    ...row, tags,
    ...(edits.status ? { status: edits.status } : {}),
    ...(edits.priority ? { priority: edits.priority } : {}),
    ...(edits.assignee !== undefined ? { assignee: edits.assignee } : {}),
    ...(settled ? { handoff: null } : {}),
  };
}

/** How a ticket stands when the answer that is on its way has gone out. */
const answered = (row: DeskRow, { sets, body, at }: Outgoing): DeskRow => ({
  ...row, ...sets, proposal: null, handoff: null, claim: null, lastFrom: 'us', lastAt: at, waitingSince: null, snippet: snippetOf(body),
});

export class DeskClient {
  state: 'loading' | 'ready' | 'failed' = 'loading';
  /** Off: changes of others do not arrive. */
  live = true;
  signedOut = false;
  me: Actor = { kind: 'person', name: 'You' };
  sample = false;
  /** A viewer: sees everything here and changes nothing. */
  readOnly = false;
  /** Only while the desk is empty. */
  firstDay: FirstDay | null = null;
  people: Teammate[] = [];
  policy: Policy = { mode: 'propose', minConfidence: 0.9 };
  memory!: Memory;
  notice: Notice | null = null;
  outgoing: Pending[] = [];
  /** Counts up with every change of the tickets shown. */
  version = 0;
  loadError = '';

  private rows = new Map<string, DeskRow>();
  private overlays: Overlay[] = [];
  private shownRows: DeskRow[] | null = null;
  private shownById = new Map<string, DeskRow>();
  private threads = new Map<string, { thread: DeskThread; stale: boolean }>();
  private fetching = new Map<string, Promise<void>>();
  private undoables: Undoable[] = [];
  private cursor: string | null = null;
  private source: EventSource | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private quiet: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private ids = 0;
  /** Gone out since somebody was last told. */
  private untold = 0;
  private stopped = false;
  /** Server clock minus ours. */
  private skew = 0;
  private claimed = new Map<string, number>();
  watching: string | null = null;

  constructor(
    private readonly changed: () => void,
    /** Text that did not go out is unsent again. */
    private readonly returned: (ids: string[]) => void,
    /** What really became of answers, where that is not what this page had thought. */
    private readonly went: (ids: string[], delivery: Delivery) => void,
  ) {}

  get now(): number { return Date.now() + this.skew; }

  // ---- reading ----

  /** Newest first. */
  all(): DeskRow[] {
    if (!this.shownRows) {
      // Nearly in order already, which makes this sort cheap.
      this.shownRows = Array.from(this.rows.values(), (row) => this.over(row)).sort(newest);
      this.shownById = new Map(this.shownRows.map((r) => [r.id, r]));
    }
    return this.shownRows;
  }

  row(id: string | null): DeskRow | undefined {
    if (!id) return undefined;
    this.all();
    return this.shownById.get(id);
  }

  private over(row: DeskRow): DeskRow {
    for (const o of this.overlays) if (o.ids.has(row.id)) row = o.change(row);
    return row.outgoing ? answered(row, row.outgoing) : row;
  }

  find(ref: string): DeskRow | undefined {
    return this.row(ref) ?? this.all().find((r) => r.number === ref);
  }

  /** The number, unless two helpdesks gave the same one. */
  refOf(row: DeskRow): string {
    return this.all().some((r) => r !== row && r.number === row.number) ? row.id : row.number;
  }

  thread(id: string): DeskThread | undefined {
    return this.threads.get(id)?.thread;
  }

  private touch(rows = true): void {
    if (rows) {
      this.shownRows = null;
      this.version++;
    }
    this.changed();
  }

  // ---- loading and listening ----

  async start(): Promise<void> {
    this.stopped = false;
    this.listenToPage(true);
    await this.load();
  }

  stop(): void {
    this.stopped = true;
    this.listenToPage(false);
    this.hangUp();
    this.leave();
    clearTimeout(this.noticeTimer);
    // The desk sends them without us; the next visit asks what became of them.
    for (const out of this.outgoing.splice(0)) clearTimeout(out.timer);
    this.overlays = [];
    this.undoables = [];
    this.shownRows = null;
  }

  private async load(): Promise<void> {
    try {
      const res = await fetch('/api/desk', { credentials: 'same-origin' });
      if (res.status === 401) return this.endSession();
      if (!res.ok) throw new Error(res.status === 403 ? 'You may not see tickets here.' : 'The tickets could not be loaded.');
      const body = (await res.json()) as { me: Actor; sample: boolean; readOnly?: boolean; people: Teammate[]; policy: Policy; rows: DeskRow[]; cursor: string; firstDay?: FirstDay };
      if (this.stopped) return;
      const date = Date.parse(res.headers.get('date') ?? '');
      // The header has whole seconds only.
      if (date && Math.abs(date - Date.now()) > 5_000) this.skew = date - Date.now();
      this.rows = new Map(body.rows.sort(newest).map((r) => [r.id, r]));
      this.me = body.me;
      this.sample = body.sample;
      this.readOnly = !!body.readOnly;
      this.firstDay = body.firstDay ?? null;
      this.people = body.people;
      this.policy = body.policy;
      keepReplyTimes(body.policy.replyWithin);
      this.cursor = body.cursor;
      // Every sample desk begins at a moment of its own; its oldest ticket tells them apart.
      this.memory ??= new Memory(body.sample ? `sample-${body.rows.reduce((first, r) => (r.createdAt < first ? r.createdAt : first), '9')}` : body.me.id ?? 'local');
      for (const t of this.threads.values()) t.stale = true;
      this.state = 'ready';
      this.touch();
      readyToSearch(this.all());
      this.listen();
      for (const decision of this.memory.decisions()) if (!this.outgoing.some((o) => o.steps[0].id === decision.steps[0].id)) this.follow(decision);
      if (this.watching) void this.loadThread(this.watching);
    } catch (err) {
      if (this.stopped) return;
      if (this.state === 'loading') {
        this.state = 'failed';
        this.loadError = err instanceof TypeError ? 'No connection.' : (err as Error).message;
      } else this.live = false;
      this.touch();
      this.again();
    }
  }

  private listen(): void {
    if (this.stopped || document.hidden) return;
    this.hangUp();
    const source = new EventSource(`/api/desk/stream?cursor=${encodeURIComponent(this.cursor ?? '')}`);
    this.source = source;
    const heard = () => {
      clearTimeout(this.quiet);
      this.quiet = setTimeout(() => this.lost(), 50_000);
    };
    source.onopen = () => {
      this.tries = 0;
      heard();
      if (!this.live) { this.live = true; this.touch(false); }
    };
    source.addEventListener('ping', heard);
    source.onmessage = (e) => { heard(); this.take(JSON.parse(e.data as string) as Changes); };
    source.onerror = () => this.lost();
  }

  private hangUp(): void {
    clearTimeout(this.quiet);
    clearTimeout(this.retry);
    this.source?.close();
    this.source = null;
  }

  private lost(): void {
    this.hangUp();
    if (this.live && !document.hidden) { this.live = false; this.touch(false); }
    this.again();
  }

  private again(): void {
    if (this.stopped || this.signedOut) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.reconnect(), Math.min(10_000, 1_000 * 2 ** this.tries++));
  }

  /** Asks once in the ordinary way first: that also tells a lost connection from a lost session. */
  private async reconnect(): Promise<void> {
    if (this.stopped || document.hidden) return;
    if (this.cursor === null) return this.load();
    try {
      const res = await fetch(`/api/desk/changes?cursor=${encodeURIComponent(this.cursor)}`);
      if (res.status === 401) return this.endSession();
      if (!res.ok) throw new Error(String(res.status));
      this.take((await res.json()) as Changes);
      this.listen();
      if (this.watching) void this.loadThread(this.watching);
    } catch {
      this.lost();
    }
  }

  private take(changes: Changes): void {
    if (changes.reset) {
      this.cursor = null;
      this.hangUp();
      void this.load();
      return;
    }
    this.cursor = changes.cursor;
    if (!changes.rows.length && !changes.gone) return;
    for (const row of changes.rows) this.put(row);
    for (const id of changes.gone ?? []) this.rows.delete(id);
    this.touch();
  }

  private put(row: DeskRow): void {
    this.rows.set(row.id, row);
    const known = this.threads.get(row.id);
    if (known) known.stale = true;
    if (this.watching === row.id) void this.loadThread(row.id);
  }

  private endSession(): void {
    this.signedOut = true;
    this.hangUp();
    const next = encodeURIComponent(location.pathname + location.search);
    this.say({ text: 'You are signed out. Unsent text is kept.', tone: 'bad', href: { to: `/sign-in?next=${next}`, name: 'Sign in' } }, 0);
    this.touch();
  }

  /** Gets the ticket unless it is here and fresh. */
  loadThread(id: string): Promise<void> {
    const known = this.threads.get(id);
    if (known && !known.stale) return Promise.resolve();
    const running = this.fetching.get(id);
    if (running) return running;
    if (known) known.stale = false;
    const run = (async () => {
      let again = 300;
      try {
        const res = await fetch(`/api/desk/tickets/${encodeURIComponent(id)}`);
        if (res.status === 401) return this.endSession();
        if (!res.ok) {
          // A ticket that is gone does not come back; a desk that stumbled does.
          again = res.status === 404 ? 0 : 2_000;
          return;
        }
        const thread = (await res.json()) as DeskThread;
        this.threads.delete(id);
        this.threads.set(id, { thread, stale: false });
        if (this.threads.size > KEEP_THREADS) this.threads.delete(this.threads.keys().next().value!);
        // The stream may already have brought something newer than this answer.
        const row = this.rows.get(id);
        if (row && row.updatedAt > thread.ticket.updatedAt) this.threads.get(id)!.stale = true;
        else if (!row) this.rows.set(id, thread.ticket);
        this.touch(!row);
      } catch {
        again = 2_000;
      } finally {
        this.fetching.delete(id);
        const now = this.threads.get(id);
        if (now && now === known && again !== 300) now.stale = true;
        if (again && this.watching === id && (!now || now.stale)) setTimeout(() => { if (this.watching === id) void this.loadThread(id); }, again);
      }
    })();
    this.fetching.set(id, run);
    return run;
  }

  watch(id: string | null): void {
    this.watching = id;
    if (id) void this.loadThread(id);
  }

  // ---- doing ----

  private async run(steps: Step[]): Promise<Outcome[]> {
    const outcomes: Outcome[] = [];
    for (let i = 0; i < steps.length; i += AT_ONCE) {
      const part = steps.slice(i, i + AT_ONCE);
      const [url, body] = part.length === 1
        ? [`/api/desk/tickets/${encodeURIComponent(part[0].ref)}`, part[0].action]
        : ['/api/desk/bulk', { steps: part }];
      outcomes.push(...await this.post(url, body, part.length));
    }
    return outcomes;
  }

  private async post(url: string, body: unknown, expect: number): Promise<Outcome[]> {
    const all = (one: Failure) => Array<Outcome>(expect).fill(one);
    try {
      const text = JSON.stringify(body);
      // `keepalive`: what was sent arrives also when the page is closed in the same moment. A browser lets 64 KB travel like that.
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text, keepalive: new Blob([text]).size < 60_000 });
      if (res.status === 401) {
        this.endSession();
        return all({ ok: false, code: 'signed_out', error: 'You are signed out.' });
      }
      const answer = (await res.json()) as (Outcome & { results?: undefined }) | { ok: boolean; results: Outcome[]; error?: string };
      const error = (answer as Failure).error ?? 'That did not work.';
      // The desk is not itself: that says nothing about what was asked.
      if (res.status === 429 || (res.status >= 500 && res.status !== 507)) return all({ ok: false, code: 'offline', error });
      const results = answer.results ?? [answer as Outcome];
      for (const r of results) if (r.ok) this.put(r.ticket);
      return results.length === expect ? results : all({ ok: false, code: 'invalid', error });
    } catch {
      return all(OFFLINE);
    }
  }

  private lay(ids: string[], change: (row: DeskRow) => DeskRow): number {
    const id = ++this.ids;
    this.overlays.push({ id, ids: new Set(ids), change });
    this.touch();
    return id;
  }

  private lift(overlay: number): void {
    this.overlays = this.overlays.filter((o) => o.id !== overlay);
    this.touch();
  }

  /** Status, priority, assignee, tags: shown at once, can be taken back. */
  async set(ids: string[], edits: Edits, label: string): Promise<void> {
    const overlay = this.lay(ids, (row) => applyEdits(row, edits));
    const done = this.run(ids.map((ref) => ({ ref, action: { type: 'set', ...edits } })));
    this.undoables.push({
      ids,
      run: async () => {
        const steps = (await done).flatMap((r) => (r.ok
          ? [...r.events].reverse().map((e): Step => ({ ref: r.ticket.id, action: { type: 'undo', eventId: e.id } })) : []));
        if (!steps.length) return;
        this.say({ text: `Taken back: ${label}.`, tone: 'plain' });
        this.report(await this.run(steps), steps.map((s) => s.ref));
        this.touch();
      },
    });
    this.say({ text: `${label}.`, tone: 'plain', undo: true });
    const results = await done;
    this.lift(overlay);
    this.report(results, ids);
  }

  async note(id: string, body: string): Promise<boolean> {
    const [result] = await this.run([{ ref: id, action: { type: 'note', body } }]);
    this.report([result], [id]);
    if (result.ok) {
      this.memory.keep(id, 'note', '');
      this.release(id);
    }
    this.touch();
    return result.ok;
  }

  async reject(id: string, proposalId: string, why: string): Promise<void> {
    const overlay = this.lay([id], (row) => ({ ...row, proposal: null }));
    const [result] = await this.run([{ ref: id, action: { type: 'reject', proposalId, ...(why ? { why } : {}) } }]);
    this.lift(overlay);
    this.report([result], [id]);
  }

  /** Sends answers. The desk holds each for some seconds and then sends it by itself, whatever becomes of this page. */
  decide(kind: Decision['kind'], steps: Array<{ ref: string; action: Outgoing['action'] }>): void {
    const decision: Decision = { kind, at: Date.now(), undone: false, steps: steps.map((s) => ({ ...s, id: newId() })) };
    this.memory.keepDecision(decision);
    for (const s of steps) this.claimed.delete(s.ref);
    this.follow(decision);
  }

  private follow(decision: Decision): void {
    const ids = decision.steps.map((s) => s.ref);
    const out: Pending = { ...decision, goesAt: decision.at + HOLD_SECONDS * 1_000, unheard: false, tries: 0, overlay: this.lay(ids, this.expected(decision)) };
    this.outgoing.push(out);
    if (!out.undone) {
      this.undoables.push({ ids, out, run: () => this.takeBack(out) });
      this.say({ text: '', out, tone: 'plain', undo: true }, 0);
    }
    void this.ask(out);
  }

  /** The same rules as on the server say how the tickets will look, before the server has said anything. */
  private expected({ steps }: Decision): (row: DeskRow) => DeskRow {
    const now = new Date(this.now);
    const held = new Map(steps.map(({ ref, id, action }) => {
      const thread = this.thread(ref);
      const ticket = this.rows.get(ref);
      const plan = thread && ticket && planChange({ ...thread, ticket }, { ...action, hold: { id, seconds: HOLD_SECONDS } }, this.me, this.policy, now);
      return [ref, plan && 'patch' in plan ? plan.patch?.outgoing : undefined];
    }));
    return (row) => ({ ...row, outgoing: held.get(row.id) ?? row.outgoing });
  }

  /** Tells the desk of a decision, or asks what became of it: for the desk that is the same. */
  private async ask(out: Pending): Promise<void> {
    clearTimeout(out.timer);
    const { undone } = out;
    const results = await this.run(out.steps.map(({ ref, id, action }) => ({ ref, action: undone ? { type: 'withdraw', id } : { ...action, hold: { id, seconds: HOLD_SECONDS } } })));
    // Left, or taken back meanwhile: then another question is on its way.
    if (!this.outgoing.includes(out) || out.undone !== undone) return;
    const again = (ms: number) => { clearTimeout(out.timer); out.timer = setTimeout(() => void this.ask(out), ms); };
    out.unheard = results.some((r) => !r.ok && (r.code === 'offline' || r.code === 'signed_out'));
    if (out.unheard) {
      if (!this.signedOut) again(Math.min(10_000, 1_000 * 2 ** out.tries++));
      return this.changed();
    }
    this.lift(out.overlay);
    const held = results.filter((r) => r.ok && r.did === 'hold');
    if (!held.length) return this.ended(out, results);
    // Heard of it just now: the seconds begin.
    if (held.some((r) => r.ok && r.events.length)) out.goesAt = Date.now() + HOLD_SECONDS * 1_000;
    again(Math.max(200, out.goesAt + 100 - Date.now()));
    this.changed();
  }

  private ended(out: Pending, results: Outcome[]): void {
    this.outgoing = this.outgoing.filter((o) => o !== out);
    this.undoables = this.undoables.filter((u) => u.out !== out);
    this.memory.forgetDecision(out);
    const refs = out.steps.map((s) => s.ref);
    const went = results.map((r) => (out.undone ? !r.ok : r.ok));
    if (out.kind !== 'approve') refs.forEach((ref, i) => { if (went[i]) this.memory.keep(ref, out.kind as 'reply' | 'edit', ''); });
    this.touch();
    if (out.undone) {
      const late = went.indexOf(true);
      if (late < 0) this.say({ text: 'Not sent.', tone: 'plain' });
      else this.say({ text: `Too late: ${went.length > 1 ? `${went.filter(Boolean).length} of them have` : 'it has'} gone out already.`, tone: 'bad', ticketId: refs[late] }, 0);
      return;
    }
    const back = refs.filter((_, i) => !went[i]);
    if (back.length) this.returned(back);
    const sent = results.filter((r) => r.ok);
    results.forEach((r, i) => { if (r.ok && r.delivery) this.learnWay(refs[i], r.delivery); });
    this.untold += sent.length;
    if (this.report(results, refs, 'Not sent: ')) return;
    // Something newer is being said: that somebody can still take back.
    if (this.notice && this.notice.out !== out) return;
    this.say({ ...sentText(sent[0].ticket.requester.name, sent[0].delivery, this.untold, this.sample), tone: 'plain' });
    this.untold = 0;
  }

  /** Somebody connected or disconnected the mailbox while this page was open. */
  private learnWay(id: string, delivery: Delivery): void {
    const known = this.threads.get(id)?.thread.sends;
    if (!known || (known.via === 'here') === (delivery.via === 'here')) return;
    for (const t of this.threads.values()) t.stale = true;
    if (this.watching) void this.loadThread(this.watching);
    this.went([id], delivery);
  }

  private takeBack(out: Pending): void {
    out.undone = true;
    out.tries = 0;
    this.memory.keepDecision(out);
    this.lift(out.overlay);
    out.overlay = this.lay(out.steps.map((s) => s.ref), (row) => ({ ...row, outgoing: null }));
    this.hush();
    void this.ask(out);
  }

  /** This person's decision on a ticket, or what somebody else is sending. */
  pendingFor(id: string): Pending | undefined {
    return this.outgoing.find((o) => !o.undone && o.steps.some((s) => s.ref === id));
  }

  /** Says what did not work. Quiet when everything did. */
  private report(results: Outcome[], ids: string[], prefix = ''): boolean {
    const failed = results.flatMap((r, i) => (r.ok ? [] : [{ r, id: ids[i] }]));
    if (failed.length) {
      const { r, id } = failed[0];
      if (r.code === 'signed_out') return true;
      const known = this.threads.get(id);
      if (known) known.stale = true;
      void this.loadThread(id);
      const which = this.rows.get(id);
      const others = failed.length > 1 ? ` (and ${failed.length - 1} more)` : '';
      this.say({ text: `${prefix}${which ? `#${which.number}: ` : ''}${r.error}${others}`, tone: 'bad', ticketId: id }, 0);
      return true;
    }
    const undelivered = results.find((r) => r.ok && r.delivery?.ok === false);
    if (undelivered?.ok) this.say({ text: `#${undelivered.ticket.number} is saved but did not go out: ${undelivered.delivery!.error}`, tone: 'bad', ticketId: undelivered.ticket.id }, 0);
    return !!undelivered;
  }

  /** Takes the last thing back. Returns the tickets it was about. */
  undo(): { ids: string[]; out?: Pending } | null {
    const last = this.undoables.pop();
    last?.run();
    return last ?? null;
  }

  async create(input: NewTicket): Promise<{ row?: DeskRow; error?: string }> {
    try {
      const res = await fetch('/api/desk/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      const body = (await res.json()) as (DeskThread & { ok: true }) | { ok: false; error: string };
      if (!('ticket' in body)) return { error: body.error };
      this.put(body.ticket);
      this.touch();
      return { row: body.ticket };
    } catch {
      return { error: 'No connection. The ticket was not made.' };
    }
  }

  /** Asks an agent for a draft. Returns what went wrong, if anything. */
  async askAgent(id: string): Promise<string | null> {
    const [result] = await this.post('/api/desk/draft', { ref: id }, 1);
    this.touch();
    return result.ok ? null : result.error;
  }

  async setPolicy(policy: Policy): Promise<void> {
    const before = this.policy;
    this.policy = policy;
    this.touch(false);
    try {
      const res = await fetch('/api/desk/policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(policy) });
      const body = (await res.json()) as Policy & { error?: string };
      if (!res.ok) throw new Error(body.error ?? 'You may not change this.');
      this.policy = body;
    } catch (err) {
      this.policy = before;
      this.say({ text: err instanceof TypeError ? OFFLINE.error : (err as Error).message, tone: 'bad' });
    }
    this.touch(false);
  }

  // ---- who writes where ----

  /** Called on every key while somebody writes. */
  writing(id: string): void {
    const last = this.claimed.get(id) ?? 0;
    if (Date.now() - last < 5 * 60_000) return;
    this.claimed.set(id, Date.now());
    void this.post(`/api/desk/tickets/${encodeURIComponent(id)}`, { type: 'claim' }, 1);
  }

  release(id: string): void {
    if (!this.claimed.delete(id)) return;
    void this.post(`/api/desk/tickets/${encodeURIComponent(id)}`, { type: 'release' }, 1);
  }

  // ---- messages to the person ----

  say(notice: Notice, forMs = 8_000): void {
    clearTimeout(this.noticeTimer);
    this.notice = notice;
    if (forMs) this.noticeTimer = setTimeout(() => this.hush(), forMs);
    this.changed();
  }

  hush(): void {
    if (!this.notice || this.signedOut) return;
    this.notice = null;
    this.changed();
  }

  // ---- the page comes and goes ----

  private readonly onVisible = () => {
    if (document.hidden) {
      // A browser allows six connections to one address: tabs in the background give theirs back.
      this.retry = setTimeout(() => { if (document.hidden) this.hangUp(); }, 10_000);
      return;
    }
    if (!this.source && this.state === 'ready' && !this.signedOut) void this.reconnect();
    for (const out of this.outgoing) void this.ask(out);
  };
  private readonly onOffline = () => this.lost();
  private readonly onOnline = () => {
    this.tries = 0;
    clearTimeout(this.retry);
    void this.reconnect();
    for (const out of this.outgoing) void this.ask(out);
  };
  private readonly onLeave = () => this.leave();

  private listenToPage(on: boolean): void {
    const act = on ? 'addEventListener' : 'removeEventListener';
    document[act]('visibilitychange', this.onVisible);
    window[act]('offline', this.onOffline);
    window[act]('online', this.onOnline);
    window[act]('pagehide', this.onLeave);
  }

  private leave(): void {
    for (const id of [...this.claimed.keys()]) this.release(id);
  }
}
