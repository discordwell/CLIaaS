/** Which tickets a view shows, in which groups and order, and what a search finds. No React, no network. */

import { byUrgency, dueFor, needsReply, type Due } from '@/lib/desk/due';
import { searchable } from '@/lib/desk/searchable';
import { PRIORITIES, STATUSES, type Actor, type DeskRow, type Policy } from '@/lib/desk/types';
import { isMe } from './words';

export const VIEWS = [
  { id: 'reply', name: 'Needs a reply', empty: 'Nobody is waiting for an answer.' },
  { id: 'approval', name: 'For approval', empty: 'No agent is waiting for you.' },
  { id: 'mine', name: 'Mine', empty: 'You have no tickets. Press I on a ticket to take it.' },
  { id: 'unassigned', name: 'Unassigned', empty: 'Every open ticket has somebody.' },
  { id: 'waiting', name: 'Waiting for customer', empty: 'No customer owes you an answer.' },
  { id: 'hold', name: 'On hold', empty: 'Nothing is on hold.' },
  { id: 'solved', name: 'Solved', empty: 'Nothing is solved yet.' },
  { id: 'all', name: 'All', empty: 'There are no tickets.' },
] as const;

export type ViewId = (typeof VIEWS)[number]['id'];
export const isView = (id: string | null): id is ViewId => VIEWS.some((v) => v.id === id);
export const viewName = (id: ViewId): string => VIEWS.find((v) => v.id === id)!.name;

/** Views that are worked through until nothing is left. */
export const isQueue = (id: ViewId): boolean => id === 'reply' || id === 'approval' || id === 'mine' || id === 'unassigned';

const done = (t: DeskRow): boolean => t.status === 'solved' || t.status === 'closed';
/** We spoke last. Open tickets with our answer count too, otherwise nobody would find them again. */
const waiting = (t: DeskRow): boolean => t.status === 'pending' || (t.status === 'open' && t.lastFrom === 'us');

export function inView(id: ViewId, t: DeskRow, me: Actor): boolean {
  switch (id) {
    case 'reply': return needsReply(t);
    case 'approval': return !done(t) && (t.proposal !== null || t.handoff !== null);
    case 'mine': return !done(t) && isMe(t.assignee, me);
    case 'unassigned': return !done(t) && t.assignee === null;
    case 'waiting': return waiting(t);
    case 'hold': return t.status === 'on_hold';
    case 'solved': return done(t);
    case 'all': return true;
  }
}

let replyWithin: Policy['replyWithin'];

/** The page shows one desk. Its reply times come with the tickets, and `late` means the same here as in the reports. */
export const keepReplyTimes = (times: Policy['replyWithin']): void => { replyWithin = times; };

export const dueHere = (t: DeskRow, now: number): Due | null => dueFor(t, now, replyWithin);

export interface Group { name: string; tone?: 'late'; rows: DeskRow[] }

export const newest = (a: DeskRow, b: DeskRow): number => (a.lastAt > b.lastAt ? -1 : a.lastAt < b.lastAt ? 1 : 0);

/** Groups by name, in the order the names are given; the first `urgentFirst` of them in the order of answering. */
function split(rows: DeskRow[], names: string[], which: (t: DeskRow) => number, urgentFirst = names.length): Group[] {
  const parts: DeskRow[][] = names.map(() => []);
  for (const t of rows) parts[which(t)].push(t);
  return names.map((name, i) => ({ name, rows: i < urgentFirst ? parts[i].sort(byUrgency) : parts[i] })).filter((g) => g.rows.length);
}

/** `all` comes newest first and stays so where nothing is urgent, or where somebody wants it so. */
export function groupsOf(id: ViewId, all: readonly DeskRow[], me: Actor, now: number, newestFirst = false): Group[] {
  const rows = all.filter((t) => inView(id, t, me));
  if (newestFirst) return rows.length ? [{ name: 'Newest first', rows }] : [];
  switch (id) {
    case 'reply':
      return split(rows, ['Late', 'Due within the hour', 'Later', 'Came in old with the import'], (t) => ({ late: 0, soon: 1, later: 2, old: 3 })[dueHere(t, now)!.state])
        .map((g) => (g.name === 'Late' ? { ...g, tone: 'late' as const } : g));
    case 'approval':
      return split(rows, ['Drafts', 'Handed over'], (t) => (t.proposal ? 0 : 1));
    case 'mine':
    case 'unassigned':
      return split(rows, ['Needs a reply', 'Waiting for customer', 'On hold'], (t) => (needsReply(t) ? 0 : t.status === 'on_hold' ? 2 : 1), 1);
    default:
      return rows.length ? [{ name: '', rows }] : [];
  }
}

export type Counts = Record<ViewId, number>;

export function countsOf(all: readonly DeskRow[], me: Actor): Counts {
  const counts = Object.fromEntries(VIEWS.map((v) => [v.id, 0])) as Counts;
  for (const t of all) for (const v of VIEWS) if (inView(v.id, t, me)) counts[v.id]++;
  return counts;
}

// ---- search ----

/** What a row can be found by. A changed row is a new object, so this never gets old. */
const haystacks = new WeakMap<DeskRow, string>();

function haystack(t: DeskRow): string {
  let hay = haystacks.get(t);
  if (hay === undefined) {
    const { name, email = '', company = '' } = t.requester;
    hay = searchable(`#${t.number}\n${t.subject}\n${name}\n${email}\n${company}\n${t.tags.join('\n')}\n${t.snippet}`);
    haystacks.set(t, hay);
  }
  return hay;
}

/** Gets ten thousand rows ready while nobody waits, so that the first letter is as quick as the next. */
export function readyToSearch(rows: readonly DeskRow[]): void {
  if (typeof requestIdleCallback === 'undefined') return;
  let at = 0;
  const some = (idle: IdleDeadline): void => {
    while (at < rows.length && idle.timeRemaining() > 2) for (const end = Math.min(rows.length, at + 50); at < end; at++) haystack(rows[at]);
    if (at < rows.length) requestIdleCallback(some);
  };
  requestIdleCallback(some);
}

type Test = (t: DeskRow) => boolean;

const IS: Record<string, (me: Actor, now: number) => Test> = {
  late: (_, now) => (t) => dueHere(t, now)?.state === 'late',
  mine: (me) => (t) => isMe(t.assignee, me),
  unassigned: () => (t) => t.assignee === null,
  waiting: () => waiting,
  hold: () => (t) => t.status === 'on_hold',
  unsent: () => (t) => !!t.unsent,
  writing: (_, now) => (t) => t.claim !== null && Date.parse(t.claim.until) > now,
};

function testFor(word: string, me: Actor, now: number): Test {
  const [, key, value] = /^(tag|from|to|is|has|on):(.*)$/.exec(word) ?? [];
  if (!key || !value) return (t) => haystack(t).includes(word);
  switch (key) {
    case 'tag': return (t) => t.tags.some((tag) => searchable(tag).startsWith(value));
    case 'from': return ({ requester: r }) => searchable(`${r.name}\n${r.email ?? ''}\n${r.company ?? ''}`).includes(value);
    case 'to': return (t) => (value === 'me' ? isMe(t.assignee, me) : value === 'nobody' ? !t.assignee : searchable(t.assignee?.name ?? '').includes(value) && !!t.assignee);
    case 'has': return (t) => ('draft'.startsWith(value) ? t.proposal !== null : 'handover'.startsWith(value) ? t.handoff !== null : false);
    case 'on': return (t) => (t.source ?? 'cliaas').startsWith(value) || t.channel.startsWith(value);
    default: {
      const known = IS[value];
      if (known) return known(me, now);
      return (t) => PRIORITIES.some((p) => p === value && t.priority === p) || STATUSES.some((s) => s === value && t.status === s);
    }
  }
}

/** Words in quotes stay together; every word has to fit. */
export function matcher(query: string, me: Actor, now: number): Test | null {
  const words = [...searchable(query.replace(/[“”„«»]/g, '"')).matchAll(/((?:tag|from|to|is|has|on):)?(?:"([^"]*)"?|(\S+))/g)]
    .map((m) => (m[1] ?? '') + (m[2] ?? m[3] ?? '')).filter(Boolean);
  if (!words.length) return null;
  const tests = words.map((w) => testFor(w, me, now));
  return tests.length === 1 ? tests[0] : (t) => tests.every((test) => test(t));
}
