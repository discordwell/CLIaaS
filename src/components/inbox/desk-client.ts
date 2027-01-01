/**
 * The desk as this browser knows it. `rows` is what the server said last; what
 * the person just did lies on top as `edits` until the server has answered, and
 * falls off again when it refuses.
 */

import type { ActResult, Action, Actor, Changes, DeskRow, DeskThread, Edits, NewTicket, Policy, Teammate } from '@/lib/desk/types';
import { Memory, type TextKind } from './memory';
import { keepReplyTimes, newest, readyToSearch } from './views';

export interface Step { ref: string; action: Action }
type Failure = { ok: false; code: 'not_found' | 'invalid' | 'conflict' | 'offline' | 'signed_out'; error: string; newer?: unknown[] };
export type Outcome = Extract<ActResult, { ok: true }> | Failure;

interface Overlay { id: number; ids: ReadonlySet<string>; change: (row: DeskRow) => DeskRow }

/** Replies on their way: they wait here for a moment, so that they can be taken back. */
export interface Outgoing {
  id: number;
  steps: Step[];
  /** What stands in the thread meanwhile. */
  text: string | null;
  kind: 'reply' | 'edit' | 'approve';
  at: number;
  goesAt: number;
  overlay: number;
  lastAt: Map<string, string>;
  timer: ReturnType<typeof setTimeout>;
}

interface Undoable { ids: string[]; out?: Outgoing; run: () => void }

export interface Notice {
  text: string;
  tone: 'plain' | 'bad';
  undo?: boolean;
  /** Opens this ticket. */
  ticketId?: string;
  href?: { to: string; name: string };
}

const HOLD_BACK_MS = 5_000;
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

export class DeskClient {
  state: 'loading' | 'ready' | 'failed' = 'loading';
  /** Off: changes of others do not arrive. */
  live = true;
  signedOut = false;
  me: Actor = { kind: 'person', name: 'You' };
  sample = false;
  /** A viewer: sees everything here and changes nothing. */
  readOnly = false;
  people: Teammate[] = [];
  policy: Policy = { mode: 'propose', minConfidence: 0.9 };
  memory!: Memory;
  notice: Notice | null = null;
  outgoing: Outgoing[] = [];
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
  private stopped = false;
  /** Server clock minus ours. */
  private skew = 0;
  private claimed = new Map<string, number>();
  watching: string | null = null;

  constructor(private readonly changed: () => void, /** Text that did not go out is unsent again. */ private readonly returned: (ids: string[]) => void) {}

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
    return row;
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
  }

  private async load(): Promise<void> {
    try {
      const res = await fetch('/api/desk', { credentials: 'same-origin' });
      if (res.status === 401) return this.endSession();
      if (!res.ok) throw new Error(res.status === 403 ? 'You may not see tickets here.' : 'The tickets could not be loaded.');
      const body = (await res.json()) as { me: Actor; sample: boolean; readOnly?: boolean; people: Teammate[]; policy: Policy; rows: DeskRow[]; cursor: string };
      if (this.stopped) return;
      const date = Date.parse(res.headers.get('date') ?? '');
      // The header has whole seconds only.
      if (date && Math.abs(date - Date.now()) > 5_000) this.skew = date - Date.now();
      this.rows = new Map(body.rows.sort(newest).map((r) => [r.id, r]));
      this.me = body.me;
      this.sample = body.sample;
      this.readOnly = !!body.readOnly;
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
      void this.checkLeft();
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
      try {
        const res = await fetch(`/api/desk/tickets/${encodeURIComponent(id)}`);
        if (res.status === 401) return this.endSession();
        if (!res.ok) return;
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
        if (known) known.stale = true;
      } finally {
        this.fetching.delete(id);
        if (this.watching === id && this.threads.get(id)?.stale) setTimeout(() => { if (this.watching === id) void this.loadThread(id); }, 300);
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
    try {
      const text = JSON.stringify(body);
      // `keepalive`: what was sent arrives also when the page is closed in the same moment.
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text, keepalive: text.length < 30_000 });
      if (res.status === 401) {
        this.endSession();
        return Array<Outcome>(expect).fill({ ok: false, code: 'signed_out', error: 'You are signed out.' });
      }
      const answer = (await res.json()) as (Outcome & { results?: undefined }) | { ok: boolean; results: Outcome[]; error?: string };
      const results = answer.results ?? [answer as Outcome];
      for (const r of results) if (r.ok) this.put(r.ticket);
      return results.length === expect ? results : Array<Outcome>(expect).fill({ ok: false, code: 'invalid', error: (answer as Failure).error ?? 'That did not work.' });
    } catch {
      return Array<Outcome>(expect).fill(OFFLINE);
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

  /** Holds a reply back for some seconds, then sends it. */
  hold(kind: Outgoing['kind'], steps: Step[], text: string | null, label: string): void {
    const now = new Date(this.now).toISOString();
    const ids = steps.map((s) => s.ref);
    const rows = ids.map((id) => this.row(id)!);
    const lastAt = new Map(rows.map((r) => [r.id, r.lastAt]));
    const byId = new Map(steps.map((s) => [s.ref, s.action]));
    const drafts = new Map(ids.map((id) => [id, this.thread(id)?.proposals.find((p) => p.state === 'waiting')]));
    const overlay = this.lay(ids, (row) => {
      const action = byId.get(row.id)!;
      const asked = 'edits' in action ? action.edits : undefined;
      const edits: Edits = { ...(action.type === 'approve' ? drafts.get(row.id)?.edits : undefined), ...asked };
      if (!edits.status && (row.status === 'open' || (action.type === 'reply' && row.status === 'on_hold'))) edits.status = 'pending';
      if (action.type === 'reply' && !row.assignee && edits.assignee === undefined) edits.assignee = this.me;
      return { ...applyEdits(row, edits), proposal: null, handoff: null, claim: null, lastFrom: 'us', lastAt: now, waitingSince: null, snippet: text ?? drafts.get(row.id)?.body ?? row.snippet };
    });
    const out: Outgoing = { id: ++this.ids, steps, text, kind, at: this.now, goesAt: Date.now() + HOLD_BACK_MS, overlay, lastAt, timer: setTimeout(() => void this.go(out), HOLD_BACK_MS) };
    this.outgoing.push(out);
    for (const id of ids) this.claimed.delete(id);
    this.undoables.push({ ids, out, run: () => {
      this.drop(out);
      this.say({ text: 'Not sent.', tone: 'plain' });
    } });
    this.say({ text: `${label}.`, tone: 'plain', undo: true }, HOLD_BACK_MS);
  }

  outgoingFor(id: string): Outgoing | undefined {
    return this.outgoing.find((o) => o.lastAt.has(id));
  }

  private drop(out: Outgoing): void {
    clearTimeout(out.timer);
    this.outgoing = this.outgoing.filter((o) => o !== out);
    this.undoables = this.undoables.filter((u) => u.out !== out);
    this.lift(out.overlay);
  }

  private async go(out: Outgoing): Promise<void> {
    this.undoables = this.undoables.filter((u) => u.out !== out);
    const held = out.steps.filter((s) => {
      const row = this.rows.get(s.ref);
      return row && row.lastFrom === 'customer' && row.lastAt > out.lastAt.get(s.ref)!;
    });
    const steps = out.steps.filter((s) => !held.includes(s));
    const results = steps.length ? await this.deliver(out, steps) : [];
    this.drop(out);
    const back = [...held, ...steps.filter((_, i) => !results[i].ok)].map((s) => s.ref);
    if (back.length) this.returned(back);
    if (held.length) {
      const id = held[0].ref;
      this.say({ text: `Not sent: ${this.rows.get(id)!.requester.name} wrote again meanwhile.`, tone: 'bad', ticketId: id }, 0);
    }
    this.report(results, steps.map((s) => s.ref), 'Not sent: ');
  }

  /** The text is forgotten only when it has arrived; if the page closes before that, the next visit looks (`checkLeft`). */
  private async deliver(out: Outgoing, steps: Step[]): Promise<Outcome[]> {
    const { kind, text } = out;
    if (kind !== 'approve') for (const s of steps) this.memory.leaving(s.ref, kind);
    const results = await this.run(steps);
    if (kind !== 'approve') steps.forEach((s, i) => this.memory.keep(s.ref, kind, results[i].ok ? '' : text ?? ''));
    return results;
  }

  /** Says what did not work. Quiet when everything did. */
  private report(results: Outcome[], ids: string[], prefix = ''): void {
    const failed = results.flatMap((r, i) => (r.ok ? [] : [{ r, id: ids[i] }]));
    if (failed.length) {
      const { r, id } = failed[0];
      if (r.code === 'signed_out') return;
      const known = this.threads.get(id);
      if (known) known.stale = true;
      void this.loadThread(id);
      const which = this.rows.get(id);
      const others = failed.length > 1 ? ` (and ${failed.length - 1} more)` : '';
      this.say({ text: `${prefix}${which ? `#${which.number}: ` : ''}${r.error}${others}`, tone: 'bad', ticketId: id }, 0);
      return;
    }
    const undelivered = results.find((r) => r.ok && r.delivery && !r.delivery.ok);
    if (undelivered?.ok) this.say({ text: `#${undelivered.ticket.number} is saved but did not go out: ${undelivered.delivery!.error}`, tone: 'bad', ticketId: undelivered.ticket.id }, 0);
  }

  /** Takes the last thing back. Returns the tickets it was about. */
  undo(): { ids: string[]; out?: Outgoing } | null {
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
      if (matchMedia('(pointer: coarse)').matches) this.flush();
    } else if (!this.source && this.state === 'ready' && !this.signedOut) void this.reconnect();
  };
  private readonly onOffline = () => this.lost();
  private readonly onOnline = () => { this.tries = 0; clearTimeout(this.retry); void this.reconnect(); };
  private readonly onLeave = () => this.leave();

  private listenToPage(on: boolean): void {
    const act = on ? 'addEventListener' : 'removeEventListener';
    document[act]('visibilitychange', this.onVisible);
    window[act]('offline', this.onOffline);
    window[act]('online', this.onOnline);
    window[act]('pagehide', this.onLeave);
  }

  /** Whatever still waits goes out now. */
  private flush(): void {
    for (const out of this.outgoing.splice(0)) {
      clearTimeout(out.timer);
      this.undoables = this.undoables.filter((u) => u.out !== out);
      void this.deliver(out, out.steps).then((results) => {
        this.lift(out.overlay);
        this.report(results, out.steps.map((s) => s.ref), 'Not sent: ');
      });
    }
  }

  private leave(): void {
    this.flush();
    for (const id of [...this.claimed.keys()]) this.release(id);
  }

  /** Replies that were on their way when the page was closed: did they arrive? */
  private async checkLeft(): Promise<void> {
    for (const { ticketId, kind, text } of this.memory.left()) {
      await this.loadThread(ticketId);
      const thread = this.thread(ticketId);
      if (!thread) continue;
      this.memory.keep(ticketId, kind as TextKind, thread.messages.some((m) => m.body === text.trim()) ? '' : text, thread.ticket.lastAt);
      this.touch();
    }
  }
}
