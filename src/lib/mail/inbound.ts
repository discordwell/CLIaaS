/** Mails that a provider passes on by web request: SendGrid, Postmark, or any program that can post a mail as it is. */

import { MAX_FILE, idsIn, nameOfFile, parseMail } from './parse';
import { bodyOf } from './text';
import type { Address, Mail } from './types';
import type { NewFile } from '../desk/types';

type Fields = Record<string, unknown>;

const addressesOf = (text: unknown): Address[] => String(text ?? '').slice(0, 20_000).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).flatMap((part) => {
  const [, name = '', address = part] = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(part) ?? [];
  return address.includes('@') ? [{ address: address.trim().toLowerCase(), ...(name.trim() ? { name: name.trim() } : {}) }] : [];
});

const headersOf = (raw: unknown): Map<string, string> => new Map(Array.isArray(raw)
  ? (raw as Array<{ Name: string; Value: string }>).map((h) => [String(h.Name).toLowerCase(), String(h.Value)])
  : String(raw ?? '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).filter((l) => l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')).toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));

async function filesOf(f: Fields): Promise<NewFile[]> {
  const files: NewFile[] = [];
  for (const a of Array.isArray(f.Attachments) ? f.Attachments as Array<{ Name?: string; ContentType?: string; Content?: string }> : []) {
    const bytes = Buffer.from(a.Content ?? '', 'base64');
    const type = a.ContentType ?? 'application/octet-stream';
    files.push({ name: nameOfFile(a.Name, type), type, size: bytes.length, ...(bytes.length <= MAX_FILE ? { bytes } : {}) });
  }
  for (const value of Object.values(f)) {
    if (!(value instanceof File)) continue;
    const type = value.type || 'application/octet-stream';
    files.push({ name: nameOfFile(value.name, type), type, size: value.size, ...(value.size <= MAX_FILE ? { bytes: Buffer.from(await value.arrayBuffer()) } : {}) });
  }
  return files;
}

/** Null: there is no sender in it, so it is no mail. */
export async function mailFrom(request: Request): Promise<Mail | null> {
  const type = request.headers.get('content-type') ?? '';
  if (/^(?:message\/rfc822|text\/plain|application\/octet-stream)/.test(type)) return named(await parseMail(Buffer.from(await request.arrayBuffer())));
  const form = /^(?:multipart\/form-data|application\/x-www-form-urlencoded)/.test(type);
  const f = (form ? Object.fromEntries((await request.formData()).entries()) : await request.json()) as Fields;
  if (!f || typeof f !== 'object') return null;
  // SendGrid with "POST the raw, full MIME message", Mailgun with a route that ends in "mime", or our own field.
  const raw = f.email ?? f['body-mime'] ?? f.raw;
  if (typeof raw === 'string' && /^[\w-]+:/m.test(raw)) return named(await parseMail(raw));

  const pick = (...names: string[]): unknown => names.map((n) => f[n]).find((v) => typeof v === 'string' && v);
  const headers = headersOf(f.Headers ?? f.headers);
  const full = f.FromFull as { Email?: string; Name?: string } | undefined;
  const from = full?.Email ? { address: full.Email.toLowerCase(), ...(full.Name ? { name: full.Name } : {}) } : addressesOf(pick('from', 'From', 'sender'))[0];
  if (!from) return null;
  const name = pick('fromName');
  const html = pick('html', 'HtmlBody', 'htmlBody') as string | undefined;
  const inReplyTo = String(pick('inReplyTo') ?? headers.get('in-reply-to') ?? '');
  const references = String(pick('references') ?? headers.get('references') ?? '');
  const now = new Date();
  return {
    messageId: idsIn(headers.get('message-id') ?? String(pick('messageId') ?? ''))[0] ?? '', references: [...new Set([...idsIn(inReplyTo), ...idsIn(references).reverse()])],
    from: name && !from.name ? { ...from, name: String(name) } : from, replyTo: addressesOf(pick('ReplyTo') ?? headers.get('reply-to'))[0],
    to: addressesOf(pick('to', 'To', 'recipient')), cc: addressesOf(pick('cc', 'Cc')),
    subject: String(pick('subject', 'Subject') ?? '').replace(/\s+/g, ' ').trim().slice(0, 500), at: now,
    ...bodyOf(pick('text', 'TextBody', 'textBody', 'body') as string | undefined, html), files: await filesOf(f), headers,
  };
}

const named = (m: Mail): Mail | null => (m.from.address ? m : null);
