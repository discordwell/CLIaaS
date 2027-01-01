/**
 * The rules of the desk, without any storage: given a ticket as it is now and
 * what somebody wants to do, say which `Change` follows.
 */

import { isNoName } from './customers';
import { cameOld } from './due';
import {
  PRIORITIES, STATUSES,
  type Action, type ActResult, type Actor, type Brought, type Change, type DeskEvent, type DeskMessage,
  type DeskThread, type Edits, type Hold, type Outgoing, type Policy, type Proposal,
} from './types';

const CLAIM_MINUTES = 10;
const MAX_BODY = 60_000;

const MAX_HOLD_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The inbox uses these rules too, and a browser knows no `randomUUID` on a desk reached over plain http. */
export const newId = (): string => crypto.randomUUID?.()
  ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16));

const QUIET = new Set<DeskEvent['type']>(['claim', 'release', 'hold', 'withdraw', 'imported']);
/** Who has a ticket in hand, or may still think again, is no news about the ticket, and coming in does not make it younger. */
export const isNews = (c: Change): boolean => !!c.message || !!c.delivered || c.events.some((e) => !QUIET.has(e.type));

export const isDue = (o: Outgoing, now: number): boolean => Date.parse(o.goesAt) <= now;

const refuse = (code: 'invalid' | 'conflict', error: string, newer?: DeskMessage[]): ActResult =>
  ({ ok: false, code, error, ...(newer ? { newer } : {}) });

export function samePerson(a: Actor | null | undefined, b: Actor | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  if (a.kind !== b.kind) return false;
  return a.id && b.id ? a.id === b.id : a.name === b.name;
}

/** A claim that has run out is no claim. */
export function liveClaim<T extends { until: string } | null>(claim: T, now: Date): T | null {
  return claim && new Date(claim.until) > now ? claim : null;
}

/** Turn wished edits into a patch and the history lines for what really changes. */
function applyEdits(
  thread: DeskThread, edits: Edits | undefined, event: (e: Omit<DeskEvent, 'id' | 'ticketId' | 'at' | 'actor'>) => DeskEvent, why?: string,
): { patch: NonNullable<Change['patch']>; events: DeskEvent[]; error?: string } {
  const { ticket } = thread;
  const patch: NonNullable<Change['patch']> = {};
  const events: DeskEvent[] = [];
  if (!edits) return { patch, events };

  if (edits.status !== undefined) {
    if (!STATUSES.includes(edits.status)) return { patch, events, error: `Status must be one of: ${STATUSES.join(', ')}.` };
    if (edits.status !== ticket.status) {
      patch.status = edits.status;
      events.push(event({ type: 'status', from: ticket.status, to: edits.status, why }));
    }
  }
  if (edits.priority !== undefined) {
    if (!PRIORITIES.includes(edits.priority)) return { patch, events, error: `Priority must be one of: ${PRIORITIES.join(', ')}.` };
    if (edits.priority !== ticket.priority) {
      patch.priority = edits.priority;
      events.push(event({ type: 'priority', from: ticket.priority, to: edits.priority, why }));
    }
  }
  if (edits.assignee !== undefined && !samePerson(edits.assignee, ticket.assignee)) {
    patch.assignee = edits.assignee;
    events.push(event({ type: 'assign', from: ticket.assignee?.name ?? null, to: edits.assignee?.name ?? null, was: ticket.assignee, why }));
  }
  if (edits.addTags?.length || edits.removeTags?.length) {
    const clean = (tags: string[] = []) => tags.map((t) => t.trim()).filter(Boolean);
    const gone = new Set(clean(edits.removeTags).map((t) => t.toLowerCase()));
    const have = new Set(ticket.tags.map((t) => t.toLowerCase()));
    const added = clean(edits.addTags).filter((t, i, all) => !have.has(t.toLowerCase()) && all.indexOf(t) === i);
    const removed = ticket.tags.filter((t) => gone.has(t.toLowerCase()));
    if (added.length || removed.length) {
      patch.tags = [...ticket.tags.filter((t) => !gone.has(t.toLowerCase())), ...added];
      events.push(event({ type: 'tags', from: removed.join(', ') || null, to: added.join(', ') || null, why }));
    }
  }
  return { patch, events };
}

/** Nobody answers a conversation that went on without them. */
function arrivedSince(thread: DeskThread, seen: string | undefined): ActResult | null {
  if (seen === undefined) return null;
  const newer = thread.messages.slice(thread.messages.findIndex((m) => m.id === seen) + 1).filter((m) => m.kind === 'reply');
  return newer.length
    ? refuse('conflict', `${newer.length === 1 ? 'A message' : `${newer.length} messages`} arrived since you read this ticket.`, newer)
    : null;
}

/** Everything else can go on while an answer is on its way. */
const WAITS_FOR_ANSWER = new Set<Action['type']>(['reply', 'propose', 'approve', 'reject', 'claim', 'handoff']);

export function planChange(thread: DeskThread, action: Action, actor: Actor, policy: Policy, now: Date, messageId = newId()): Change | ActResult {
  const { ticket } = thread;
  if ((action.type === 'reply' || action.type === 'approve') && action.hold && actor.kind === 'person') return planHeld(thread, action, action.hold, actor, policy, now);
  if (ticket.outgoing && WAITS_FOR_ANSWER.has(action.type)) return refuse('conflict', 'An answer to this ticket is on its way already.');
  const at = now.toISOString();
  const event = (e: Omit<DeskEvent, 'id' | 'ticketId' | 'at' | 'actor'>): DeskEvent =>
    ({ id: newId(), ticketId: ticket.id, at, actor, ...e });
  const change = (c: Omit<Change, 'id' | 'ticketId' | 'at'>): Change => ({ id: newId(), ticketId: ticket.id, at, ...c });

  const body = 'body' in action && typeof action.body === 'string' ? action.body.trim() : '';
  if (body.length > MAX_BODY) return refuse('invalid', `The text is too long (${body.length} characters, at most ${MAX_BODY}).`);

  const waiting = thread.proposals.find((p) =>
    p.state === 'waiting' && (!('proposalId' in action) || !action.proposalId || p.id === action.proposalId));

  switch (action.type) {
    case 'reply': {
      if (!body) return refuse('invalid', 'The reply is empty.');
      const stale = arrivedSince(thread, action.seen);
      if (stale) return stale;
      if (actor.kind === 'agent' && !(policy.mode === 'send' && (action.confidence ?? 0) >= policy.minConfidence && !cameOld(ticket))) {
        return planChange(thread, {
          type: 'propose', body, reasons: action.reasons ?? [], sources: action.sources, doubt: action.doubt,
          confidence: action.confidence ?? 0, edits: action.edits,
        }, actor, policy, now);
      }
      const message: DeskMessage = { id: messageId, ticketId: ticket.id, at, from: actor, kind: 'reply', body };
      const edits: Edits = { ...action.edits };
      if (edits.status === undefined && (ticket.status === 'open' || ticket.status === 'on_hold')) edits.status = 'pending';
      if (edits.assignee === undefined && !ticket.assignee && actor.kind === 'person') edits.assignee = actor;
      const done = applyEdits(thread, edits, event);
      if (done.error) return refuse('invalid', done.error);
      // What an agent sent by itself keeps its reasons, like a draft that was approved.
      const sent: Proposal[] = actor.kind === 'agent' ? [{
        id: newId(), ticketId: ticket.id, at, actor, body, state: 'sent', decidedAt: at, confidence: action.confidence ?? 0,
        reasons: action.reasons ?? [], sources: action.sources ?? [], ...(action.doubt?.trim() ? { doubt: action.doubt.trim() } : {}),
        ...(action.edits ? { edits: action.edits } : {}),
      }] : [];
      return change({
        message,
        events: [event({ type: 'reply', messageId: message.id, ...(sent[0] ? { proposalId: sent[0].id } : {}) }), ...done.events],
        proposals: [
          ...thread.proposals.filter((p) => p.state === 'waiting').map((p): Proposal => ({ ...p, state: 'replaced', decidedBy: actor, decidedAt: at })),
          ...sent,
        ],
        patch: { ...done.patch, claim: null, handoff: null },
      });
    }

    case 'note': {
      if (!body) return refuse('invalid', 'The note is empty.');
      const message: DeskMessage = { id: newId(), ticketId: ticket.id, at, from: actor, kind: 'note', body };
      return change({ message, events: [event({ type: 'note', messageId: message.id })] });
    }

    case 'set': {
      const done = applyEdits(thread, action, event, action.why?.trim() || undefined);
      if (done.error) return refuse('invalid', done.error);
      if (!done.events.length) return { ok: true, did: 'set', ticket, events: [] };
      if ((action.assignee?.kind === 'person' || done.patch.status === 'solved' || done.patch.status === 'closed') && ticket.handoff) done.patch.handoff = null;
      return change(done);
    }

    case 'propose': {
      if (!body) return refuse('invalid', 'The draft is empty.');
      const stale = arrivedSince(thread, action.seen);
      if (stale) return stale;
      if (!(action.confidence >= 0 && action.confidence <= 1)) return refuse('invalid', 'Confidence is a number from 0 to 1.');
      const checked = applyEdits(thread, action.edits, event);
      if (checked.error) return refuse('invalid', checked.error);
      const proposal: Proposal = {
        id: newId(), ticketId: ticket.id, at, actor, body, state: 'waiting', confidence: action.confidence,
        reasons: (action.reasons ?? []).map((r) => r.trim()).filter(Boolean), sources: action.sources ?? [],
        ...(action.doubt?.trim() ? { doubt: action.doubt.trim() } : {}),
        ...(action.edits ? { edits: action.edits } : {}),
      };
      return change({
        events: [event({ type: 'propose', proposalId: proposal.id })],
        proposals: [
          ...thread.proposals.filter((p) => p.state === 'waiting').map((p): Proposal => ({ ...p, state: 'replaced', decidedBy: actor, decidedAt: at })),
          proposal,
        ],
        patch: { claim: null, handoff: null },
      });
    }

    case 'approve': {
      if (actor.kind === 'agent') return refuse('invalid', 'A person has to approve this.');
      if (!waiting) return refuse('conflict', thread.proposals.length ? 'This draft is no longer waiting: somebody has decided already.' : 'There is no draft on this ticket.');
      const stale = arrivedSince(thread, action.seen);
      if (stale) return stale;
      const text = body || waiting.body;
      const edited = text !== waiting.body;
      const message: DeskMessage = {
        id: messageId, ticketId: ticket.id, at, from: waiting.actor, kind: 'reply', body: text, approvedBy: actor.name,
      };
      const edits: Edits = { ...waiting.edits, ...action.edits };
      if (edits.status === undefined && ticket.status === 'open') edits.status = 'pending';
      const done = applyEdits(thread, edits, event);
      if (done.error) return refuse('invalid', done.error);
      return change({
        needsWaiting: waiting.id,
        message,
        events: [event({ type: 'approve', proposalId: waiting.id, messageId: message.id, ...(edited ? { to: 'edited' } : {}) }), ...done.events],
        proposals: [{ ...waiting, state: 'sent', decidedBy: actor, decidedAt: at, ...(edited ? { sentBody: text } : {}) }],
        patch: { ...done.patch, claim: null, handoff: null },
      });
    }

    case 'reject': {
      if (!waiting) return refuse('conflict', thread.proposals.length ? 'This draft is no longer waiting: somebody has decided already.' : 'There is no draft on this ticket.');
      const why = action.why?.trim() || undefined;
      return change({
        needsWaiting: waiting.id,
        events: [event({ type: 'reject', proposalId: waiting.id, why })],
        proposals: [{ ...waiting, state: 'rejected', decidedBy: actor, decidedAt: at, ...(why ? { rejectedBecause: why } : {}) }],
      });
    }

    case 'claim': {
      const held = liveClaim(ticket.claim, now);
      if (held && (action.alone || !samePerson(held.actor, actor))) return refuse('conflict', `${held.actor.name} is working on this ticket.`);
      const minutes = Math.min(Math.max(action.minutes ?? CLAIM_MINUTES, 1), 60);
      return change({
        // Also when it is only prolonged: the event is what tells other screens about the new time.
        events: [event({ type: 'claim' })],
        patch: { claim: { actor, until: new Date(now.getTime() + minutes * 60_000).toISOString() } },
      });
    }

    case 'release':
      if (!ticket.claim || !samePerson(ticket.claim.actor, actor)) return { ok: true, did: 'release', ticket, events: [] };
      return change({ events: [event({ type: 'release' })], patch: { claim: null } });

    case 'handoff': {
      const why = action.why?.trim();
      if (!why) return refuse('invalid', 'Say why a person has to take over.');
      if (action.to && action.to.kind !== 'person') return refuse('invalid', 'Only a person can take over.');
      const given = applyEdits(thread, action.to ? { assignee: action.to } : undefined, event);
      return change({
        events: [event({ type: 'handoff', why }), ...given.events],
        proposals: thread.proposals.filter((p) => p.state === 'waiting' && samePerson(p.actor, actor))
          .map((p): Proposal => ({ ...p, state: 'replaced', decidedBy: actor, decidedAt: at })),
        patch: { handoff: { actor, why, at }, claim: null, ...(ticket.assignee?.kind === 'agent' ? { assignee: null } : {}), ...given.patch },
      });
    }

    case 'withdraw': {
      if (!UUID.test(action.id)) return refuse('invalid', 'Say which answer.');
      if (thread.messages.some((m) => m.id === action.id)) return refuse('conflict', 'It has gone out already.');
      if (endOf(thread, action.id)) return { ok: true, did: 'withdraw', ticket, events: [] };
      const held = ticket.outgoing?.id === action.id ? ticket.outgoing : null;
      if (held && !samePerson(held.actor, actor)) return refuse('invalid', `Only ${held.actor.name} can take this back.`);
      // Written down also when nothing is held: the answer itself may still be on its way here.
      return change({ events: [event({ type: 'withdraw', messageId: action.id })], ...(held ? { patch: { outgoing: null } } : {}) });
    }

    case 'undo': {
      const undone = new Set(thread.events.flatMap((e) => (e.undoes ? [e.undoes] : [])));
      const reversible = new Set(['status', 'priority', 'assign', 'tags', 'handoff']);
      // A handover that gave the ticket to somebody is two events of the same moment, the handover first.
      const wasGiven = (e: DeskEvent) => e.type === 'assign' && thread.events.some((h) => h.type === 'handoff' && h.at === e.at && samePerson(h.actor, e.actor));
      const target = action.eventId
        ? thread.events.find((e) => e.id === action.eventId)
        : [...thread.events].reverse().find((e) => reversible.has(e.type) && !undone.has(e.id) && samePerson(e.actor, actor) && !e.undoes && !wasGiven(e));
      if (!target) return refuse('invalid', 'There is nothing to undo.');
      if (!reversible.has(target.type)) return refuse('invalid', 'Only a handover, status, priority, assignee and tags can be taken back. A sent reply stays sent.');
      if (undone.has(target.id)) return refuse('conflict', 'That was taken back already.');
      if (target.type === 'handoff') {
        if (ticket.handoff?.at !== target.at) return refuse('conflict', 'A person has taken this ticket over already.');
        const given = thread.events.find((e) => e.at === target.at && wasGiven(e));
        const before = given && ticket.assignee?.name === given.to ? applyEdits(thread, { assignee: given.was ?? null }, event) : { patch: {}, events: [] };
        return change({ events: [event({ type: 'undo', undoes: target.id }), ...before.events], patch: { handoff: null, ...before.patch } });
      }
      const list = (s?: string | null) => (s ? s.split(', ') : []);
      const back: Edits =
        target.type === 'status' ? { status: target.from as Edits['status'] }
          : target.type === 'priority' ? { priority: target.from as Edits['priority'] }
            : target.type === 'tags' ? { addTags: list(target.from), removeTags: list(target.to) }
              : { assignee: target.was ?? null };
      const done = applyEdits(thread, back, event);
      if (done.error) return refuse('invalid', done.error);
      return change({ ...done, events: done.events.map((e) => ({ ...e, undoes: target.id })) });
    }
  }
}

/** Address of a file of a message. */
const fileId = (b: Brought, i: number): string => `${b.id.slice(0, -2)}${i.toString(16).padStart(2, '0')}`;
export const FILES = '/api/desk/files/';
/** More files than these nobody sends by hand. */
const MAX_FILES = 200;

/** The part of a message that came with it, and the bytes to keep beside it. */
export function unpack(b: Brought | undefined): { more: Pick<DeskMessage, 'mail' | 'attachments'>; bytes: Array<{ id: string; bytes: Buffer }> } {
  const files = (b?.files ?? []).slice(0, MAX_FILES);
  return {
    more: {
      ...(b?.mail ? { mail: b.mail } : {}),
      ...(files.length ? { attachments: files.map(({ name, type, size, bytes }, i) => ({ name, type, ...(size ? { size } : {}), ...(bytes ? { url: FILES + fileId(b!, i) } : {}) })) } : {}),
    },
    bytes: files.flatMap(({ bytes }, i) => (bytes ? [{ id: fileId(b!, i), bytes }] : [])),
  };
}

/** A mail may come late. It still stands after what was said before it was read, or nobody would see that it waits. */
export function afterTheLast({ messages }: DeskThread, at: Date): Date {
  const last = messages.at(-1)?.at;
  return last && last >= at.toISOString() ? new Date(Date.parse(last) + 1) : at;
}

const endOf = (thread: DeskThread, id: string): DeskEvent | undefined =>
  thread.events.find((e) => e.messageId === id && (e.type === 'withdraw' || e.type === 'held_back'));

/** An answer that waits for its time. Every further request with the same id only learns what became of it, or sends it when it is time. */
function planHeld(thread: DeskThread, { hold: _, ...action }: Outgoing['action'], { id, seconds }: Hold, actor: Actor, policy: Policy, now: Date): Change | ActResult {
  const { ticket } = thread;
  if (!UUID.test(id) || !(seconds >= 0 && seconds <= MAX_HOLD_SECONDS)) return refuse('invalid', `An answer is held with a UUID and for at most ${MAX_HOLD_SECONDS} seconds.`);
  const sent = thread.messages.find((m) => m.id === id);
  if (sent) return { ok: true, did: action.type, ticket, events: [], message: sent, ...(sent.delivery ? { delivery: sent.delivery } : {}) };
  const end = endOf(thread, id);
  if (end) return refuse('conflict', end.why ?? 'Taken back.');

  const held = ticket.outgoing?.id === id ? ticket.outgoing : null;
  if (held && !isDue(held, now.getTime())) return { ok: true, did: 'hold', ticket, events: [] };
  const free = held ? { ...thread, ticket: { ...ticket, outgoing: null } } : thread;
  const planned = planChange(free, held?.action ?? action, held?.actor ?? actor, policy, now, id);
  if ('ok' in planned) return planned;
  if (held) return { ...planned, patch: { ...planned.patch, outgoing: null } };

  const at = now.toISOString();
  const { status, priority, assignee, tags } = planned.patch ?? {};
  return {
    id: newId(), ticketId: ticket.id, at,
    events: [{ id: newId(), ticketId: ticket.id, at, actor, type: 'hold', messageId: id }],
    patch: {
      claim: null,
      outgoing: {
        id, at, goesAt: new Date(now.getTime() + seconds * 1_000).toISOString(), actor, action, body: planned.message!.body,
        sets: { ...(status ? { status } : {}), ...(priority ? { priority } : {}), ...(assignee !== undefined ? { assignee } : {}), ...(tags ? { tags } : {}) },
      },
    },
  };
}

/** It was time, and it could not go any more. Its author learns why. */
export function planHeldBack({ ticket }: DeskThread, id: string, why: string, now: Date): Change | ActResult {
  if (ticket.outgoing?.id !== id) return refuse('conflict', why);
  const at = now.toISOString();
  return {
    id: newId(), ticketId: ticket.id, at, patch: { outgoing: null },
    events: [{ id: newId(), ticketId: ticket.id, at, actor: { kind: 'system', name: 'CLIaaS' }, type: 'held_back', messageId: id, why }],
  };
}

/** The customer writes on an existing ticket: it is ours to answer again. */
export function planReceived(thread: DeskThread, body: string, at: Date, brought?: Brought): Change | ActResult {
  const { ticket } = thread;
  if (brought && thread.messages.some((m) => m.id === brought.id)) return { ok: true, did: 'reply', ticket, events: [] };
  const when = (brought ? afterTheLast(thread, at) : at).toISOString();
  const named = !brought?.from && !isNoName(brought?.name) && isNoName(ticket.requester.name) ? { customerName: brought!.name! } : {};
  const from: Actor = brought?.from ?? { kind: 'customer', name: named.customerName ?? ticket.requester.name, ...(ticket.requester.id ? { id: ticket.requester.id } : {}) };
  const message: DeskMessage = { id: brought?.id ?? newId(), ticketId: ticket.id, at: when, from, kind: 'reply', body: body.trim(), ...unpack(brought).more };
  const events: DeskEvent[] = [{ id: newId(), ticketId: ticket.id, at: when, actor: from, type: 'reply', messageId: message.id }];
  const held = ticket.outgoing;
  if (held) {
    events.push({
      id: newId(), ticketId: ticket.id, at: when, actor: { kind: 'system', name: 'CLIaaS' },
      type: 'held_back', messageId: held.id, why: `${from.name} wrote again in that moment.`,
    });
  }
  const unheld = { ...named, ...(held ? { outgoing: null } : {}) };
  if (ticket.status === 'open') return { id: newId(), ticketId: ticket.id, at: when, message, events, patch: unheld };
  events.push({
    id: newId(), ticketId: ticket.id, at: when, actor: { kind: 'system', name: 'CLIaaS' },
    type: 'status', from: ticket.status, to: 'open', why: 'The customer wrote again.',
  });
  return { id: newId(), ticketId: ticket.id, at: when, message, events, patch: { status: 'open', ...unheld } };
}
