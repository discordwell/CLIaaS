/** An answer leaves as a mail: from the desk's own address, into the thread the customer knows. */

import { getProvider } from '../email/provider';
import type { DeskMessage, DeskRow, DeskThread } from '../desk/types';
import { inWords, passwordOf, smtpTo } from './connect';
import { domainOf, sameFirm } from './judge';
import { idFrom } from './secret';
import { openMail, type MailStore } from './store';
import type { Taking } from './take';
import { bare } from './text';
import type { Address, Mail, Mailbox, MailRecord } from './types';

/** Names reserved for examples and tests (RFC 2606). Mail to them would only bounce. */
export const NOWHERE = /@(?:[^@]*\.)?(?:example|test|invalid|localhost|example\.(?:com|net|org))$/i;
/** Programs that answer programs could go on for ever. So many mails nobody approved go out in an hour. */
const AUTOMATIC = { to: 5, all: 60 };
const HOUR_MS = 3_600_000;
/** So much of the former conversation stands below an answer. */
const QUOTED = { messages: 10, characters: 30_000 };
const MAX_RECIPIENTS = 20;

export interface Addressees { to: Address; cc: Address[]; last?: MailRecord; from: string; box: Mailbox }

const fromOf = (box: Mailbox): string | null =>
  box.connection?.address ?? (getProvider().name === 'console' ? null : addressIn(process.env.SMTP_FROM || process.env.EMAIL_FROM || 'noreply@cliaas.com'));

/** Can this desk send mail at all? */
export const canSend = async (workspaceId?: string): Promise<boolean> => !!fromOf(await (await openMail(workspaceId)).box());

/** To whoever wrote last, and to everybody who got that mail as well. Null: nothing here can send a mail to them. */
export async function addressees(ticket: DeskRow, workspaceId?: string, store?: MailStore): Promise<Addressees | null> {
  const mail = store ?? await openMail(workspaceId);
  const box = await mail.box();
  const from = fromOf(box);
  if (!from) return null;
  const customer = ticket.requester.email?.toLowerCase();
  // Not what a teammate wrote, nor the form on the website: then the customer is who the ticket says.
  const last = (await mail.ofTicket(ticket.id)).findLast((r) => r.direction === 'in' && !r.leftOut && r.message && (r.from.address === customer || !sameFirm(r.from.address, from)));
  const to: Address | undefined = last ? (last.replyTo ? { address: last.replyTo } : last.from) : customer ? { address: customer, name: ticket.requester.name } : undefined;
  if (!to || NOWHERE.test(to.address)) return null;
  const seen = new Set([to.address, from, ...(last ? [last.from.address] : [])]);
  const cc = [...(last ? [...last.to, ...last.cc] : []), ...(customer ? [{ address: customer, name: ticket.requester.name }] : [])]
    .filter((a) => !seen.has(a.address) && seen.add(a.address) && !NOWHERE.test(a.address)).slice(0, MAX_RECIPIENTS);
  return { to, cc, last, from, box };
}

const addressIn = (text: string): string => (/<([^>]+)>/.exec(text)?.[1] ?? text).trim().toLowerCase();

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const toHtml = (text: string): string => text.trim().split(/\n{2,}/)
  .map((p) => `<p>${escape(p).replace(/\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/g, (url) => `<a href="${url}">${url}</a>`).replace(/\n/g, '<br>\n')}</p>`).join('\n');

/** The conversation so far, the newest on top and each one deeper, as mail programs write it. */
function quoted(messages: DeskMessage[], own: string, timeZone: string | undefined): { text: string; html: string } {
  const [newest, ...older] = messages;
  if (!newest) return { text: '', html: '' };
  const when = new Date(newest.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
  const head = `On ${when}${timeZone === 'UTC' ? ' UTC' : ''}, ${newest.from.name} wrote:`;
  const below = quoted(older, own, timeZone);
  const text = [newest.body, below.text].filter(Boolean).join('\n\n').split('\n').map((l) => (l ? `>${l.startsWith('>') ? '' : ' '}${l}` : '>')).join('\n');
  return {
    text: `${head}\n${text}`,
    html: `<div class="gmail_quote"><p>${escape(head)}</p>\n<blockquote type="cite" style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">\n${toHtml(newest.body)}\n${below.html}\n</blockquote></div>`,
  };
}

interface Outgoing { /** None: a mail of the program itself. */ ticket?: string; from: string; name: string; to: Address[]; cc: Address[]; subject: string; text: string; html: string; messageId: string; references: string[]; auto: boolean }

/** Hands it over. Returns what went wrong, in words. */
async function post(box: Mailbox, out: Outgoing): Promise<string | null> {
  const headers: Record<string, string> = {
    'X-CLIaaS-Message': out.messageId,
    // Said by every honest program, so that no other program answers it (RFC 3834).
    ...(out.auto ? { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } : {}),
  };
  const inReplyTo = out.references.at(-1);
  // Some servers put a Message-ID of their own on it. This one stays, and comes back with the answer.
  const references = [...(out.ticket ? [`<ticket-${out.ticket}@${domainOf(out.from)}>`] : []), ...out.references];
  if (!box.connection) {
    const written = (a: Address) => (a.name ? `"${a.name.replace(/["\\\r\n]/g, '')}" <${a.address}>` : a.address);
    const sent = await getProvider().send({
      to: out.to[0].address, cc: out.cc.map((a) => a.address), from: written({ address: out.from, name: out.name }), subject: out.subject, text: out.text, html: out.html,
      headers: { ...headers, 'Message-ID': out.messageId, ...(inReplyTo ? { 'In-Reply-To': inReplyTo } : {}), ...(references.length ? { References: references.join(' ') } : {}) },
    });
    return sent.success ? null : sent.error ?? 'The mail was not accepted.';
  }
  let transport: Awaited<ReturnType<typeof smtpTo>> | undefined;
  try {
    transport = await smtpTo(box.connection, passwordOf(box.connection));
    const mailbox = (a: Address) => ({ name: a.name ?? '', address: a.address });
    const sent = await transport.sendMail({
      from: { name: out.name, address: out.from }, to: out.to.map(mailbox), cc: out.cc.map(mailbox), subject: out.subject, text: out.text, html: out.html,
      messageId: out.messageId, inReplyTo, references, headers,
    });
    return sent.rejected?.length ? `${sent.rejected.map(String).join(', ')} was refused. ${sent.response ?? ''}`.trim() : null;
  } catch (err) {
    return inWords(err, box.connection.smtp, box.connection.user).text;
  } finally {
    transport?.close();
  }
}

/** Our own ids begin with the ticket: see OURS in take.ts. */
const idFor = (ticket: string, message: string, from: string): string => `<ticket-${ticket}.${message}@${domainOf(from)}>`;

const isSomebody = (name: string | undefined): name is string => !!name && name !== 'You' && name !== 'Teammate';

function signer(message: DeskMessage, box: Mailbox): string {
  const { from, approvedBy } = message;
  if (from.kind === 'agent' && approvedBy && box.settings.signAs === 'person') return isSomebody(approvedBy) ? approvedBy : '';
  return isSomebody(from.name) ? from.name : '';
}

/** In the order in which the thread grew. The first ones matter most when it is long. */
const chain = (last: MailRecord | undefined): string[] => {
  const all = last ? [...new Set([...[...last.references].reverse(), last.messageId])].filter(Boolean) : [];
  return all.length > 20 ? [...all.slice(0, 2), ...all.slice(-18)] : all;
};

async function tooMany(mail: MailStore, to: string): Promise<boolean> {
  const sent = await mail.automatic(to, new Date(Date.now() - HOUR_MS));
  return sent.to >= AUTOMATIC.to || sent.all >= AUTOMATIC.all;
}

/** `byHand`: a person asked for this mail. Returns what went wrong. */
export async function sendAnswer(thread: DeskThread, message: DeskMessage, workspaceId?: string, byHand = false): Promise<string | null> {
  const mail = await openMail(workspaceId);
  const way = await addressees(thread.ticket, workspaceId, mail);
  if (!way) return 'Nothing is connected that could send it.';
  const { to, cc, last, from, box } = way;
  const auto = message.from.kind === 'agent' && !message.approvedBy && !byHand;
  if (auto && last?.auto) return 'The last mail was written by a program. A person has to answer it.';
  if (auto && await tooMany(mail, to.address)) return `${to.address} got ${AUTOMATIC.to} answers from agents within an hour. A person has to send this one.`;

  const name = signer(message, box);
  const signature = box.settings.signature.split('\n').filter((l) => name || !l.includes('{name}')).join('\n').replaceAll('{name}', name).trim();
  const earlier = thread.messages.filter((m) => m.kind === 'reply' && m.id !== message.id && m.at <= message.at).reverse().slice(0, QUOTED.messages);
  let room = QUOTED.characters;
  const fits = earlier.filter((m) => (room -= m.body.length) > 0);
  const below = quoted(fits, from, (await mail.firm()).timeZone);
  const out: Outgoing = {
    ticket: thread.ticket.id, from, name: [name, box.settings.name].filter(Boolean).join(', '), to: [to], cc, subject: `Re: ${bare(last?.subject ?? '') || thread.ticket.subject}`,
    text: [message.body.trim(), signature && `-- \n${signature}`, below.text].filter(Boolean).join('\n\n'),
    html: [toHtml(message.body), signature && `<div class="gmail_signature" style="color:#555">${escape(signature).replace(/\n/g, '<br>\n')}</div>`, below.html && `<br>\n${below.html}`].filter(Boolean).join('\n'),
    messageId: idFor(thread.ticket.id, message.id, from), references: chain(last), auto,
  };
  const error = await post(box, out);
  if (!error) await remember(mail, out, message.id);
  return error;
}

async function remember(mail: MailStore, out: Outgoing, message?: string): Promise<void> {
  await mail.replace({
    id: idFrom(mail.desk, out.messageId), direction: 'out', messageId: out.messageId, at: new Date().toISOString(), ...(out.ticket ? { ticketId: out.ticket } : {}), ...(message ? { message } : {}),
    from: { address: out.from, name: out.name }, to: out.to, cc: out.cc, subject: out.subject, references: out.references, ...(out.auto ? { auto: true } : {}),
  });
}

/** "We have your mail": once, for a new ticket, if the desk wants it. */
export async function confirm({ ticket }: DeskThread, m: Mail, address: string, { desk, mail }: Taking): Promise<void> {
  const box = await mail.box();
  const text = box.settings.confirmation.replaceAll('{number}', ticket.number).trim();
  const way = text && !desk.sample ? await addressees(ticket, desk.options.workspaceId, mail) : null;
  if (!way || await tooMany(mail, address)) return;
  const out: Outgoing = {
    ticket: ticket.id, from: way.from, name: box.settings.name, to: [{ address }], cc: [], subject: `Re: ${bare(m.subject) || ticket.subject}`, text, html: toHtml(text),
    messageId: idFor(ticket.id, 'received', way.from), references: [...[...m.references].reverse(), m.messageId].filter(Boolean), auto: true,
  };
  // Written down first: if the program ends here, they get none rather than two.
  await remember(mail, out);
  const error = await post(box, out);
  await desk.mark(ticket.id, error ? `The confirmation to ${address} could not be sent: ${error}` : `Confirmation sent to ${address}.`);
}

/**
 * A link for a customer, from the address of the desk. Whoever can open the mailbox
 * finds it among the sent mails, so a teammate's way in never goes by here.
 * Returns what went wrong.
 */
export async function sendLink(workspaceId: string | undefined, to: string, subject: string, text: string): Promise<string | null> {
  const mail = await openMail(workspaceId);
  const box = await mail.box();
  const from = fromOf(box);
  if (!from) return 'Nothing is connected that could send it.';
  if (NOWHERE.test(to)) return 'Nobody gets mail at this address.';
  const out: Outgoing = {
    from, name: box.settings.name, to: [{ address: to }], cc: [], subject, text, html: toHtml(text), messageId: `<link-${crypto.randomUUID()}@${domainOf(from)}>`, references: [], auto: true,
  };
  // Known before it comes back from the folder of sent mails.
  await remember(mail, out);
  return post(box, out);
}
