/** The words the inbox uses, in one place: the same word for the same thing. */

import { ratingWord } from '@/lib/portal/rating-words';
import type { Actor, Delivery, DeskEvent, DeskThread, Edits, Priority, Status } from '@/lib/desk/types';

export const STATUS_WORD: Record<Status, string> = {
  open: 'Open', pending: 'Waiting for customer', on_hold: 'On hold', solved: 'Solved', closed: 'Closed',
};
export const PRIORITY_WORD: Record<Priority, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };
export const CHANNEL_WORD: Record<string, string> = { email: 'e-mail', form: 'form', web: 'form', phone: 'by phone', manual: 'by hand' };

/** "5h10", "44m", "3d": how long something has lasted. */
export function span(minutes: number): string {
  const m = Math.floor(minutes);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  const days = Math.floor(m / 1440);
  return days < 365 ? `${days}d` : `${Math.floor(days / 365)}y`;
}

/** The same in a sentence: "5 h 10 min". */
export function spanWords(minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
  const days = Math.floor(m / 1440);
  return days === 1 ? '1 day' : `${days} days`;
}

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const dayAndYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const time = (iso: string): string => clock.format(new Date(iso));
export const shortDate = (iso: string): string => short.format(new Date(iso));

export function dayOf(iso: string, now: number): string {
  const date = new Date(iso);
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const daysAgo = Math.ceil((midnight.getTime() - date.getTime()) / 86_400_000);
  if (daysAgo <= 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return (daysAgo < 300 ? day : dayAndYear).format(date);
}

/** How to call somebody in a button: "Ingrid". What is no name of two words stays whole, without the comma of "You, as a customer". */
export const firstName = (name: string): string => name.trim().split(/[\s,;]+/)[0] || 'the customer';

/** `me` is "You"; a desk without accounts has a person who is really called so. */
export const nameFor = (actor: Actor, me: Actor): string => (isMe(actor, me) ? 'You' : actor.kind === 'rule' && IS_WHAT_IT_DOES.test(actor.name) ? 'A rule' : actor.name);
/** A rule that got no name is called by what it does, and the line says that anyway. */
const IS_WHAT_IT_DOES = /^(?:set|give|take|put|add|remove|write|assign|tag|solve|close)\b/i;
export const isMe = (actor: Actor | null | undefined, me: Actor): boolean =>
  !!actor && actor.kind === me.kind && (actor.id && me.id ? actor.id === me.id : actor.name === me.name);

export const count = (n: number): string => n.toLocaleString('en-GB');
export const many = (n: number, one: string, more = `${one}s`): string => `${count(n)} ${n === 1 ? one : more}`;

const list = (s?: string | null): string[] => (s ? s.split(', ').filter(Boolean) : []);

/** What one event says, without who did it. Null: the message or the draft beside it says it already. */
export function did(e: DeskEvent, me: Actor): string | null {
  const taken = e.undoes ? ' again' : '';
  switch (e.type) {
    case 'created': return 'opened the ticket';
    case 'status': return e.to === 'open' ? 'opened it again' : `set it to ${STATUS_WORD[e.to as Status]?.toLowerCase() ?? e.to}${taken}`;
    case 'priority': return `set priority to ${e.to}${taken}`;
    case 'assign':
      if (!e.to) return 'put it back to nobody';
      return e.to === e.actor.name ? 'took it' : `gave it to ${e.to === me.name && me.kind === 'person' ? 'you' : e.to}`;
    case 'tags': {
      const before = list(e.from), after = list(e.to);
      const added = after.filter((t) => !before.includes(t)), gone = before.filter((t) => !after.includes(t));
      return [added.length ? `added ${added.join(', ')}` : '', gone.length ? `removed ${gone.join(', ')}` : ''].filter(Boolean).join(' and ') || null;
    }
    case 'approve': return e.to === 'edited' ? 'changed the draft and sent it' : 'approved the draft';
    case 'reject': return 'rejected the draft';
    case 'handoff': return 'handed it over';
    case 'undo': return 'took the handover back';
    case 'delivery_failed': return 'could not deliver';
    case 'resent': return e.from === 'here' ? 'sent it by mail' : 'sent it again';
    case 'imported': return 'brought it in closed';
    case 'held_back': return 'kept the answer back';
    case 'merge': return `brought in ${e.to}`;
    case 'rated': return `found our answer “${ratingWord(e.to)}”`;
    default: return null;
  }
}

/** What happens beside the reply, as the ticks under a draft. */
export interface Tick { key: string; label: string }

export function ticksOf(edits: Edits | undefined): Tick[] {
  if (!edits) return [];
  return [
    // Every answer leaves the ticket waiting for the customer: not worth a tick.
    ...(edits.status && edits.status !== 'pending' ? [{ key: 'status', label: `set to ${STATUS_WORD[edits.status].toLowerCase()}` }] : []),
    ...(edits.priority ? [{ key: 'priority', label: `set priority to ${edits.priority}` }] : []),
    ...(edits.assignee !== undefined ? [{ key: 'assignee', label: edits.assignee ? `give to ${edits.assignee.name}` : 'give to nobody' }] : []),
    ...(edits.addTags ?? []).map((t) => ({ key: `+${t}`, label: `tag ${t}` })),
    ...(edits.removeTags ?? []).map((t) => ({ key: `-${t}`, label: `no tag ${t}` })),
  ];
}

/** The edits to send with an approval when some ticks were taken away. */
export function withoutTicks(thread: DeskThread, edits: Edits | undefined, off: ReadonlySet<string>): Edits | undefined {
  if (!edits || !off.size) return undefined;
  return {
    ...(off.has('status') ? { status: 'pending' } : {}),
    ...(off.has('priority') ? { priority: thread.ticket.priority } : {}),
    ...(off.has('assignee') ? { assignee: thread.ticket.assignee } : {}),
    addTags: (edits.addTags ?? []).filter((t) => !off.has(`+${t}`)),
    removeTags: (edits.removeTags ?? []).filter((t) => !off.has(`-${t}`)),
  };
}

type Sends = DeskThread['sends'];

/** Nobody outside hears of an answer on a real desk without e-mail. On the sample desk the visitor can look as the customer. */
export const staysHere = (sends: Sends, sample: boolean): boolean => !sample && sends?.via === 'here';

/** Where the answer will go, beside the draft and above the text. */
export const sendsTo = (sends: Sends, sample: boolean, name: string): string =>
  sample ? `${firstName(name)} can read it at once`
    : !sends ? ''
      : sends.via === 'here' ? 'No mail goes out'
        : sends.via === 'email' ? `by e-mail to ${sends.to}` : `to ${helpdesk(sends.to)}`;

export const approveWord = (sends: Sends, sample: boolean): string => (staysHere(sends, sample) ? 'Approve without sending' : 'Approve and send');

/** What became of answers, said once they have really gone. */
export function sentText(name: string, went: Delivery | undefined, n: number, sample: boolean): { text: string; href?: { to: string; name: string } } {
  const stays = !sample && went?.via === 'here';
  if (stays) return { text: `${n > 1 ? `${many(n, 'answer')} stored` : `Stored for ${name}`}. No mail went out.`, href: MAIL_SETTINGS };
  if (went && went.ok === undefined) return { text: `${n > 1 ? many(n, 'answer') : `The answer to ${name}`} ${n > 1 ? 'are' : 'is'} on the way. The mail server takes its time.` };
  if (n > 1) return { text: `${many(n, 'answer')} sent.` };
  return { text: sample ? `Sent. ${firstName(name)} can read it now.` : `Sent to ${name}${went?.via === 'helpdesk' ? ` through ${helpdesk(went.to)}` : ''}.` };
}

export const MAIL_SETTINGS = { to: '/settings/email', name: 'Settings, E-mail' };

/** Beside a message: only what somebody has to know. */
export function wentText(went: Delivery | undefined, at: string, now: number, sample: boolean): string | null {
  if (!went || sample) return null;
  if (went.via === 'here') return 'no mail went out';
  if (went.ok === false) return 'did not go out';
  // The program was stopped while it handed the answer over.
  return went.ok === undefined && now - Date.parse(at) > 60_000 ? 'nobody knows whether it went out' : null;
}

const helpdesk = (to: string | undefined): string => HELPDESK[to ?? ''] ?? to ?? 'the helpdesk';
const HELPDESK: Record<string, string> = {
  zendesk: 'Zendesk', freshdesk: 'Freshdesk', intercom: 'Intercom', helpscout: 'Help Scout', hubspot: 'HubSpot', groove: 'Groove', kayako: 'Kayako', zoho: 'Zoho Desk',
};

export const READ_ONLY = 'You may only read here. An admin can change that.';
