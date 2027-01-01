/** A mail comes in: to the ticket it belongs to, or to a new one, or to the list of what was left out. */

import type { Desk } from '../desk/desk';
import type { Actor, Brought } from '../desk/types';
import { judge, readsNothing, sameFirm } from './judge';
import { idFrom } from './secret';
import { confirm } from './send';
import type { MailStore } from './store';
import { bare, isAnswer, ONLY_FILES } from './text';
import type { Address, LeftOut, Mail, MailRecord } from './types';

export interface Taking {
  desk: Desk;
  mail: MailStore;
  /** Address of the desk. Empty where only a provider passes mails on and nobody said which it is. */
  own: string;
  /** From the folder of sent mails: somebody answered in the webmail. */
  sent?: boolean;
  /** A person wants it although it was left out. */
  force?: boolean;
  /** From before the mailbox was connected: it is stored, and sets nothing off. */
  old?: boolean;
}

export type Taken = { did: 'known' | 'nothing' } | { did: 'left out'; why: LeftOut } | { did: 'ticket' | 'reply' | 'note' | 'bounce'; ticketId: string; number: string };

/** A second copy is the same mail. Some programs give all their mails one Message-ID: then the rest tells them apart. */
const idOf = (m: Mail, desk: string): string =>
  idFrom(desk, m.messageId, m.from.address, m.headers.get('date') ?? '', m.subject, m.messageId ? '' : `${m.at.toISOString()} ${m.text}`);

/** Our Message-IDs carry the ticket, so its thread is found also where the register was lost. */
const OURS = /^<ticket-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.@-]/i;
/** An answer without any reference belongs to the last ticket of the same name, if that is not long ago. */
const RECENT_MS = 30 * 86_400_000;

const written = (a: Address): string => (a.name ? `${a.name} <${a.address}>` : a.address);
const nameOf = (a: Address): string => a.name || a.address;

async function threadOf(m: Mail, { desk, mail }: Taking): Promise<string | null> {
  const known = new Map((await mail.find(m.references)).filter((r) => r.ticketId).map((r) => [r.messageId, r.ticketId!]));
  for (const reference of m.references) {
    let ticket = known.get(reference) ?? OURS.exec(reference)?.[1] ?? null;
    while (ticket && !(await desk.store.thread(ticket))) ticket = await desk.store.mergedInto(ticket);
    if (ticket) return ticket;
  }
  if (m.references.length || !isAnswer(m.subject)) return null;
  const subject = bare(m.subject).toLowerCase();
  const since = new Date(m.at.getTime() - RECENT_MS).toISOString();
  return (await desk.rows())
    .filter((t) => t.requester.email?.toLowerCase() === m.from.address && t.lastAt > since && t.subject.toLowerCase() === subject)
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1))[0]?.id ?? null;
}

/** The mail of ours that came back: named in the report, or else the last one to that address. */
async function bounced(m: Mail, { mail }: Taking): Promise<MailRecord | null> {
  const ids = [m.bounce?.original, ...m.references].filter((id): id is string => !!id);
  const ours = (await mail.find(ids)).find((r) => r.direction === 'out' && r.ticketId);
  if (ours) return ours;
  const ticketId = ids.map((id) => OURS.exec(id)).find(Boolean)?.[1];
  return ticketId ? (await mail.ofTicket(ticketId)).findLast((r) => r.direction === 'out') ?? null : null;
}

export async function take(m: Mail, t: Taking): Promise<Taken> {
  const { desk, mail, own } = t;
  const id = idOf(m, mail.desk);
  const before = await mail.get(id);
  if (before && !(t.force && before.leftOut)) return { did: 'known' };
  // What we sent ourselves lies in the folder of sent mails, or comes back through a list. Some servers give it a new Message-ID.
  const mark = t.sent || m.from.address === own ? m.headers.get('x-cliaas-message') : undefined;
  const mine = (await mail.find([m.messageId, mark].filter((x): x is string => !!x))).find((r) => r.direction === 'out');
  if (mine) {
    if (mine.messageId !== m.messageId) await mail.add({ ...mine, id, messageId: m.messageId });
    return { did: 'known' };
  }

  const record: MailRecord = {
    id, direction: t.sent ? 'out' : 'in', messageId: m.messageId, at: m.at.toISOString(), from: m.from, to: m.to, cc: m.cc, subject: m.subject, references: m.references,
    ...(m.replyTo && m.replyTo.address !== m.from.address ? { replyTo: m.replyTo.address } : {}), ...(m.place ? { place: m.place } : {}),
  };
  const keep = async (more: Partial<MailRecord>): Promise<void> => (before ? mail.replace({ ...record, ...more }) : void await mail.add({ ...record, ...more }));
  const leave = async (why: LeftOut, more: Partial<MailRecord> = {}): Promise<Taken> => {
    await keep({ leftOut: why, auto: true, ...more });
    return { did: 'left out', why };
  };

  const thread = await threadOf(m, t);
  const verdict = t.sent ? null : judge(m, own, thread !== null);
  if (verdict === 'bounce' && !t.force) {
    const ours = m.bounce!.failed ? await bounced(m, t) : null;
    if (!ours?.ticketId) return leave('bounce');
    const to = m.bounce!.to ?? ours.to[0]?.address ?? 'The customer';
    if (!ours.message) {
      await desk.mark(ours.ticketId, `The confirmation came back. ${to}: ${m.bounce!.why}.`);
      return leave('bounce');
    }
    const ticket = await desk.undelivered(ours.ticketId, `${to}: ${m.bounce!.why}.`, { messageId: ours.message, delivery: { via: 'email', ok: false, to, error: m.bounce!.why }, back: true });
    await keep({ auto: true, ...(ticket ? { ticketId: ticket.id } : { leftOut: 'bounce' as const }) });
    return ticket ? { did: 'bounce', ticketId: ticket.id, number: ticket.number } : { did: 'left out', why: 'bounce' };
  }
  if (verdict && !t.force) return leave(verdict);
  if (!m.from.address) return leave('unreadable');

  const others = [...m.to, ...m.cc].filter((a, i, all) => a.address !== own && a.address !== m.from.address && all.findIndex((b) => b.address === a.address) === i);
  const brought: Brought = {
    id, at: m.at, files: m.files,
    mail: { from: m.from.address, ...(others.length ? { cc: others.slice(0, 20).map(written) } : {}), ...(m.rest ? { rest: m.rest } : {}) },
  };
  const body = m.text || (m.files.length ? ONLY_FILES : '(no text)');
  const automatic = verdict ? { auto: true } : {};
  /** Did the customer, or somebody who wrote in this thread, get it? Passed on to others it is no answer. */
  const toCustomer = async (ticketId: string, customer: string | undefined): Promise<boolean> => {
    const writers = new Set([customer, ...(await mail.ofTicket(ticketId)).filter((r) => r.direction === 'in' && !sameFirm(r.from.address, own)).map((r) => r.from.address)]);
    return others.some((a) => writers.has(a.address));
  };

  if (t.sent) {
    // Written to somebody who has no ticket: nothing of ours.
    if (!thread) return { did: 'nothing' };
    const from: Actor = { kind: 'person', name: m.from.name || own.split('@')[0] };
    const answers = await toCustomer(thread, (await desk.store.thread(thread))?.ticket.requester.email?.toLowerCase());
    return stored(await desk.answered(thread, body, { ...brought, from }, answers), answers ? 'reply' : 'note');
  }

  const ticket = thread ? (await desk.store.thread(thread))?.ticket : undefined;
  if (ticket) {
    const customer = ticket.requester.email?.toLowerCase();
    if (m.from.address !== customer) {
      // Whoever only writes our address above their mail is none of us: the mail server has checked it.
      const proven = !/\b(?:dmarc|spf)=fail\b/i.test(m.headers.get('authentication-results') ?? '');
      const mate = !proven ? null : await mail.teammate(m.from.address) ?? (own && sameFirm(m.from.address, own) ? { kind: 'person' as const, name: nameOf(m.from) } : null);
      if (mate) {
        const answers = await toCustomer(ticket.id, customer);
        return stored(await desk.answered(ticket.id, body, { ...brought, from: mate }, answers), answers ? 'reply' : 'note');
      }
      brought.from = { kind: 'customer', name: nameOf(m.from) };
    } else brought.name = m.from.name;
    return stored(await desk.receive(ticket.id, body, brought, t.old), 'reply');
  }

  // A form on the firm's own website writes in the name of a visitor: then the visitor is the customer.
  const visitor = m.replyTo && own && (m.from.address === own || sameFirm(m.from.address, own)) && m.replyTo.address !== own ? m.replyTo : m.from;
  const subject = bare(m.subject) || m.text.replace(/\s+/g, ' ').slice(0, 60) || '(no subject)';
  const made = await desk.create({ subject, body, requester: { email: visitor.address, name: visitor.name }, channel: 'email', brought }, { kind: 'customer', name: nameOf(visitor) }, t.old);
  const done = await stored(made, 'ticket');
  if (!verdict && !t.old && !readsNothing(visitor.address) && !before) {
    await confirm(made, m, visitor.address, t).catch((err: Error) => console.error('[mail] no confirmation:', err.message));
  }
  return done;

  async function stored(now: Awaited<ReturnType<Desk['thread']>>, did: 'ticket' | 'reply' | 'note'): Promise<Taken> {
    if (!now) return leave('unreadable');
    await keep({ ticketId: now.ticket.id, message: id, ...automatic });
    return { did, ticketId: now.ticket.id, number: now.ticket.number };
  }
}
