/**
 * What is on the screen and what every key does. React only draws this; the
 * tickets themselves are in `desk` (desk-client.ts).
 */

import { resolveMergeVariables, unfilled } from '@/lib/canned/merge';
import type { MacroAction } from '@/lib/canned/macro-store';
import type { Actor, Article, DeskRow, DeskThread, Edits, Priority, Proposal, Source, Status } from '@/lib/desk/types';
import { DeskClient } from './desk-client';
import type { TextKind } from './memory';
import { countsOf, groupsOf, inView, isQueue, isView, matcher, viewName, VIEWS, type Counts, type Group, type ViewId } from './views';
import { PRIORITY_WORD, READ_ONLY, STATUS_WORD, approveWord, firstName, many, staysHere, withoutTicks } from './words';

export type Item =
  | { kind: 'group'; name: string; count: number; tone?: 'late' }
  | { kind: 'row'; id: string; done?: string };

export interface Layout {
  items: Item[];
  /** Tickets in the order shown. */
  ids: string[];
  /** Where a ticket stands in `items`. */
  at: Map<string, number>;
  /** Still to do in this view, and what this person has done in it. */
  togo: number;
  done: Array<{ id: string; what: string }>;
}

export type Mode = 'read' | 'reply' | 'note' | 'edit' | 'reject';
export type MenuKind = 'status' | 'priority' | 'assign' | 'tags' | 'policy' | 'canned' | 'mention' | 'palette' | 'help' | 'new' | 'article';
export type Place = 'list' | 'ticket' | 'composer' | 'search';

export interface Command { name: string; keys?: string; group: 'Ticket' | 'List' | 'Views' | 'Desk' | 'Macros' | 'Go to'; run: () => void; /** Shown in the list of keys also when it cannot be done now. */ can: boolean }
export interface CannedResponse { id: string; title: string; body: string; shortcut?: string | null }
interface Macro { id: string; name: string; enabled: boolean; actions: MacroAction[] }

/**
 * So long something has to be on the screen before it can be decided. The next ticket comes up under the finger that
 * has just approved the one before, so the second half of a double click or a key pressed twice would answer it unread.
 * Systems take two clicks within 500 ms for a double one, and nobody reads an answer faster than that.
 */
const SEEN_MS = 600;
/** Taps this close together are one: a phone does not tell a double tap from two. */
const ONE_TAP_MS = 400;

/** What a decision came from. Without one it was a key or the list of commands. */
type Press = Pick<React.MouseEvent, 'detail' | 'timeStamp'>;

const SHOW_DONE = 3;
const READ_AT_ONCE = 40;
const SELECT_AT_MOST = 500;

export const draftOf = (thread: DeskThread | undefined): Proposal | undefined => thread?.proposals.find((p) => p.state === 'waiting');

export class InboxModel {
  readonly desk = new DeskClient(
    () => this.settle(),
    (ids) => { if (this.cur && this.mode === 'read' && ids.includes(this.cur)) this.mode = this.restMode(this.cur); },
    (ids, delivery) => {
      for (const id of ids) if (/^(?:sent|stored)$/.test(this.handled.get(id) ?? '')) this.handled.set(id, delivery.via === 'here' ? 'stored' : 'sent');
      this.handledVersion++;
    },
  );
  /** `navigate`: to another page of the program. */
  constructor(readonly navigate: (href: string) => void) {}

  version = 0;

  view: ViewId = 'reply';
  query = '';
  cur: string | null = null;
  /** The address names a ticket. On a phone: the ticket fills the screen. */
  opened = false;
  /** The address named a ticket that is not here. */
  missing: string | null = null;
  selected: ReadonlySet<string> = new Set();
  mode: Mode = 'read';
  menu: MenuKind | null = null;
  /** The button that opened the menu. */
  menuAt: DOMRect | null = null;
  side = false;
  narrow = false;
  now = Date.now();
  wantsFocus: Place | null = null;
  /** Where somebody was when the menu opened: they return there. Keys typed into a text nobody chose would end up with a customer. */
  private cameFrom: Place = 'list';
  ticksOff: ReadonlySet<string> = new Set();
  unfolded: ReadonlySet<string> = new Set();
  asking: ReadonlySet<string> = new Set();
  canned: CannedResponse[] = [];
  macros: Macro[] = [];
  /** Counts up when canned responses and macros have arrived. */
  extras = 0;
  /** The article a draft rests on, opened to check the quoted sentence. */
  reading: { source: Source; article: Article | null } | null = null;

  private listeners = new Set<() => void>();
  private handled = new Map<string, string>();
  private anchor: string | null = null;
  private lastIndex = 0;
  private wantedRef: string | null = null;
  private cache: { key: string; layout: Layout } | null = null;
  private grouped: { key: string; groups: Group[] } | null = null;
  private counted: { version: number; counts: Counts } | null = null;
  private urlTimer: ReturnType<typeof setTimeout> | undefined;
  private clock: ReturnType<typeof setInterval> | undefined;
  private handledVersion = 0;
  private chordUntil = 0;
  private extrasLoaded = false;
  private phone: MediaQueryList | null = null;

  // ---- life ----

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): () => void {
    this.phone = matchMedia('(max-width: 760px)');
    const measure = () => { this.narrow = this.phone!.matches; this.settle(); };
    this.phone.addEventListener('change', measure);
    this.narrow = this.phone.matches;
    this.readUrl();
    const onPop = () => { this.readUrl(); this.settle(); };
    const onKey = (e: KeyboardEvent) => this.key(e);
    const onPalette = (e: Event) => { e.stopImmediatePropagation(); this.open('palette'); };
    window.addEventListener('popstate', onPop);
    // Before the shortcuts and the palette of the other pages.
    window.addEventListener('keydown', onKey, true);
    const onPress = ({ timeStamp: at, clientX: x, clientY: y }: PointerEvent) => {
      const { press: last } = this;
      this.press = { at, x, y, again: at - last.at < ONE_TAP_MS && Math.hypot(x - last.x, y - last.y) < 40 };
    };
    window.addEventListener('pointerdown', onPress, true);
    window.addEventListener('open-command-palette', onPalette, true);
    this.clock = setInterval(() => { this.now = this.desk.now; this.settle(); }, 20_000);
    void this.desk.start();
    return () => {
      this.phone?.removeEventListener('change', measure);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('open-command-palette', onPalette, true);
      clearInterval(this.clock);
      clearTimeout(this.urlTimer);
      this.desk.stop();
    };
  }

  private draw(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  /** After anything changed: keep a ticket open, then draw. */
  private settle(): void {
    const { desk } = this;
    if (desk.state === 'ready') {
      this.now = desk.now;
      if (this.wantedRef !== null) this.resolveRef(this.wantedRef);
      if (this.cur && !desk.row(this.cur)) this.cur = null;
      if (!this.cur && !this.narrow && !this.missing) {
        const { ids } = this.layout();
        const next = ids.slice(this.lastIndex).find((id) => !this.isDone(id)) ?? ids.find((id) => !this.isDone(id));
        if (next) this.show(next);
      }
      const open = desk.row(this.cur);
      if (open && !document.hidden && (this.opened || !this.narrow)) desk.memory.look(open);
      // A draft can be decided by somebody else while it is open here.
      if ((this.mode === 'edit' || this.mode === 'reject') && open && !open.proposal && desk.thread(open.id) && !draftOf(desk.thread(open.id))) this.mode = this.restMode(open.id);
      document.title = `${viewName(this.view)}${this.view === 'all' || this.view === 'solved' ? '' : ` (${this.counts()[this.view]})`}`;
    }
    this.draw();
  }

  // ---- address ----

  private readUrl(): void {
    const params = new URLSearchParams(location.search);
    const view = params.get('view');
    const ref = /^\/tickets\/([^/]+)/.exec(location.pathname)?.[1];
    this.query = params.get('q') ?? '';
    const before = this.view;
    this.view = isView(view) ? view : 'reply';
    if (before !== this.view) this.forget();
    this.missing = null;
    this.opened = false;
    this.menu = null;
    this.side = false;
    this.wantedRef = null;
    if (ref === 'new') this.menu = 'new';
    else if (ref) this.wantedRef = decodeURIComponent(ref);
    else if (this.narrow) this.cur = null;
  }

  private resolveRef(ref: string): void {
    this.wantedRef = null;
    const row = this.desk.find(ref);
    if (!row) {
      this.missing = ref;
      this.cur = null;
      this.desk.watch(null);
      return;
    }
    // A bare link: open the view the ticket is in.
    if (!new URLSearchParams(location.search).has('view') && !inView(this.view, row, this.desk.me)) {
      this.view = (['approval', 'waiting', 'hold', 'solved', 'all'] as const).find((v) => inView(v, row, this.desk.me)) ?? 'all';
    }
    this.show(row.id);
    this.opened = true;
  }

  private url(): string {
    const params = new URLSearchParams();
    if (this.view !== 'reply') params.set('view', this.view);
    if (this.query) params.set('q', this.query);
    const row = this.opened ? this.desk.row(this.cur) : undefined;
    const search = params.toString();
    return `/tickets${row ? `/${encodeURIComponent(this.desk.refOf(row))}` : ''}${search ? `?${search}` : ''}`;
  }

  /** `push` where the back button should return to; moving on with keys only replaces. */
  private address(how: 'push' | 'replace'): void {
    clearTimeout(this.urlTimer);
    const write = () => {
      const url = this.url();
      if (url !== location.pathname + location.search) window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', url);
    };
    if (how === 'push') write();
    else this.urlTimer = setTimeout(write, 250);
  }

  // ---- what the list shows ----

  counts(): Counts {
    if (this.counted?.version !== this.desk.version) this.counted = { version: this.desk.version, counts: countsOf(this.desk.all(), this.desk.me) };
    return this.counted.counts;
  }

  layout(): Layout {
    const { desk } = this;
    const { newestFirst } = this;
    const base = `${desk.version}|${this.view}|${newestFirst}|${Math.floor(this.now / 20_000)}`;
    const key = `${base}|${this.handledVersion}|${this.query}`;
    if (this.cache?.key === key) return this.cache.layout;
    const test = matcher(this.query, desk.me, this.now);
    if (this.grouped?.key !== base) this.grouped = { key: base, groups: groupsOf(this.view, desk.all(), desk.me, this.now, newestFirst) };
    const { groups } = this.grouped;
    const items: Item[] = [];
    const ids: string[] = [];
    const at = new Map<string, number>();
    const add = (group: Group) => {
      if (group.name) items.push({ kind: 'group', name: group.name, count: group.rows.length, tone: group.tone });
      for (const { id } of group.rows) {
        at.set(id, items.length);
        items.push({ kind: 'row', id });
        ids.push(id);
      }
    };

    const done = [...this.handled].map(([id, what]) => ({ id, what }))
      .filter(({ id }) => { const row = desk.row(id); return row && !inView(this.view, row, desk.me); });
    if (test) {
      const here = groups.flatMap((g) => g.rows).filter(test);
      const known = new Set(here.map((r) => r.id));
      const rest = this.view === 'all' ? [] : desk.all().filter((t) => test(t) && !known.has(t.id));
      if (here.length) add({ name: viewName(this.view), rows: here });
      if (rest.length) add({ name: 'Other tickets', rows: rest });
    } else {
      if (done.length) {
        items.push({ kind: 'group', name: 'Done', count: done.length });
        for (const { id, what } of done.slice(-SHOW_DONE)) {
          at.set(id, items.length);
          items.push({ kind: 'row', id, done: what });
          ids.push(id);
        }
      }
      for (const group of groups) add(group);
    }
    const layout: Layout = { items, ids, at, done, togo: groups.reduce((n, g) => n + g.rows.length, 0) };
    this.cache = { key, layout };
    return layout;
  }

  /** Dealt with by this person in this view, and gone from it. */
  isDone(id: string): boolean {
    if (this.query || !this.handled.has(id)) return false;
    const row = this.desk.row(id);
    return !!row && !inView(this.view, row, this.desk.me);
  }

  private forget(): void {
    this.handled = new Map();
    this.handledVersion++;
    this.selected = new Set();
    this.lastIndex = 0;
  }

  // ---- moving ----

  private restMode(id: string): Mode {
    const { memory } = this.desk;
    if (this.desk.pendingFor(id)) return 'read';
    if (memory.text(id, 'edit') && this.desk.row(id)?.proposal) return 'edit';
    return memory.unsent(id) ?? 'read';
  }

  private show(id: string | null): void {
    if (id !== this.cur) {
      if (this.cur) this.desk.release(this.cur);
      this.ticksOff = new Set();
      this.unfolded = new Set();
      this.cur = id;
      this.mode = id ? this.restMode(id) : 'read';
    }
    this.desk.watch(id);
    if (!id) return;
    const { ids } = this.layout();
    const i = ids.indexOf(id);
    if (i < 0) return;
    this.lastIndex = i;
    // The next two are fetched ahead, so that going on needs no waiting.
    setTimeout(() => { if (this.cur === id) for (const next of ids.slice(i + 1, i + 3)) void this.desk.loadThread(next); }, 120);
  }

  /** Opens a ticket as a step of its own: the back button returns from it. */
  openTicket(id: string): void {
    this.missing = null;
    this.menu = null;
    this.side = false;
    this.show(id);
    if (this.mode === 'read') this.mode = this.restMode(id);
    this.opened = true;
    this.anchor = id;
    this.address('push');
    this.settle();
  }

  /** Somebody stays where they are in their work, unless they want to go on with the new ticket. */
  made(row: DeskRow, open: boolean): void {
    this.close();
    if (open) this.openTicket(row.id);
    else this.desk.say({ text: `#${row.number} is made for ${row.requester.name}.`, tone: 'plain', ticketId: row.id });
  }

  /** On a phone: from the ticket to the list. */
  back(): void {
    this.opened = false;
    this.side = false;
    if (this.narrow) this.show(null);
    this.address('push');
    this.settle();
  }

  goView(view: ViewId, query = ''): void {
    this.view = view;
    this.query = query;
    this.forget();
    this.missing = null;
    this.opened = false;
    this.menu = null;
    this.show(null);
    this.address('push');
    this.wantsFocus = 'list';
    this.settle();
  }

  private newest: boolean | null = null;
  get newestFirst(): boolean { return (this.newest ??= this.desk.memory.newestFirst); }
  sort(newestFirst: boolean): void {
    this.newest = this.desk.memory.newestFirst = newestFirst;
    this.wantsFocus = 'list';
    this.settle();
  }

  private kept: string[] | null = null;
  /** Searches that stand beside the views. */
  get searches(): string[] { return (this.kept ??= this.desk.memory.searches); }
  keepSearch(keep: boolean): void {
    this.desk.memory.keepSearch(this.query.trim(), keep);
    this.kept = null;
    this.wantsFocus = 'list';
    this.draw();
  }

  search(query: string): void {
    this.query = query;
    this.address('replace');
    this.settle();
  }

  move(by: number, extend = false): void {
    const { ids } = this.layout();
    if (!ids.length) return;
    const i = this.cur ? ids.indexOf(this.cur) : -1;
    const to = i < 0 ? Math.min(this.lastIndex, ids.length - 1) : Math.max(0, Math.min(ids.length - 1, i + by));
    if (extend) {
      if (!this.selected.size || !this.anchor) this.anchor = this.cur ?? ids[to];
      this.selectRange(this.anchor, ids[to]);
    }
    this.missing = null;
    this.show(ids[to]);
    this.opened = true;
    this.address('replace');
    this.settle();
  }

  /** What comes after these tickets, before they are dealt with. */
  private after(ids: ReadonlySet<string>): string | null {
    const order = this.layout().ids;
    const free = (id: string) => !ids.has(id) && !this.isDone(id);
    const i = this.cur ? order.indexOf(this.cur) : this.lastIndex;
    return order.slice(Math.max(0, i)).find(free) ?? order.find(free) ?? null;
  }

  /** Do something with tickets; go on to the next when the open one leaves the view or is finished. */
  private finish(ids: string[], what: string, act: () => void, goOn = false): void {
    const next = this.after(new Set(ids));
    const open = this.cur;
    act();
    for (const id of ids) {
      this.handled.delete(id);
      this.handled.set(id, what);
    }
    this.handledVersion++;
    this.selected = new Set();
    this.menu = null;
    this.mode = 'read';
    if (open && ids.includes(open)) {
      const row = this.desk.row(open);
      if (goOn || (row && !this.query && !inView(this.view, row, this.desk.me) && isQueue(this.view))) {
        if (!next) this.lastIndex = 0;
        this.show(next);
        this.address('replace');
        this.wantsFocus = 'list';
      } else this.mode = this.restMode(open);
    } else if (this.narrow && !open) this.opened = false;
    this.settle();
  }

  // ---- choosing several ----

  toggle(id: string): void {
    const next = new Set(this.selected);
    if (!next.delete(id)) next.add(id);
    this.anchor = id;
    this.select(next);
  }

  selectRange(from: string, to: string): void {
    const { ids } = this.layout();
    const [a, b] = [ids.indexOf(from), ids.indexOf(to)].sort((x, y) => x - y);
    if (a >= 0) this.select(new Set(ids.slice(a, b + 1).slice(0, SELECT_AT_MOST)));
  }

  selectAll(): void {
    const { ids } = this.layout();
    this.select(new Set(ids.filter((id) => !this.isDone(id)).slice(0, SELECT_AT_MOST)));
    if (ids.length > SELECT_AT_MOST) this.desk.say({ text: `The first ${SELECT_AT_MOST} are selected.`, tone: 'plain' });
  }

  select(ids: ReadonlySet<string>): void {
    this.selected = ids;
    for (const id of this.selectedDrafts()) void this.desk.loadThread(id);
    this.settle();
  }

  /** The drafts among the selected, in the order of the list. As many as somebody can read in one go. */
  selectedDrafts(): string[] {
    if (this.selected.size < 2) return [];
    return this.layout().ids.filter((id) => this.selected.has(id) && this.desk.row(id)?.proposal).slice(0, READ_AT_ONCE);
  }

  /** On a phone the drafts need the whole screen. */
  readSelected(): void {
    this.opened = true;
    this.settle();
  }

  targets(): string[] {
    return this.selected.size ? [...this.selected] : this.cur ? [this.cur] : [];
  }

  // ---- doing ----

  /** A viewer hears why nothing happens. */
  private stays(): boolean {
    if (this.desk.readOnly) this.desk.say({ text: READ_ONLY, tone: 'plain' });
    return this.desk.readOnly;
  }

  set(edits: Edits, label: string): void {
    if (this.stays()) return;
    const ids = this.targets().filter((id) => this.desk.row(id));
    if (!ids.length) return;
    const what = edits.status ? STATUS_WORD[edits.status].toLowerCase() : edits.assignee ? `to ${firstName(edits.assignee.name)}` : 'changed';
    const about = ids.length > 1 ? `${many(ids.length, 'ticket')}: ${label}` : `#${this.desk.row(ids[0])!.number} ${label}`;
    this.finish(ids, what, () => void this.desk.set(ids, edits, about));
  }

  setStatus(status: Status): void { this.set({ status }, STATUS_WORD[status].toLowerCase()); }
  setPriority(priority: Priority): void { this.set({ priority }, `priority ${PRIORITY_WORD[priority].toLowerCase()}`); }
  assign(assignee: Actor | null): void { this.set({ assignee }, assignee ? `given to ${this.isMe(assignee) ? 'you' : assignee.name}` : 'given to nobody'); }

  toggleTag(tag: string): void {
    const rows = this.targets().map((id) => this.desk.row(id)!).filter(Boolean);
    const has = rows.length > 0 && rows.every((r) => r.tags.includes(tag));
    const keep = this.selected;
    this.set(has ? { removeTags: [tag] } : { addTags: [tag] }, has ? `without ${tag}` : `tagged ${tag}`);
    // More tags may follow.
    this.selected = keep;
    this.menu = 'tags';
    this.draw();
  }

  isMe(actor: Actor | null | undefined): boolean {
    return !!actor && actor.kind === 'person' && (this.desk.me.id ? actor.id === this.desk.me.id : actor.name === this.desk.me.name);
  }

  /** What the screen asks for a decision on, and where: the buttons move when the mode changes, the draft stays the same. */
  private deciding(): { what: string; where: string } {
    if (this.selected.size > 1) return { what: this.selectedDrafts().map((id) => draftOf(this.desk.thread(id))?.id).join(), where: '' };
    const draft = this.mode === 'reply' || this.mode === 'note' ? undefined : draftOf(this.desk.thread(this.cur ?? ''));
    return { what: `${this.cur} ${draft?.id}`, where: this.mode };
  }

  private seen = { what: '', since: 0, where: '', placed: 0 };
  /** The last press with a finger or a mouse, and whether it came right after another at the same place. */
  private press = { at: -Infinity, x: 0, y: 0, again: false };
  /** On a phone: what somebody has scrolled through to its end. */
  private readTo = '';

  /** Called when what is to be decided has been painted, and again when it was out of sight. */
  sees(anew = false): void {
    const { what, where } = this.deciding();
    const now = performance.now();
    if (anew || what !== this.seen.what) this.seen = { what, since: now, where, placed: now };
    else if (where !== this.seen.where) this.seen = { ...this.seen, where, placed: now };
  }

  /** The end of the draft, and of what is set with it, is in sight. */
  reached(): void {
    const { what } = this.deciding();
    if (this.readTo === what) return;
    this.readTo = what;
    this.sees(true);
    this.draw();
  }

  /** On a phone a long draft lies partly out of sight, and nobody approves half of it. Elsewhere it has a place of its own that says so. */
  get readsOn(): boolean {
    return this.narrow && (this.mode === 'read' || this.selected.size > 1) && this.readTo !== this.deciding().what;
  }

  /** A person has had the time to see what they decide, and means it: one press, one decision. */
  private means(press?: Press): boolean {
    const { what, where } = this.deciding();
    const { seen } = this;
    if (seen.what !== what || this.readsOn) return false;
    if (!press || press.detail === 0) return performance.now() - seen.since >= SEEN_MS;
    // The moment of the finger, not of the program, which may have been busy drawing.
    return press.detail === 1 && !this.press.again && seen.where === where && press.timeStamp - seen.placed >= SEEN_MS;
  }

  approve(press?: Press): void {
    if (this.stays()) return;
    if (!this.means(press)) return;
    if (this.selected.size > 1) return this.approveSelected();
    const id = this.targets()[0];
    const thread = id ? this.desk.thread(id) : undefined;
    const draft = draftOf(thread);
    if (!thread || !draft || !this.desk.row(id)?.proposal) return;
    const edits = withoutTicks(thread, draft.edits, this.ticksOff);
    this.finish([id], this.sentWord(thread), () => this.desk.decide('approve', [{ ref: id, action: { type: 'approve', proposalId: draft.id, seen: thread.messages.at(-1)?.id, ...(edits ? { edits } : {}) } }]), true);
  }

  private sentWord(thread: DeskThread | undefined): string {
    return staysHere(thread?.sends, this.desk.sample) ? 'stored' : 'sent';
  }

  private approveSelected(): void {
    const ids = this.selectedDrafts();
    const steps = ids.flatMap((id) => {
      const thread = this.desk.thread(id);
      const draft = draftOf(thread);
      return thread && draft ? [{ ref: id, action: { type: 'approve' as const, proposalId: draft.id, seen: thread.messages.at(-1)?.id } }] : [];
    });
    // Only what was on the screen is approved.
    if (!steps.length || steps.length < ids.length) return;
    this.finish(ids, this.sentWord(this.desk.thread(ids[0])), () => this.desk.decide('approve', steps), true);
  }

  reject(why: string, press?: Press): void {
    const id = this.cur;
    const draft = draftOf(id ? this.desk.thread(id) : undefined);
    if (!id || !draft || !this.means(press)) return;
    this.desk.memory.keep(id, 'edit', '');
    const mine = why === ANSWER_MYSELF;
    if (mine) {
      void this.desk.reject(id, draft.id, 'A person answers this.');
      this.write('reply');
      return;
    }
    this.finish([id], 'rejected', () => void this.desk.reject(id, draft.id, why), true);
    this.desk.say({ text: 'Draft rejected.', tone: 'plain' });
  }

  write(mode: 'reply' | 'note' | 'edit' | 'reject'): void {
    if (this.stays()) return;
    const row = this.desk.row(this.cur);
    if (!row || row.outgoing) return;
    if ((mode === 'edit' || mode === 'reject') && !draftOf(this.desk.thread(row.id))) return;
    this.selected = new Set();
    this.mode = mode;
    this.wantsFocus = 'composer';
    this.opened = true;
    this.settle();
  }

  /** Every keystroke in a text field of the ticket. */
  typed(id: string, kind: TextKind, text: string): void {
    if (this.desk.memory.keep(id, kind, text, this.desk.row(id)?.lastAt)) this.draw();
    if (text.trim()) this.desk.writing(id);
  }

  send(text: string, status?: Status, press?: Press): void {
    const id = this.cur;
    const thread = id ? this.desk.thread(id) : undefined;
    const body = text.trim();
    if (!id || !thread || !body || !this.means(press)) return;
    if (this.mode === 'note') {
      void this.desk.note(id, body).then((ok) => { if (ok && this.cur === id && this.mode === 'note') { this.mode = this.restMode(id); this.settle(); } });
      this.wantsFocus = 'list';
      return;
    }
    const gaps = unfilled(body);
    if (gaps.length) {
      this.desk.say({ text: `Not sent: ${gaps.join(' and ')} ${gaps.length > 1 ? 'are' : 'is'} not filled in.`, tone: 'bad' }, 0);
      return;
    }
    const seen = thread.messages.at(-1)?.id;
    if (this.mode === 'edit') {
      const draft = draftOf(thread);
      if (!draft) return;
      const edits = withoutTicks(thread, draft.edits, this.ticksOff);
      this.finish([id], body === draft.body ? this.sentWord(thread) : 'edited', () => this.desk.decide('edit', [{ ref: id, action: { type: 'approve', proposalId: draft.id, body, seen, ...(edits ? { edits } : {}) } }]), true);
      return;
    }
    this.finish([id], status === 'solved' ? 'solved' : this.sentWord(thread), () => this.desk.decide('reply', [{ ref: id, action: { type: 'reply', body, seen, ...(status ? { edits: { status } } : {}) } }]), true);
  }

  /** Who wrote to or for the customer while this person was writing. */
  crossedBy(id: string, kind: TextKind): string | null {
    const since = this.desk.memory.begunAt(id, kind);
    if (!since) return null;
    return this.desk.thread(id)?.messages.findLast((x) => x.kind === 'reply' && x.at > since && !this.isMe(x.from))?.from.name ?? null;
  }

  /** Out of the text field: once keeps the text in sight, twice shows the draft again. */
  leaveText(): void {
    if (!this.cur) return;
    const focused = document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement;
    const kept = this.mode !== 'reject' && this.mode !== 'read' && this.desk.memory.text(this.cur, this.mode).trim() !== '';
    if (!focused || !kept) this.mode = 'read';
    if (!kept) this.desk.release(this.cur);
    this.wantsFocus = 'list';
    this.settle();
  }

  /** Puts the text field away; what is in it stays. */
  stopWriting(): void {
    this.mode = 'read';
    this.close('list');
  }

  focus(place: Place): void {
    this.wantsFocus = place;
    this.draw();
  }

  /** Once per focus asked for. */
  takeFocus(): Place | null {
    const place = this.wantsFocus;
    this.wantsFocus = null;
    return place;
  }

  undo(): void {
    const taken = this.desk.undo();
    if (!taken) {
      this.desk.say({ text: 'There is nothing to take back.', tone: 'plain' });
      return;
    }
    if (taken.ids.length === 1) {
      this.show(taken.ids[0]);
      this.opened = true;
      this.mode = this.restMode(taken.ids[0]);
      this.address('replace');
    } else if (taken.out) {
      this.selected = new Set(taken.ids);
    }
    this.settle();
  }

  async askAgent(): Promise<void> {
    if (this.stays()) return;
    const id = this.cur;
    if (!id || this.asking.has(id) || this.desk.row(id)?.proposal) return;
    this.asking = new Set(this.asking).add(id);
    this.draw();
    const problem = await this.desk.askAgent(id);
    const left = new Set(this.asking);
    left.delete(id);
    this.asking = left;
    if (problem) this.desk.say({ text: problem, tone: 'plain' });
    this.settle();
  }

  tick(key: string): void {
    const next = new Set(this.ticksOff);
    if (!next.delete(key)) next.add(key);
    this.ticksOff = next;
    this.draw();
  }

  unfold(key: string): void {
    const next = new Set(this.unfolded);
    if (!next.delete(key)) next.add(key);
    this.unfolded = next;
    this.draw();
  }

  toggleSide(): void {
    if (this.narrow || matchMedia('(max-width: 1180px)').matches) this.side = !this.side;
    else this.desk.memory.folded = !this.desk.memory.folded;
    this.draw();
  }

  // ---- menus ----

  open(menu: MenuKind, at: DOMRect | null = null): void {
    if (this.desk.state !== 'ready') return;
    const about = menu === 'status' || menu === 'priority' || menu === 'assign' || menu === 'tags';
    if ((about || menu === 'new' || menu === 'canned') && this.stays()) return;
    if (about && !this.targets().length) return;
    if (menu === 'palette' || menu === 'canned') void this.loadExtras();
    const from = document.activeElement;
    // From one menu to the next: the way back stays the same.
    if (!from?.closest('.menu, .pal, .sheet')) this.cameFrom = from?.closest('.comp') ? 'composer' : from?.closest<HTMLElement>('[data-place]')?.dataset.place as Place ?? 'list';
    this.menu = menu;
    this.menuAt = at;
    // The menu has the focus now. Whatever wanted it a moment ago would type into the reply underneath.
    this.wantsFocus = null;
    this.draw();
  }

  close(focus: Place = this.cameFrom): void {
    if (this.menu === 'new' && location.pathname === '/tickets/new') this.address('replace');
    if (this.menu === 'new' && this.desk.memory.form.who + this.desk.memory.form.subject + this.desk.memory.form.body) this.desk.say({ text: 'The new ticket is kept. C opens it again.', tone: 'plain' });
    this.menu = null;
    this.wantsFocus = focus;
    this.settle();
  }

  async read(source: Source): Promise<void> {
    this.reading = { source, article: null };
    this.open('article');
    try {
      const { articles } = (await (await fetch('/api/desk/articles')).json()) as { articles: Article[] };
      this.reading = { source, article: articles.find((a) => a.id === source.id || a.title === source.title) ?? null };
    } catch { /* the quote alone is shown */ }
    this.draw();
  }

  /** Canned responses and macros: not on the sample desk, and only when somebody asks. */
  private async loadExtras(): Promise<void> {
    if (this.extrasLoaded || this.desk.sample) return;
    this.extrasLoaded = true;
    const get = async <T>(url: string): Promise<T | null> => {
      try { const res = await fetch(url); return res.ok ? ((await res.json()) as T) : null; } catch { return null; }
    };
    const [canned, macros] = await Promise.all([
      get<{ cannedResponses: CannedResponse[] }>('/api/canned-responses'), get<{ macros: Macro[] }>('/api/macros?enabled=true'),
    ]);
    this.canned = canned?.cannedResponses ?? [];
    this.macros = (macros?.macros ?? []).filter((m) => m.enabled !== false && m.actions.some((a) => a.type !== 'assign_group' && a.type !== 'set_custom_field'));
    this.extras++;
    this.draw();
  }

  fill(template: string): string {
    const row = this.desk.row(this.cur);
    if (!row) return template;
    return resolveMergeVariables(template, {
      customer: { name: row.requester.name, email: row.requester.email, phone: row.requester.phone },
      ticket: { id: row.number, externalId: row.number, subject: row.subject, status: row.status, priority: row.priority, createdAt: row.createdAt },
      agent: { name: this.desk.me.name },
    });
  }

  private runMacro(macro: Macro): void {
    const id = this.cur;
    if (!id) return;
    const edits: Edits = {};
    const replies: string[] = [];
    for (const { type, value = '' } of macro.actions) {
      if (type === 'set_status') edits.status = value as Status;
      else if (type === 'set_priority') edits.priority = value as Priority;
      else if (type === 'add_tag') (edits.addTags ??= []).push(value);
      else if (type === 'remove_tag') (edits.removeTags ??= []).push(value);
      else if (type === 'assign') edits.assignee = value ? this.desk.people.find((p) => p.id === value || p.name === value) : null;
      else if (type === 'add_note') void this.desk.note(id, this.fill(value));
      else if (type === 'add_reply') replies.push(this.fill(value));
    }
    if (replies.length) {
      this.typed(id, 'reply', [this.desk.memory.text(id, 'reply'), ...replies].filter(Boolean).join('\n\n'));
      this.write('reply');
    }
    if (Object.keys(edits).length) this.set(edits, `macro ${macro.name}`);
  }

  // ---- everything that can be done ----

  commands(): Command[] {
    const { desk } = this;
    const row = desk.row(this.cur);
    const some = this.targets().length > 0;
    const draft = !!row?.proposal && !!draftOf(desk.thread(row.id));
    const several = this.selected.size > 1 && this.selectedDrafts().length > 0;
    const group = 'Ticket' as const;
    const go = (name: string, href: string): Command => ({ name, group: 'Go to', can: !desk.sample || href === '/customers' || href === '/kb', run: () => this.navigate(href) });
    return [
      { group, name: several ? `Approve ${this.selectedDrafts().length} drafts` : approveWord(desk.thread(row?.id ?? '')?.sends, desk.sample), keys: 'A', can: draft || several, run: () => this.approve() },
      { group, name: 'Edit the draft', keys: 'E', can: draft, run: () => this.write('edit') },
      { group, name: 'Reject the draft', keys: 'Del', can: draft, run: () => this.write('reject') },
      { group, name: 'Reply', keys: 'R', can: !!row, run: () => this.write('reply') },
      { group, name: 'Write a note', keys: 'N', can: !!row, run: () => this.write('note') },
      ...(desk.sample ? [] : [{ group, name: 'Canned response', can: !!row && !row.outgoing, run: () => { this.write('reply'); this.open('canned'); } }]),
      { group, name: 'Ask an agent for a draft', keys: 'D', can: !!row && !row.proposal, run: () => void this.askAgent() },
      { group, name: 'Set status', keys: 'S', can: some, run: () => this.open('status') },
      { group, name: 'Set priority', keys: 'P', can: some, run: () => this.open('priority') },
      { group, name: 'Assign', keys: 'I', can: some, run: () => this.open('assign') },
      { group, name: 'Tags', keys: 'T', can: some, run: () => this.open('tags') },
      { group, name: 'Unfold older messages', keys: 'O', can: !!row, run: () => this.unfold('*') },
      { group, name: 'Show or fold the customer', keys: ']', can: !!row, run: () => this.toggleSide() },
      { group, name: 'Copy link', can: !!row, run: () => void navigator.clipboard?.writeText(`${location.origin}/tickets/${desk.refOf(row!)}`).then(() => desk.say({ text: 'Link copied.', tone: 'plain' })) },
      ...(desk.sample ? [] : [{ group, name: desk.me.id ? 'Merge, split, side conversations, issues' : 'Merge with another ticket, issues', can: !!row, run: () => this.navigate(`/tickets/${encodeURIComponent(row!.id)}/more`) }]),
      { group: 'List', name: 'Next ticket', keys: 'J', can: true, run: () => this.move(1) },
      { group: 'List', name: 'Previous ticket', keys: 'K', can: true, run: () => this.move(-1) },
      { group: 'List', name: 'Read the open ticket', keys: 'Enter', can: !!row, run: () => { this.wantsFocus = 'ticket'; this.opened = true; this.address('push'); this.settle(); } },
      { group: 'List', name: 'Select', keys: 'X', can: !!row, run: () => this.toggle(this.cur!) },
      { group: 'List', name: 'Select more', keys: 'Shift J', can: !!row, run: () => this.move(1, true) },
      { group: 'List', name: 'Select all', keys: 'Ctrl A', can: true, run: () => this.selectAll() },
      { group: 'List', name: 'Search', keys: '/', can: true, run: () => { this.menu = null; this.wantsFocus = 'search'; this.draw(); } },
      { group: 'List', name: this.newestFirst ? 'Most urgent first' : 'Newest first', can: true, run: () => this.sort(!this.newestFirst) },
      ...(this.query.trim() ? [{ group: 'List' as const, name: this.searches.includes(this.query.trim()) ? 'Forget this search' : 'Keep this search as a view', can: true, run: () => this.keepSearch(!this.searches.includes(this.query.trim())) }] : []),
      { group: 'Desk', name: 'Take the last thing back', keys: 'Z', can: true, run: () => this.undo() },
      { group: 'Desk', name: 'New ticket', keys: 'C', can: true, run: () => this.open('new') },
      { group: 'Desk', name: 'What agents may do', can: true, run: () => this.open('policy') },
      { group: 'Desk', name: 'All commands', keys: 'Ctrl K', can: true, run: () => this.open('palette') },
      { group: 'Desk', name: 'All keys', keys: '?', can: true, run: () => this.open('help') },
      ...VIEWS.map((v, i): Command => ({ group: 'Views', name: v.name, keys: String(i + 1), can: true, run: () => this.goView(v.id) })),
      ...(row ? this.macros : []).map((m): Command => ({ group: 'Macros', name: `Macro: ${m.name}`, can: true, run: () => this.runMacro(m) })),
      go('Customers', '/customers'), go('Articles', '/kb'), go('Rules', '/rules'), go('Canned responses and macros', '/automation/replies'), go('Reports', '/reports'), go('Import tickets', '/import'), go('Settings', '/settings'),
    ];
  }

  do(keys: string): void {
    const command = this.commands().find((c) => c.keys === keys);
    if (command?.can) command.run();
  }

  private key(e: KeyboardEvent): void {
    // Nobody else on the page moves by arrows, except a certain sequence of them that opens something (src/EasterEgg).
    const mine = () => { e.preventDefault(); if (!e.key.startsWith('Arrow')) e.stopImmediatePropagation(); };
    const target = e.target instanceof HTMLElement ? e.target : document.body;
    const typing = target.matches('textarea, select, [contenteditable=true], input:not([type=checkbox]):not([type=radio])');
    const command = e.metaKey || e.ctrlKey;
    if (command && !e.altKey && e.key.toLowerCase() === 'k') {
      mine();
      if (this.menu === 'palette') this.close();
      else this.open('palette');
      return;
    }
    // An open menu or a text field deals with its keys itself.
    if (this.menu || typing) return;
    if (command && !e.altKey && !e.shiftKey && (e.key === 'a' || e.key === 'z')) {
      mine();
      if (e.repeat) return;
      return e.key === 'a' ? this.selectAll() : this.undo();
    }
    if (command || e.altKey || this.desk.state !== 'ready') return;

    // G and a letter goes to another page (KeyboardShortcuts); that letter is not for us.
    if (e.key === 'g') { this.chordUntil = Date.now() + 1_000; return; }
    if (Date.now() < this.chordUntil) { this.chordUntil = 0; return; }

    const onButton = target.closest('button, a, summary, input') !== null;
    if (onButton && (e.key === 'Enter' || e.key === ' ')) {
      // A browser presses the button again for every repeat of a key that is held.
      if (e.repeat) e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const inText = target.closest('.ib-scroll') !== null;
    if (inText && /^(Arrow|Page|Home|End| )/.test(e.key)) return;

    const page = 15;
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, j: 1, k: -1, J: 1, K: -1, PageDown: page, PageUp: -page, Home: -Infinity, End: Infinity };
    if (e.key in moves) { mine(); return this.move(moves[e.key], e.shiftKey); }
    if (e.key === 'Escape') {
      // News or the account is open beside the inbox: that closes first.
      if (document.querySelector('.pop')) return;
      mine();
      if (this.selected.size) this.select(new Set());
      else if (this.mode !== 'read') this.leaveText();
      else if (this.query) this.search('');
      else if (this.side) this.toggleSide();
      else if (this.narrow && this.opened) this.back();
      else { this.wantsFocus = 'list'; this.desk.hush(); this.draw(); }
      return;
    }
    if (e.key === ' ') {
      mine();
      // In the order of reading: the conversation, then the draft.
      const boxes = [...document.querySelectorAll('.ib-scroll')];
      const box = e.shiftKey ? boxes.reverse().find((b) => b.scrollTop > 0) : boxes.find((b) => b.scrollHeight - b.scrollTop - b.clientHeight > 12);
      box?.scrollBy({ top: (e.shiftKey ? -0.8 : 0.8) * box.clientHeight });
      return;
    }
    const key = e.key === 'Backspace' || e.key === 'Delete' ? 'Del' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const found = this.commands().find((c) => c.keys === key);
    if (!found) return;
    mine();
    // Only moving goes on while a key is held.
    if (found.can && !e.repeat) found.run();
  }
}

export const ANSWER_MYSELF = 'I answer myself';
