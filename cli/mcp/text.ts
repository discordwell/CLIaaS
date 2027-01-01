/** The desk in words for a model: everything it needs, nothing twice, no JSON. */

import {
  ago, articlesFor, eventText, isFree, isRule, overviewOf, sameHour, shortId, since, statusWord, type News,
} from '../desk.js';
import { SELF } from '../self.js';
import { byUrgency, cameOld, waitsSince } from '@/lib/desk';
import type { Actor, Article, DeskMessage, DeskRow, DeskThread, Edits, Policy } from '@/lib/desk';

const ARTICLE_CHARS = 2_500;
const MESSAGE_CHARS = 3_000;
const CONVERSATION_CHARS = 14_000;

const when = (iso: string): string => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${day} ${iso.slice(11, 16)} UTC, ${ago(iso)}`;
};

/** At a desk in files the person has no name but "You", which here would mean the model. */
export const called = (a: Actor, me?: Actor): string => (a.kind === 'person' && a.name === 'You' ? 'A person'
  : me && a.kind === 'agent' && a.name === me.name && a.id !== me.id ? `another ${a.name}` : a.name);

const percent = (n: number): string => `${Math.round(n * 100)} %`;
const quoted = (text: string): string => text.trim().split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
const cut = (text: string, at: number, how: string): string =>
  text.length <= at ? text : `${text.slice(0, at).trimEnd()} [... ${text.length - at} more characters, ${how}]`;

export function editsText(edits: Edits | undefined): string {
  if (!edits) return '';
  return [
    edits.status && `status ${statusWord(edits.status)}`,
    edits.priority && `priority ${edits.priority}`,
    edits.assignee !== undefined && (edits.assignee ? `assigned to ${edits.assignee.name}` : 'assigned to nobody'),
    edits.addTags?.length && `tag ${edits.addTags.join(', ')}`,
    edits.removeTags?.length && `without tag ${edits.removeTags.join(', ')}`,
  ].filter(Boolean).join(', ');
}

export const policyText = (p: Policy): string => p.mode === 'send'
  ? `send_reply goes to the customer at once when your confidence is ${percent(p.minConfidence)} or more. Below that it waits for a person.`
  : 'A person approves every reply of yours before the customer gets it.';

export function rowText(t: DeskRow): string {
  const state = t.proposal ? `draft by ${called(t.proposal.actor)} waits for a person`
    : t.handoff ? 'handed over to a person'
      : t.claim ? `in the hands of ${called(t.claim.actor)}`
        : isFree(t) ? `waits ${since(waitsSince(t))} for an answer` : statusWord(t.status);
  return `#${t.number} ${t.priority === 'normal' ? '' : `${t.priority.toUpperCase()} `}"${t.subject}" from ${t.requester.name}${t.requester.company ? ` (${t.requester.company})` : ''}: ${state}`
    + `${t.assignee ? `, assigned to ${called(t.assignee)}` : ''}${t.tags.length ? `, tags ${t.tags.join(', ')}` : ''}`;
}

export function overviewText(rows: DeskRow[], policy: Policy, me: Actor, place: string): string {
  const o = overviewOf(rows);
  if (!o.all) return `This desk (${place}) has no tickets yet. A person fills it with \`${SELF} import FILE\` or, to try it out, \`${SELF} demo\`.`;
  const mine = o.inHand.filter((t) => t.claim!.actor.id === me.id && t.claim!.actor.name === me.name);
  const others = o.inHand.filter((t) => !mine.includes(t));
  return [
    `You are ${me.name}, at ${place}. ${policyText(policy)}`,
    '',
    `Need an answer: ${o.toAnswer.length}${o.toAnswer.length ? `, of which ${o.free.length} are free to take. The longest waits ${since(o.toAnswer.map(waitsSince).reduce((a, b) => (a < b ? a : b)))}.` : '.'}${o.toAnswer.some(cameOld) ? ` ${o.toAnswer.filter(cameOld).length} came in old with an import: they are last in line, and what you write on them always waits for a person.` : ''}`,
    `Drafts waiting for a person: ${o.drafts.length}. Handed over to people: ${o.handedOver.length}. Waiting for the customer: ${o.pending}. On hold: ${o.onHold}. Done: ${o.solved}.`,
    ...(mine.length ? [`You hold: ${mine.map((t) => `#${t.number}`).join(', ')}. Finish these first: read_ticket shows them again.`] : []),
    ...(others.length ? [`Others at work: ${others.map((t) => `${called(t.claim!.actor, me)} on #${t.number}`).join(', ')}.`] : []),
    ...(o.free.length ? ['', 'First in line:', ...o.free.slice(0, 20).map(rowText), ...(o.free.length > 20 ? [`... and ${o.free.length - 20} more.`] : []), '', 'Go on with next_ticket.'] : ['', 'Nothing is free to take.']),
  ].join('\n');
}

function messageHead(m: DeskMessage, last: boolean): string {
  const who = m.from.kind === 'customer' ? `CUSTOMER ${m.from.name}`
    : `${called(m.from)}${m.from.kind === 'agent' ? ` (agent${m.approvedBy ? ', approved by a person' : ''})` : ''}`;
  return `${who}${m.kind === 'note' ? ', internal note' : ''}, ${when(m.at)}${last ? '  <- answer this' : ''}`;
}

/** Newest messages whole, older ones shortened when there are too many. */
function conversation(thread: DeskThread, full: boolean): string {
  const { messages, ticket } = thread;
  const lastOne = [...messages].reverse().find((m) => m.kind === 'reply');
  let left = CONVERSATION_CHARS;
  const bodies = new Map<string, string>();
  for (const m of [...messages].reverse()) {
    const room = full ? Infinity : left > 0 ? MESSAGE_CHARS : 160;
    const text = cut(m.body.replace(/\n{3,}/g, '\n\n'), room, `read_ticket ${ticket.number} with full: true`);
    left -= text.length;
    bodies.set(m.id, text);
  }
  const telling = thread.events.filter((e) => e.why && e.type !== 'reject' && e.type !== 'undo');
  return [
    ...messages.map((m) => ({ at: m.at, text: `${messageHead(m, m === lastOne && m.from.kind === 'customer')}\n${quoted(bodies.get(m.id)!)}` })),
    ...telling.map((e) => ({ at: e.at, text: `(${called(e.actor)} ${eventText(e)})` })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).map((x) => x.text).join('\n\n');
}

export function articleText(a: Article, at = Infinity): string {
  return `[${shortId(a.id)}] ${a.title}\n${cut(a.body, at, `read_article ${shortId(a.id)}`)}`;
}

export function ticketText(thread: DeskThread, articles: Article[], options: { me: Actor; rows?: DeskRow[]; full?: boolean }): string {
  const { ticket: t, proposals, others } = thread;
  const claim = t.claim && (t.claim.actor.id === options.me.id && t.claim.actor.name === options.me.name
    ? `Yours until ${t.claim.until.slice(11, 16)} UTC. Finish with draft_reply, send_reply, hand_over or release_ticket.`
    : `${called(t.claim.actor, options.me)} is working on it until ${t.claim.until.slice(11, 16)} UTC. Leave it to them.`);
  const waiting = proposals.find((p) => p.state === 'waiting');
  const rejected = proposals.filter((p) => p.state === 'rejected').slice(0, 3);
  const { fits, others: more } = articlesFor(thread, articles);
  const titles = more.map((a) => `[${shortId(a.id)}] ${a.title}`).join('; ');
  const near = sameHour(t, options.rows ?? []);
  const rules = articles.filter(isRule);
  return [
    `#${t.number} ${t.subject}`,
    `${statusWord(t.status)}, priority ${t.priority}, ${t.assignee ? `assigned to ${called(t.assignee)}` : 'assigned to nobody'}, by ${t.channel === 'manual' ? 'hand' : t.channel}, ${t.tags.length ? `tags ${t.tags.join(', ')}` : 'no tags'}`,
    `Customer: ${t.requester.name}${t.requester.email && t.requester.email !== t.requester.name ? ` <${t.requester.email}>` : ''}${t.requester.company ? `, ${t.requester.company}` : ''}${t.requester.plan ? `, plan ${t.requester.plan}` : ''}`,
    ...(claim ? [claim] : []),
    ...(t.handoff ? [`Handed over by ${t.handoff.actor.name}, a person has to take it: ${t.handoff.why}`] : []),
    '',
    '## Conversation',
    conversation(thread, options.full ?? false),
    ...(waiting ? ['', `## Draft by ${waiting.actor.name}, waits for a person${waiting.confidence ? ` (${percent(waiting.confidence)} sure)` : ''}`, quoted(waiting.body)] : []),
    ...rejected.flatMap((p) => ['', `## Rejected draft by ${p.actor.name}: ${p.rejectedBecause ?? 'no reason given'} (${p.decidedBy ? called(p.decidedBy) : 'a person'}). Do not send this again:`, quoted(cut(p.body, 600, 'cut'))]),
    ...(others.length ? ['', '## Other tickets of this customer', ...others.slice(0, 8).map((o) => `#${o.number} ${statusWord(o.status)}, ${ago(o.createdAt)}: ${o.subject}`)] : []),
    ...(near.length ? ['', '## Others who wrote within the same hour', ...near.map((o) => `#${o.number} ${o.requester.name}: ${o.subject}`)] : []),
    '',
    ...(fits.length
      ? ['## Articles that may fit (name the id in `sources`)', fits.map((a) => articleText(a, ARTICLE_CHARS)).join('\n\n'), ...(titles ? ['', `Others, for read_article: ${titles}`] : [])]
      : ['## Articles', titles ? `None stands out. The nearest, for read_article: ${titles}` : 'None fits. Try search_articles with other words.']),
    ...(rules.length ? ['', '## House rules', rules.map((r) => r.body).join('\n')] : []),
  ].join('\n');
}

export function findText(rows: DeskRow[], limit: number): string {
  if (!rows.length) return 'No ticket fits. Every word has to occur: try fewer or other words.';
  const shown = [...rows].sort((a, b) => Number(isFree(b)) - Number(isFree(a)) || (isFree(a) ? byUrgency(a, b) : a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, limit);
  return [...shown.map(rowText), ...(rows.length > shown.length ? [`... and ${rows.length - shown.length} more. Narrow it down or raise limit.`] : [])].join('\n');
}

export function newsText(news: News[], me: Actor): string {
  if (!news.length) return 'Nothing happened since you last asked.';
  return news.slice(-40).map(({ ticket, event }) =>
    `#${ticket.number} "${ticket.subject}": ${called(event.actor, me)} ${eventText(event)}, ${ago(event.at)}${event.type === 'reject' && isFree(ticket) ? '. It is free again.' : ''}`).join('\n');
}
