/** What the reports show, counted from what happened on the desk. No storage, no estimates. */

import { byUrgency, dueFor, needsReply } from './due';
import type { Activity, Actor, DeskRow, Priority } from './types';

export interface Who {
  actor: Actor;
  replies: number;
  tickets: number;
  /** Minutes; null when none of these replies ended a wait. */
  wait: number | null;
  /** Agents: what became of the drafts. People: drafts they sent for an agent. */
  asWritten: number;
  edited: number;
  rejected: number;
}

export interface Stats {
  days: number;
  /** One entry per day, or per hour when it is only about today. Label: `2026-06-15` or `14`. */
  steps: Array<{ at: string; came: number; people: number; agents: number }>;
  came: number;
  replies: number;
  /** Tickets with a reply of ours. */
  answered: number;
  solved: number;
  /** From a customer's first unanswered message to our reply, in minutes. */
  wait: { count: number; median: number | null; ninety: number | null; inTime: number };
  who: Who[];
  drafts: { asWritten: number; edited: number; rejected: number; waiting: number };
  rejected: Array<{ number: string; subject: string; actor: string; why?: string; at: string }>;
  tags: Array<{ tag: string; count: number }>;
  now: {
    /** Tickets on this desk at all. */
    tickets: number;
    needsReply: number;
    drafts: number;
    handedOver: number;
    late: number;
    /** The most pressing ones. */
    latest: Array<{ number: string; subject: string; who: string; over: number; assignee: string | null }>;
  };
}

const at = (sorted: number[], share: number): number | null => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] : null);
const median = (values: number[]): number | null => at([...values].sort((a, b) => a - b), 0.5);

export function countStats(input: {
  rows: DeskRow[]; activity: Activity; days: number; timeZone: string; now: Date; replyWithin?: Record<Priority, number>;
  /** Who works here now, under their present names. */
  team?: Actor[];
}): Stats {
  const { rows, activity, days, timeZone, now, replyWithin, team = [] } = input;
  const hourly = days === 1;
  const calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' });
  const dayOf = (iso: string | Date) => calendar.format(new Date(iso));

  const today = dayOf(now);
  const wanted: string[] = [];
  // Noon, so that a day of 23 or 25 hours is not counted twice or left out.
  for (let d = Date.parse(`${today}T12:00:00Z`), i = 0; i < days; i++, d -= 86_400_000) wanted.unshift(new Date(d).toISOString().slice(0, 10));
  const inside = new Set(wanted);
  const within = (iso: string) => inside.has(dayOf(iso));

  const steps = new Map((hourly ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : wanted).map((label) => [label, { at: label, came: 0, people: 0, agents: 0 }]));
  const stepOf = (iso: string) => steps.get(hourly ? clock.format(new Date(iso)) : dayOf(iso))!;

  const ticket = new Map(rows.map((r) => [r.id, r]));
  const tags = new Map<string, number>();
  let came = 0;
  for (const row of rows) {
    if (!within(row.createdAt)) continue;
    came++;
    stepOf(row.createdAt).came++;
    for (const tag of row.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  }

  interface Tally extends Omit<Who, 'tickets' | 'wait'> { tickets: Set<string>; waits: number[] }
  const people = new Map<string, Tally>();
  // A person is who they are also under a new name; of an agent the id is only one run of it.
  const byId = new Map(team.flatMap((p) => (p.kind === 'person' && p.id ? [[p.id, p.name]] : [])));
  const byName = new Map([...byId].map(([id, name]) => [name, id]));
  const tally = (actor: Actor): Tally => {
    const id = actor.kind === 'person' ? actor.id ?? byName.get(actor.name) : undefined;
    const key = `${actor.kind}:${id ?? actor.name}`;
    const known = people.get(key);
    if (known) return known;
    const fresh: Tally = { actor: { kind: actor.kind, name: (id && byId.get(id)) ?? actor.name }, replies: 0, tickets: new Set(), waits: [], asWritten: 0, edited: 0, rejected: 0 };
    people.set(key, fresh);
    return fresh;
  };

  const asked = new Map<string, string>();
  const answered = new Set<string>();
  const waits: number[] = [];
  let replies = 0;
  let inTime = 0;
  for (const m of [...activity.messages].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
    const row = ticket.get(m.ticketId);
    if (!row || m.kind !== 'reply') continue;
    if (m.from.kind === 'customer') {
      if (!asked.has(m.ticketId)) asked.set(m.ticketId, m.at);
      continue;
    }
    if (m.from.kind !== 'person' && m.from.kind !== 'agent') continue;
    const since = asked.get(m.ticketId);
    asked.delete(m.ticketId);
    if (!within(m.at)) continue;
    replies++;
    answered.add(m.ticketId);
    stepOf(m.at)[m.from.kind === 'agent' ? 'agents' : 'people']++;
    const who = tally(m.from);
    who.replies++;
    who.tickets.add(m.ticketId);
    if (since) {
      const minutes = (Date.parse(m.at) - Date.parse(since)) / 60_000;
      waits.push(minutes);
      who.waits.push(minutes);
      if (replyWithin && minutes <= (replyWithin[row.priority] ?? replyWithin.normal)) inTime++;
    }
  }
  waits.sort((a, b) => a - b);

  const drafts = { asWritten: 0, edited: 0, rejected: 0, waiting: 0 };
  const rejected: Stats['rejected'] = [];
  for (const p of activity.proposals) {
    // What an agent sent by itself was never a draft for somebody.
    if (!p.decidedBy || !p.decidedAt || !within(p.decidedAt) || p.decidedBy.kind === 'agent') continue;
    const outcome = p.state === 'sent' ? (p.sentBody ? 'edited' : 'asWritten') : p.state === 'rejected' ? 'rejected' : null;
    if (!outcome) continue;
    drafts[outcome]++;
    tally(p.actor)[outcome]++;
    tally(p.decidedBy)[outcome]++;
    const row = ticket.get(p.ticketId);
    if (outcome === 'rejected' && row) rejected.push({ number: row.number, subject: row.subject, actor: p.actor.name, why: p.rejectedBecause, at: p.decidedAt });
  }
  drafts.waiting = rows.filter((r) => r.proposal).length;

  const late = rows.flatMap((row) => {
    const due = dueFor(row, now.getTime(), replyWithin);
    return due?.state === 'late' ? [{ row, over: -due.left }] : [];
  }).sort((a, b) => byUrgency(a.row, b.row));

  return {
    days,
    steps: [...steps.values()],
    came,
    replies,
    answered: answered.size,
    solved: new Set(activity.events.filter((e) => e.type === 'status' && (e.to === 'solved' || (e.to === 'closed' && e.from !== 'solved')) && within(e.at)).map((e) => e.ticketId)).size,
    wait: { count: waits.length, median: median(waits), ninety: at(waits, 0.9), inTime },
    who: [...people.values()]
      .map(({ waits: own, tickets, ...t }) => ({ ...t, tickets: tickets.size, wait: median(own) }))
      .sort((a, b) => b.replies - a.replies || a.actor.name.localeCompare(b.actor.name)),
    drafts,
    rejected: rejected.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10),
    tags: [...tags].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)).slice(0, 10),
    now: {
      tickets: rows.length,
      needsReply: rows.filter(needsReply).length,
      drafts: drafts.waiting,
      handedOver: rows.filter((r) => r.handoff).length,
      late: late.length,
      latest: late.slice(0, 8).map(({ row, over }) => ({ number: row.number, subject: row.subject, who: row.requester.name, over, assignee: row.assignee?.name ?? null })),
    },
  };
}
