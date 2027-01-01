/** Getting through to the two servers of a mailbox, and saying in plain words why it did not work. */

import { lookup } from 'dns/promises';
import { BlockList, isIP } from 'net';
import { unseal } from './secret';
import type { Connection, Problem, Server } from './types';

const inside = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const) inside.addSubnet(net, bits);
for (const [net, bits] of [['::', 127], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) inside.addSubnet(net, bits, 'ipv6');

const MAIL_PORTS = new Set([25, 143, 465, 587, 993, 2525]);

/**
 * On an installation with accounts somebody who only has an account types in a server. It must not
 * become a way into the network this program stands in.
 */
const mayGoInside = (): boolean => !process.env.DATABASE_URL || process.env.CLIAAS_MAIL_PRIVATE === '1';

export class CannotReach extends Error {}

interface Place { host: string; servername?: string; inside: boolean }

/** The address is looked up once and then used, so that the name cannot lead somewhere else a moment later. */
async function placeOf(host: string): Promise<Place> {
  const found = await lookup(host, { all: true, verbatim: true });
  const { address, family } = found.find((f) => f.family === 4) ?? found[0];
  const isInside = inside.check(address, family === 6 ? 'ipv6' : 'ipv4');
  if (isInside && !mayGoInside()) throw new CannotReach(`${host} is inside the network of this program. Whoever runs it can allow that with CLIAAS_MAIL_PRIVATE=1.`);
  return { host: address, ...(isIP(host) ? {} : { servername: host }), inside: isInside };
}

export const reachable = (host: string): Promise<string | null> => placeOf(host).then((p) => p.host, () => null);

async function way({ host, port }: Server): Promise<Place> {
  if (!mayGoInside() && !MAIL_PORTS.has(port)) throw new CannotReach(`${port} is not a port of a mail server.`);
  return placeOf(host);
}

export const SLOW_MS = 20_000;

export async function imapTo({ imap, user }: Connection, password: string, patience = SLOW_MS) {
  const [{ ImapFlow }, place] = await Promise.all([import('imapflow'), way(imap)]);
  const client = new ImapFlow({
    host: place.host, port: imap.port, secure: imap.secure, servername: place.servername, auth: { user, pass: password }, logger: false,
    // Inside one's own network a server may be without a certificate.
    ...(imap.secure || place.inside ? {} : { doSTARTTLS: true }), tls: { rejectUnauthorized: !place.inside },
    connectionTimeout: patience, greetingTimeout: patience, socketTimeout: 5 * 60_000, autoIdleDelay: 300, clientInfo: { name: 'CLIaaS' }, missingIdleCommand: 'NOOP',
  });
  // Without a listener a broken line would end the whole program. What is waiting for an answer fails by itself.
  client.on('error', () => {});
  return client;
}

export async function smtpTo({ smtp, user }: Connection, password: string, patience = SLOW_MS) {
  const [{ createTransport }, place] = await Promise.all([import('nodemailer').then((m) => m.default), way(smtp)]);
  return createTransport({
    host: place.host, port: smtp.port, secure: smtp.secure, auth: { user, pass: password },
    requireTLS: !smtp.secure && !place.inside, tls: { rejectUnauthorized: !place.inside, ...(place.servername ? { servername: place.servername } : {}) },
    connectionTimeout: patience, greetingTimeout: patience, socketTimeout: 60_000, dnsTimeout: patience, disableFileAccess: true, disableUrlAccess: true,
  });
}

export function passwordOf(c: Connection): string {
  const password = unseal(c.password);
  if (password === null) throw new CannotReach('The password cannot be read: AUTH_SECRET is not the one it was saved with. Enter it again.');
  return password;
}

interface MailError extends Error { code?: string; responseCode?: number; response?: unknown; responseText?: unknown; authenticationFailed?: boolean; cert?: { subject?: { CN?: string }; subjectaltname?: string } }

/** What a person can do something with. */
export function inWords(err: unknown, at: Server, user: string): Omit<Problem, 'at'> {
  const e = (err instanceof Error ? err : new Error(String(err))) as MailError;
  const { host, port } = at;
  const said = ([e.responseText, e.response].find((r) => typeof r === 'string') as string | undefined ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const code = e.code ?? '';
  const text = `${code} ${e.message}`;
  if (e instanceof CannotReach) return { text: e.message, ...(e.message.startsWith('The password') ? { password: true } : {}) };
  if (e.authenticationFailed || code === 'EAUTH' || e.responseCode === 535 || e.responseCode === 534) {
    return { text: `${host} did not accept the password for ${user}.${said ? ` It says: “${said}”` : ''}`, password: true };
  }
  if (/ENOTFOUND|EAI_AGAIN|EDNS|ENODATA/.test(text)) return { text: `There is no server called ${host}.` };
  if (/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/.test(text)) return { text: `${host} does not answer on port ${port}.` };
  if (/CERT|self.signed|certificate|altnames/i.test(text)) {
    const names = e.cert?.subjectaltname?.match(/DNS:([^,\s]+)/g)?.map((n) => n.slice(4)).filter((n) => !n.startsWith('*')) ?? [];
    const other = names.find((n) => /^(?:imap|smtp|mail)\./.test(n)) ?? names[0] ?? e.cert?.subject?.CN;
    return { text: other && other !== host ? `The certificate of ${host} belongs to ${other}. Enter that name as the server.` : `The certificate of ${host} is not valid.` };
  }
  if (/STARTTLS|ETLS/i.test(text)) return { text: `${host} offers no encryption on port ${port}. Try ${port === 143 ? 993 : 465}.` };
  if (/wrong version number|ssl3_get_record|packet length too long|EPROTO/i.test(text)) return { text: `${host} does not speak TLS on port ${port}. Try ${at.secure && port !== 993 && port !== 465 ? 'without “TLS from the start”' : port === 993 ? 143 : 587}.` };
  if (/timeout|ETIMEDOUT|ESOCKETTIMEDOUT|UPGRADE_TIMEOUT|did not/i.test(text)) return { text: `${host} did not answer on port ${port} in time.` };
  if (/ECONNRESET|EPIPE|clos(?:e|ed)\b|NoConnection|not available|ESOCKET|ECONNECTION/i.test(text)) return { text: `${host} closed the line.${said ? ` It says: “${said}”` : ''}` };
  return { text: `${host} says: “${said || e.message.slice(0, 200)}”` };
}

export interface Tried {
  imap: { ok: true; folders: Record<string, { validity: string; last: number }>; mails: number } | { ok: false; error: string; password?: boolean };
  smtp: { ok: true } | { ok: false; error: string; password?: boolean };
}

async function tryImap(c: Connection, password: string, patience: number): Promise<Tried['imap']> {
  let client: Awaited<ReturnType<typeof imapTo>> | undefined;
  try {
    client = await imapTo(c, password, patience);
    await client.connect();
    const inbox = await client.status('INBOX', { uidNext: true, uidValidity: true, messages: true });
    if (!inbox || !inbox.uidNext) throw new Error('There is no INBOX.');
    return { ok: true, folders: { INBOX: { validity: String(inbox.uidValidity), last: inbox.uidNext - 1 } }, mails: inbox.messages ?? 0 };
  } catch (err) {
    const { text, password: wrong } = inWords(err, c.imap, c.user);
    return { ok: false, error: text, ...(wrong ? { password: true } : {}) };
  } finally {
    client?.close();
  }
}

async function trySmtp(c: Connection, password: string, patience: number): Promise<Tried['smtp']> {
  let transport: Awaited<ReturnType<typeof smtpTo>> | undefined;
  try {
    transport = await smtpTo(c, password, patience);
    await transport.verify();
    return { ok: true };
  } catch (err) {
    const { text, password: wrong } = inWords(err, c.smtp, c.user);
    return { ok: false, error: text, ...(wrong ? { password: true } : {}) };
  } finally {
    transport?.close();
  }
}

/** Signs in on both sides. Nothing is read, nothing is sent. */
export async function tryBoth(c: Connection, password: string, patience = SLOW_MS): Promise<Tried> {
  const [imap, smtp] = await Promise.all([tryImap(c, password, patience), trySmtp(c, password, patience)]);
  return { imap, smtp };
}
