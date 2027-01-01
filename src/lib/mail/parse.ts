/** A mail as it came over the wire, read into what the desk needs. */

import { simpleParser, type AddressObject, type Attachment } from 'mailparser';
import type { NewFile } from '../desk/types';
import { bodyOf } from './text';
import type { Address, Mail } from './types';

export const MAX_FILE = 20 * 1024 * 1024;
/** A longer text is no letter but a log somebody pasted. */
const MAX_TEXT = 100_000;
/** Pictures inside the text smaller than this are logos and lines of a signature. */
const SMALL_PICTURE = 6 * 1024;
/** Proofs of who wrote it: nothing to read. */
const SEALS = new Set(['application/pkcs7-signature', 'application/x-pkcs7-signature', 'application/pgp-signature', 'application/pgp-keys', 'application/pgp-encrypted']);

const addressesOf = (found?: AddressObject | AddressObject[]): Address[] => [found ?? []].flat()
  .flatMap((o) => o.value).flatMap((a) => (a.group ? a.group : [a]))
  .filter((a) => a.address?.includes('@'))
  .map((a) => ({ address: a.address!.trim().toLowerCase(), ...(a.name?.trim() ? { name: a.name.trim().replace(/^['"]|['"]$/g, '') } : {}) }));

export const idsIn = (text: string | string[] | undefined): string[] => [text ?? []].flat().join(' ').match(/<[^<>\s]+>/g) ?? [];

/** What a mail server says when it could not hand a mail over (RFC 3464), or as much of it as older ones say. */
function bounceOf(report: string, original: string, headers: Map<string, string>, text: string): Mail['bounce'] {
  const field = (name: string): string | undefined => new RegExp(`^${name}:\\s*(.+(?:\\r?\\n[ \\t]+.+)*)`, 'im').exec(report)?.[1].replace(/\s+/g, ' ').trim();
  const from = headers.get('from') ?? '';
  const said = report ? /delivery-status/i.test(headers.get('content-type') ?? '') || !!field('Action') : false;
  const daemon = /\b(?:mailer-daemon|postmaster|mail delivery (?:sub)?system)\b/i.test(from) && (headers.has('x-failed-recipients') || /^<?>?$/.test(headers.get('return-path') ?? 'x')
    || /undeliver|undelivered|delivery (?:status|failure|has failed|incomplete)|returned mail|failure notice|unzustellbar|nicht zugestellt|non remis|no se puede entregar|mancata consegna/i.test(headers.get('subject') ?? ''));
  if (!said && !daemon) return undefined;
  const status = field('Status') ?? /\b([45]\.\d{1,3}\.\d{1,3})\b/.exec(text)?.[1] ?? '';
  const to = (field('Final-Recipient') ?? field('Original-Recipient') ?? headers.get('x-failed-recipients') ?? /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/.exec(text)?.[0])?.replace(/^rfc822;\s*/i, '').replace(/[<>]/g, '').trim().toLowerCase();
  const server = field('Diagnostic-Code')?.replace(/^\w+;\s*/, '') ?? '';
  const why = /^[45]\.1\./.test(status) || /user unknown|no such user|does not exist|unknown recipient/i.test(server) ? 'there is no such mailbox'
    : /^[45]\.2\.2/.test(status) ? 'the mailbox is full'
      : /^[45]\.7\./.test(status) ? 'their server refused it'
        : /^[45]\.4\./.test(status) ? 'their server could not be reached' : 'it came back';
  return {
    failed: !/^(?:delayed|delivered|relayed|expanded)/i.test(field('Action') ?? 'failed'),
    ...(to ? { to } : {}), why: server && !/mailbox/.test(why) ? `${why} (${server.slice(0, 200)})` : why,
    original: /^message-id:\s*(<[^>]+>)/im.exec(original)?.[1] ?? /<ticket-[^<>\s]+@[^<>\s]+>/.exec(`${original}\n${text}`)?.[0],
  };
}

const isPicture = (a: Attachment): boolean => a.contentType.startsWith('image/');

export function nameOfFile(name: string | undefined, type: string): string {
  const safe = (name ?? '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069"<>|:*?\\/]+/g, '_').trim().slice(-150);
  return safe || `file.${/^[\w-]+\/(?:x-)?([\w-]{2,5})/.exec(type)?.[1] ?? 'bin'}`;
}

/** `whole`: false when only the beginning of a very large mail was fetched. */
export async function parseMail(source: Buffer | string, more: { at?: Date; whole?: boolean } = {}): Promise<Mail> {
  const mail = await simpleParser(source, { skipTextToHtml: true, skipHtmlToText: true, skipImageLinks: true, keepCidLinks: true, keepDeliveryStatus: true, checksumAlgo: false });
  const headers = new Map<string, string>();
  for (const { key, line } of mail.headerLines) if (!headers.has(key)) headers.set(key, line.slice(line.indexOf(':') + 1).replace(/\r?\n[ \t]+/g, ' ').trim());

  const html = typeof mail.html === 'string' ? mail.html : undefined;
  const body = bodyOf(mail.text, html);
  const cut = body.text.length > MAX_TEXT;
  const part = (type: RegExp): string => mail.attachments.find((a) => type.test(a.contentType))?.content.toString('utf-8', 0, 20_000) ?? '';
  const bounce = bounceOf(part(/^message\/(?:global-)?delivery-status$/), part(/^(?:message\/rfc822|message\/global|text\/rfc822-headers|message\/rfc822-headers)$/), headers, (mail.text ?? body.text).slice(0, 10_000));

  const files = mail.attachments
    .filter((a) => !SEALS.has(a.contentType) && !(a.related && isPicture(a) && a.size < SMALL_PICTURE))
    .map((a, i, all): NewFile => {
      const half = more.whole === false && i === all.length - 1;
      const kept = a.size <= MAX_FILE && !half;
      const name = a.contentType === 'message/rfc822' && !a.filename ? 'mail.eml' : nameOfFile(a.filename, a.contentType);
      return { name, type: a.contentType, size: half ? 0 : a.size, ...(kept ? { bytes: a.content } : {}) };
    });
  const date = mail.date && !Number.isNaN(mail.date.getTime()) ? mail.date : undefined;
  const at = more.at ?? date ?? new Date();
  return {
    messageId: mail.messageId?.trim() ?? '',
    references: [...new Set([...idsIn(mail.inReplyTo), ...idsIn(mail.references).reverse()])].slice(0, 50),
    from: addressesOf(mail.from)[0] ?? { address: '' },
    replyTo: addressesOf(mail.replyTo)[0],
    to: addressesOf(mail.to), cc: addressesOf(mail.cc),
    subject: (mail.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
    at: at > new Date() ? new Date() : at,
    text: cut ? `${body.text.slice(0, MAX_TEXT)}\n\n(${(body.text.length - MAX_TEXT).toLocaleString('en-GB')} more characters were left out.)` : body.text,
    rest: body.rest.slice(0, MAX_TEXT),
    files, headers, ...(bounce ? { bounce } : {}),
  };
}
