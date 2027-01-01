/**
 * Invented helpdesk exports with real dirt in known amounts, to prove the import with.
 *
 *   pnpm tsx scripts/make-dirty-exports.ts DIR [FORMAT...] [--tickets=N] [--later]
 *
 * Writes DIR/FORMAT/… and DIR/FORMAT.expected.json: every ticket and message that must arrive, and every problem
 * the report must name. With --later it is the export of the next day: 10 tickets went on, 5 are new. The same seed gives the same bytes. The tests use `makeExport` with a handful of tickets.
 */

import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { crc32, deflateRawSync, gzipSync } from 'zlib';

export interface ExpectedExport {
  tickets: string[];
  messages: string[];
  problems: Record<string, number>;
}
export interface MadeExport {
  files: Array<{ name: string; bytes: Buffer }>;
  expected: ExpectedExport;
  /** Dates without a zone are meant in this one. */
  zone: string;
}

type Dirt = 'broken' | 'gone' | 'twice' | 'nobody' | 'future' | 'undated' | 'status' | 'priority' | 'long' | 'empty' | 'formula' | 'nul' | 'messageTwice' | 'western';
interface Someone { id: number; name: string; email: string; org?: number; staff?: boolean; lost?: boolean; as?: Someone }
interface Mail { id: number; from: Someone | null; text: string; html: string; at: Date; note: boolean; twice?: boolean }
interface Case {
  id: number; subject: string; status: number; priority: number; asked: Someone | null; owner: Someone | null; tags: string[]; at: Date; moved: Date; mails: Mail[]; dirt?: Dirt;
}

export const STATUSES = ['open', 'pending', 'on_hold', 'solved', 'closed'];
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const ODD_STATUS = 'Waiting for parts';
const ODD_PRIORITY = 'Someday';
const NOW = Date.UTC(2026, 11, 30, 18);
const MINUTE = 60_000;

const FIRST = ['Ana', 'Jörg', 'Chloé', 'Omar', 'Zoë', 'Łukasz', 'Siân', 'Mateo', 'Ingrid', 'Noor', 'Tomáš', 'Bea'];
const LAST = ['Müller', 'García', 'Dupré', 'Okafor', 'Lindström', 'Costa', 'Novak', 'O’Hara', 'Ferreira', 'Sørensen', 'Weiß', 'Price'];
const WORDS = 'the order printer shows a wrong total after our last update please check my invoice again since yesterday nothing works and customers are waiting for their café menu at the counter'.split(' ');
const SUBJECTS = ['Invoice is wrong', 'Can’t log in', 'Export stops at row 5,000', 'Refund; second try', 'He said "no"', 'Rückfrage zur Rechnung', 'مشكلة في الدفع', 'Printer 🖨️ prints blanks', '領収書について', 'Où est mon colis ?'];
const EXTRA = ['', '', '', ' 👩‍🔧🙏', ' شكرا جزيلا لكم', ' – “thanks” …', ' 5 < 6 & 7 > 2', ' ありがとう'];

function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const escape = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A mail as Outlook would send it: paragraphs, entities, a style sheet and a tracking pixel. */
const asHtml = (paragraphs: string[]): string =>
  `<html><head><style>p{margin:0}</style></head><body><!-- x -->${paragraphs.map((p) => `<p class="MsoNormal">${escape(p).replace(/ /g, () => ' ')}</p>`).join('\r\n')}<img src="https://track.example/o.gif" width="1" height="1"></body></html>`;

interface World { people: Someone[]; staff: Someone[]; orgs: Array<{ id: number; name: string }>; cases: Case[]; strays: Mail[]; dirt: Record<Dirt, number> }

function world(count: number, seed: number, only?: Dirt[]): World {
  const rnd = random(seed);
  const pick = <T>(list: T[]): T => list[Math.floor(rnd() * list.length)];
  const some = (share: number): number => Math.max(1, Math.round(count * share));
  const dirt: Record<Dirt, number> = {
    broken: some(0.0012), gone: some(0.002), twice: some(0.0015), nobody: some(0.0018), future: some(0.0007), undated: some(0.0009), status: some(0.003), priority: some(0.0011),
    long: some(0.0002), empty: some(0.0013), formula: some(0.0006), nul: some(0.0008), messageTwice: some(0.0014), western: some(0.0025),
  };
  for (const d of Object.keys(dirt) as Dirt[]) if (only && !only.includes(d)) dirt[d] = 0;

  const orgs = Array.from({ length: Math.ceil(count / 15) }, (_, i) => ({ id: 7000 + i, name: `${pick(LAST)} & Söhne ${i}` }));
  const staff = Array.from({ length: 6 }, (_, i): Someone => ({ id: 100 + i, name: `${FIRST[i]} Desk`, email: `agent${i}@desk.example`, staff: true }));
  const people = Array.from({ length: Math.ceil(count / 3) + 4 }, (_, i): Someone => ({ id: 5000 + i, name: `${pick(FIRST)} ${pick(LAST)}`, email: `c${i}@shop${i % 90}.example`, ...(i % 3 ? { org: pick(orgs).id } : {}) }));
  people[0].lost = true;
  const twin: Someone = { ...people[1], id: 4999, name: 'Second Record', as: people[1] };
  people.push(twin);

  const order = Array.from({ length: count }, (_, i) => i).sort(() => rnd() - 0.5);
  const given = new Map<number, Dirt>();
  for (const [d, n] of Object.entries(dirt) as Array<[Dirt, number]>) for (let i = 0; i < n; i++) given.set(order.pop()!, d);

  let mailId = 900_000;
  const text = (western: boolean): string[] => Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, i) =>
    Array.from({ length: 6 + Math.floor(rnd() * 30) }, () => pick(WORDS)).join(' ') + (i === 0 && !western ? pick(EXTRA) : ''));
  const cases = Array.from({ length: count }, (_, i): Case => {
    const d = given.get(i);
    const asked = i === 0 ? people[0] : i === 1 ? twin : pick(people);
    const at = new Date(Math.floor((NOW - rnd() ** 2 * 700 * 24 * 60 * MINUTE - 20 * 24 * 60 * MINUTE) / MINUTE) * MINUTE);
    let last = at.getTime();
    const owner = rnd() < 0.7 ? pick(staff) : null;
    const mails = Array.from({ length: 1 + Math.floor(rnd() * 7) }, (_, j): Mail => {
      const paragraphs = d === 'long' && j === 0 ? Array.from({ length: 2000 }, (_, k) => `${k} ${WORDS.slice(0, 18).join(' ')}`) : text(d === 'western');
      const mail: Mail = {
        id: mailId++, from: d === 'nobody' ? null : j % 2 ? owner ?? staff[0] : asked, text: paragraphs.join('\n\n'), html: asHtml(paragraphs), at: new Date(last), note: j % 2 === 1 && rnd() < 0.2,
      };
      last += Math.ceil(rnd() * 600) * MINUTE;
      return mail;
    });
    if (d === 'nobody') mails.length = 1;
    if (d === 'empty') mails.push({ ...mails[0], id: mailId++, text: '', html: '<div><br></div>' });
    if (d === 'nul') { mails[0].text = `Zero${'\u0000'} inside`; mails[0].html = `<p>Zero${'\u0000'} inside</p>`; }
    if (d === 'messageTwice') mails[0].twice = true;
    const western = d === 'western';
    return {
      id: 20_000 + i, subject: d === 'formula' ? `=HYPERLINK("https://bad.example/${i}","Click")` : western ? `Café Zoë ${i}` : `${pick(SUBJECTS)} ${i}`,
      status: Math.floor(rnd() * 5), priority: Math.floor(rnd() * 4), asked: d === 'nobody' ? null : asked, owner, tags: rnd() < 0.5 ? [pick(['billing', 'bug', 'vip'])] : [],
      at, moved: new Date(last), mails, ...(d ? { dirt: d } : {}),
    };
  });
  const strays = Array.from({ length: some(0.001) }, (): Mail => ({ id: mailId++, from: people[2], text: 'Nobody knows my ticket', html: '<p>Nobody knows my ticket</p>', at: new Date(NOW - 9e9), note: false }));
  return { people, staff, orgs, cases, strays, dirt };
}

/** Every line that must come out at the other end, in a form both sides can write. */
export const ticketLine = (t: { id: string; subject: string; status: string; priority: string; asked: string; owner: string; tags: string[]; at: string }): string =>
  [t.id, t.subject, t.status, t.priority, t.asked, t.owner, [...t.tags].sort().join(','), t.at].join(' | ');
export const messageLine = (m: { ticket: string; from: string; text: string; note: boolean; at: string }): string =>
  [m.ticket, m.from, m.note ? 'note' : 'reply', m.at, m.text.length > 300 ? `${m.text.slice(0, 200)}… ${m.text.length} … ${m.text.slice(-60)}` : m.text].join(' | ').replace(/\n/g, '⏎');

interface Format {
  /** Prefix of names given to people the export does not describe. */
  label?: string;
  zone?: string;
  dirt?: Dirt[];
  /** Lists hold no mails, or only the first one. */
  mails?: 'none' | 'first';
  hasPriority?: boolean;
  /** Where people are not told apart by a number, a second record of one is just the same person. */
  peopleFile?: boolean;
  statuses?: number[];
  make(w: World, problems: Record<string, number>): Array<{ name: string; bytes: Buffer }>;
}

const json = JSON.stringify;
const utf8 = (t: string): Buffer => Buffer.from(t, 'utf-8');
/** Windows-1252, for the few letters used here. */
const western = (t: string): Buffer => Buffer.from(t.replace(/’/g, '\x92').replace(/“/g, '\x93').replace(/”/g, '\x94').replace(/–/g, '\x96'), 'latin1');
const seconds = (d: Date): number => d.getTime() / 1000;
const none = { nul: 0 };

export function zip(entries: Array<{ name: string; bytes: Buffer; packed?: Buffer; size?: number }>): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const packed = e.packed ?? deflateRawSync(e.bytes);
    const name = utf8(e.name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(e.bytes), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(e.size ?? e.bytes.length, 22); head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); head.copy(entry, 6, 4, 28); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(head, name, packed);
    list.push(entry, name);
    at += 30 + name.length + packed.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...list, end]);
}

/** One record as bytes: cut in the middle, or in the wrong encoding, when that is its dirt. */
const written = (c: Case, line: string): Buffer => (c.dirt === 'western' ? western(line) : utf8(c.dirt === 'broken' ? line.slice(0, Math.floor(line.length * 0.6)) : line));
const twice = <T>(cases: Case[], make: (c: Case, again: boolean) => T): T[] => cases.flatMap((c) => (c.dirt === 'twice' ? [make({ ...c, status: (c.status + 1) % 5, moved: new Date(c.moved.getTime() - 5 * MINUTE) }, true), make(c, false)] : [make(c, false)]));
const mailsOf = (c: Case): Mail[] => c.mails.flatMap((m) => (m.twice ? [m, m] : [m]));
const lines = (parts: Buffer[]): Buffer => Buffer.concat(parts.flatMap((p) => [p, utf8('\n')]));
const dateOf = (c: Case, iso: (d: Date) => unknown): unknown => (c.dirt === 'undated' ? null : c.dirt === 'future' ? iso(new Date(Date.UTC(2099, 0, 1))) : iso(c.at));
const iso = (d: Date): string => d.toISOString();

const cell = (v: string, sep: string): string => (v.includes('"') || v.includes('\n') || v.includes(sep) ? `"${v.replace(/"/g, '""')}"` : v);
const inZone = (d: Date, zone: string, locale: string): string =>
  new Intl.DateTimeFormat(locale, { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).replace(',', '');

const ZD_STATUS = ['open', 'pending', 'hold', 'solved', 'closed'];
const FD_STATUS = ['Open', 'Pending', 'Waiting on Third Party', 'Resolved', 'Closed'];
const FD_PRIORITY = ['Low', 'Medium', 'High', 'Urgent'];

export const FORMATS: Record<string, Format> = {
  zendesk: {
    label: 'Zendesk', peopleFile: true,
    make(w, problems) {
      const tickets = twice(w.cases, (c, old) => written(c, json({
        url: `https://acme.zendesk.com/api/v2/tickets/${c.id}.json`, id: c.id, created_at: dateOf(c, iso), updated_at: iso(c.moved), subject: c.subject, description: c.mails[0].text,
        status: c.dirt === 'gone' ? 'deleted' : c.dirt === 'status' && !old ? ODD_STATUS : ZD_STATUS[c.status], priority: c.dirt === 'priority' ? ODD_PRIORITY : c.priority === 1 ? null : PRIORITIES[c.priority],
        tags: c.tags, via: { channel: 'email' }, requester: c.asked ? { id: c.asked.id, ...(c.asked.lost ? {} : { name: c.asked.name, email: c.asked.email }) } : null, assignee_id: c.owner?.id ?? null,
        comments: mailsOf(c).map((m) => ({ id: m.id, author_id: m.from?.id ?? null, html_body: m.html, body: m.text, public: !m.note, created_at: iso(m.at), attachments: m.id % 40 || !m.text ? [] : [{ id: m.id, file_name: 'photo.jpg', content_url: 'https://acme.zendesk.com/attachments/photo.jpg', size: 2048 }] })),
      })));
      const users = [...w.people.filter((p) => !p.lost), ...w.staff].map((p) => utf8(json({ user: { id: p.id, name: p.name, email: p.email, role: p.staff ? 'agent' : 'end-user', organization_id: p.org ?? null } })));
      const stray = w.strays.map((m) => utf8(json({ ticket_id: 1, id: m.id, author_id: m.from!.id, body: m.text, public: true, created_at: iso(m.at) })));
      const files = w.cases.filter((c) => c.dirt !== 'broken' && c.dirt !== 'gone').flatMap((c) => c.mails).filter((m) => m.id % 40 === 0 && m.text).length;
      Object.assign(problems, { unsafe_path: 2, unknown_file: 1, zip_bomb: 1, ...(files ? { attachment: files } : {}) });
      const zeros = Buffer.alloc(80 * 1024 * 1024, 32);
      zeros.write('[');
      return [{
        name: 'export_2026_12_30_acme.zip', bytes: zip([
          { name: 'export_2026_12_30_acme_1.json', bytes: lines(tickets) }, { name: 'export_2026_12_30_acme_2.json', bytes: lines(users) },
          { name: 'export_2026_12_30_acme_3.json', bytes: lines(w.orgs.map((o) => utf8(json({ organization: { id: o.id, name: o.name, domain_names: [] } })))) },
          { name: 'comments.json', bytes: lines(stray) }, { name: '../../etc/cron.d/evil', bytes: utf8('x') }, { name: 'C:\\evil.json', bytes: utf8('{}') },
          { name: '__MACOSX/._x', bytes: utf8('x') }, { name: 'logo.png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]) },
          { name: 'bomb.json', bytes: utf8(''), packed: deflateRawSync(zeros, { level: 9 }), size: zeros.length },
        ]),
      }];
    },
  },
  'zendesk-xml': {
    label: 'Zendesk', dirt: ['broken', 'nobody', 'future', 'undated', 'long', 'empty', 'messageTwice', 'formula', 'western'], peopleFile: true, statuses: [0, 1, 3, 4],
    make: (w, problems) => {
      const el = (name: string, v: unknown): string => (v === null || v === undefined || v === '' ? `<${name} nil="true"/>` : `<${name}>${escape(String(v))}</${name}>`);
      const tickets = w.cases.map((c) => written(c, `<ticket>\n${el('nice-id', c.id)}${el('subject', c.subject)}${el('status-id', { 0: 1, 1: 2, 3: 3, 4: 4 }[c.status])}${el('priority-id', c.priority + 1)}${el('requester-id', c.asked?.id)}${el('assignee-id', c.owner?.id)}${el('current-tags', c.tags.join(' '))}`
        + `${el('created-at', dateOf(c, iso))}${el('updated-at', iso(c.moved))}\n<comments type="array">${mailsOf(c).map((m) => `<comment>${el('id', m.id)}${el('author-id', m.from?.id)}${el('created-at', iso(m.at))}${el('is-public', !m.note)}<value>${escape(m.text)}</value></comment>`).join('\n')}</comments></ticket>`));
      const users = [...w.people.filter((p) => !p.lost), ...w.staff].map((p) => utf8(`<user>${el('id', p.id)}${el('name', p.name)}${el('email', p.email)}${el('roles', p.staff ? 4 : 0)}${el('organization-id', p.org)}</user>`));
      const file = (root: string, parts: Buffer[]) => Buffer.concat([utf8(`<?xml version="1.0" encoding="UTF-8"?>\n<${root} type="array">\n`), lines(parts), utf8(`</${root}>\n`)]);
      if (problems.encoding) problems.encoding = w.cases.filter((c) => c.dirt === 'western').reduce((n, c) => n + `${c.subject}\n${c.mails.map((m) => m.text).join('\n')}`.split('\n').filter((l) => /[^\x00-\x7f]/.test(l)).length, 0);
      return [{ name: 'xml/tickets.xml', bytes: file('tickets', tickets) }, { name: 'xml/users.xml', bytes: file('users', users) }, { name: 'xml/organizations.xml', bytes: file('organizations', w.orgs.map((o) => utf8(`<organization>${el('id', o.id)}${el('name', o.name)}</organization>`))) }];
    },
  },
  'zendesk-view': {
    zone: 'America/New_York', dirt: ['broken', 'nobody', 'future', 'undated', 'status', 'priority', 'formula', 'twice'], mails: 'none',
    make: (w, problems) => {
      Object.assign(problems, { no_zone: 0 });
      const rows = twice(w.cases, (c, old) => {
        const cells = [String(c.id), c.subject, c.asked?.name ?? '', c.asked?.email ?? '', inZone(new Date(String(dateOf(c, iso) ?? 0)), 'America/New_York', 'en-US'), inZone(c.moved, 'America/New_York', 'en-US'), c.owner?.name ?? '-', c.dirt === 'status' && !old ? ODD_STATUS : ZD_STATUS[c.status], c.dirt === 'priority' ? ODD_PRIORITY : PRIORITIES[c.priority], c.tags.join(' ')];
        if (c.dirt === 'undated') cells[4] = '';
        if (!old) problems.no_zone += 1 + (cells[4] ? 1 : 0);
        if (c.dirt === 'broken') { problems.no_zone -= 2; return utf8(`${cells.map((v) => cell(v, ',')).join(',')},one,two`); }
        return utf8(cells.map((v) => cell(v, ',')).join(','));
      });
      return [{ name: 'view.csv', bytes: Buffer.concat([utf8('\ufeffID,Subject,Requester,Requester email,Requested,Updated,Assignee,Ticket status,Priority,Tags\r\n'), ...rows.flatMap((r) => [r, utf8('\r\n')])]) }];
    },
  },
  freshdesk: {
    label: 'Freshdesk', peopleFile: true,
    make: (w, problems) => {
      const ticket = (c: Case, old: boolean) => ({ helpdesk_ticket: {
        id: 9_000_000 + c.id, display_id: c.id, subject: c.subject, description: c.mails[0].text, description_html: c.mails[0].html, status_name: c.dirt === 'status' && !old ? ODD_STATUS : FD_STATUS[c.status],
        priority_name: c.dirt === 'priority' ? ODD_PRIORITY : FD_PRIORITY[c.priority], source_name: 'Email', requester_id: c.asked?.id ?? null, responder_id: c.owner?.id ?? null, tags: c.tags.map((name) => ({ name })), spam: c.dirt === 'gone', deleted: false,
        created_at: dateOf(c, iso), updated_at: iso(c.moved).replace('.000Z', '+00:00'), notes: [...mailsOf({ ...c, mails: c.mails.slice(1) }), ...(c.dirt === 'messageTwice' ? [{ ...c.mails[0], id: 1e7 + c.id }, { ...c.mails[0], id: 1e7 + c.id }] : [])]
          .map((m) => ({ id: m.id, user_id: m.from?.id ?? null, source: m.note ? 2 : 0, incoming: !m.from?.staff, private: m.note, deleted: false, body: m.text, body_html: m.html, created_at: iso(m.at), attachments: [] })),
      } });
      // The first file on one line, the second written out over many.
      const half = Math.floor(w.cases.length / 2);
      const wreck = (line: string) => line.replace('"subject":', '"subject":,');
      const first = twice(w.cases.slice(0, half), (c, old) => (c.dirt === 'broken' ? utf8(wreck(json(ticket(c, old)))) : written(c, json(ticket(c, old)))));
      const second = twice(w.cases.slice(half), (c, old) => written(c, json(ticket(c, old), null, 2).replace(/^/gm, '  ')));
      if (problems.encoding) problems.encoding = Number(w.cases.slice(0, half).some((c) => c.dirt === 'western')) + w.cases.slice(half).filter((c) => c.dirt === 'western').reduce((n, c) => n + json(ticket(c, false), null, 2).split('\n').filter((l) => /[^\x00-\x7f]/.test(l)).length, 0);
      const array = (parts: Buffer[], between: string) => Buffer.concat([utf8('['), ...parts.flatMap((p, i) => (i ? [utf8(between), p] : [p])), utf8(']')]);
      return [{ name: 'Export.zip', bytes: zip([
        { name: 'Tickets0.json', bytes: array(first, ',') }, { name: 'Tickets1.json', bytes: Buffer.concat([utf8('[\n'), array(second, ',\n').subarray(1)]) },
        { name: 'Users0.json', bytes: utf8(json([...w.people.filter((p) => !p.lost), ...w.staff].map((p) => ({ user: { id: p.id, name: p.name, email: p.email, helpdesk_agent: !!p.staff, deleted: false, customer_id: p.org ?? null } })))) },
        { name: 'Companies0.json', bytes: utf8(json(w.orgs.map((o) => ({ company: { id: o.id, name: o.name } })))) },
      ]) }];
    },
  },
  'freshdesk-xml': {
    label: 'Freshdesk', dirt: ['broken', 'gone', 'status', 'nobody', 'undated', 'western'], peopleFile: true,
    make: (w, problems) => {
      const el = (name: string, v: unknown): string => (v === null || v === undefined ? `<${name}/>` : `<${name}>${escape(String(v))}</${name}>`);
      const tickets = w.cases.map((c) => written(c, `<helpdesk-ticket>${el('id', 9e6 + c.id)}${el('display-id', c.id)}${el('subject', c.subject)}<description-html><![CDATA[${c.mails[0].html}]]></description-html>${el('status-name', c.dirt === 'status' ? ODD_STATUS : FD_STATUS[c.status])}${el('priority-name', FD_PRIORITY[c.priority])}`
        + `${el('requester-id', c.asked?.id)}${el('responder-id', c.owner?.id)}${el('spam', false)}${el('deleted', c.dirt === 'gone')}${el('created-at', dateOf(c, iso))}${el('updated-at', iso(c.moved))}<tags>${c.tags.map((t) => `<tag>${el('name', t)}</tag>`).join('')}</tags>`
        + `<notes type="array">${c.mails.slice(1).map((m) => `<helpdesk-note>${el('id', m.id)}${el('body-html', m.html)}${el('user-id', m.from?.id)}${el('private', m.note)}${el('source', 0)}${el('deleted', false)}${el('created-at', iso(m.at))}</helpdesk-note>`).join('')}</notes></helpdesk-ticket>`.replace(/\r\n/g, '')));
      if (problems.encoding) problems.encoding = w.cases.filter((c) => c.dirt === 'western').reduce((n, c) => n + 1 + (/[^\x00-\x7f]/.test(c.mails[0].html.split('\r\n').slice(1).join('')) ? c.mails[0].html.split('\r\n').slice(1).filter((l) => /[^\x00-\x7f]/.test(l)).length : 0), 0);
      const users = [...w.people.filter((p) => !p.lost), ...w.staff].map((p) => utf8(`<user>${el('id', p.id)}${el('name', p.name)}${el('email', p.email)}${el('helpdesk-agent', !!p.staff)}</user>`));
      return [{ name: 'Tickets0.xml', bytes: Buffer.concat([utf8('<?xml version="1.0" encoding="UTF-8"?><helpdesk-tickets type="array">'), lines(tickets), utf8('</helpdesk-tickets>')]) }, { name: 'Users0.xml', bytes: Buffer.concat([utf8('<users type="array">'), lines(users), utf8('</users>')]) }];
    },
  },
  'freshdesk-list': {
    zone: 'Europe/Berlin', dirt: ['undated', 'nobody', 'status', 'priority', 'formula'], mails: 'none',
    make: (w, problems) => {
      problems.no_zone = w.cases.length * 2 - (problems.no_date ?? 0);
      const at = (d: unknown) => (d ? inZone(new Date(String(d)), 'Europe/Berlin', 'sv-SE') : '');
      const rows = w.cases.map((c) => [String(c.id), c.subject, c.dirt === 'status' ? ODD_STATUS : FD_STATUS[c.status], c.dirt === 'priority' ? ODD_PRIORITY : FD_PRIORITY[c.priority], 'Email', c.owner?.name ?? 'No Agent', at(dateOf(c, iso)), at(c.moved), c.tags.join(','), c.asked?.name ?? '', c.asked?.email ?? ''].map((v) => cell(v, '\t')).join('\t'));
      // What Excel calls "Unicode text".
      return [{ name: 'tickets.csv', bytes: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(['Ticket ID\tSubject\tStatus\tPriority\tSource\tAgent\tCreated time\tLast update time\tTags\tFull name\tEmail', ...rows].join('\r\n'), 'utf16le')]) }];
    },
  },
  intercom: {
    label: 'Intercom', hasPriority: true, peopleFile: true, dirt: ['broken', 'twice', 'nobody', 'future', 'undated', 'status', 'priority', 'long', 'empty', 'formula', 'nul', 'messageTwice', 'western'],
    statuses: [0, 1, 4],
    make: (w) => {
      const who = (p: Someone | null) => (p ? { type: p.staff ? 'admin' : 'user', id: String(p.id), ...(p.lost ? { name: null, email: null } : { name: p.name, email: p.email }) } : { type: 'user', id: null, name: null, email: null });
      const conversations = twice(w.cases, (c, old) => written(c, json({
        type: 'conversation', id: String(c.id), created_at: dateOf(c, seconds), updated_at: seconds(c.moved), title: c.subject, state: c.dirt === 'status' && !old ? ODD_STATUS : ['open', 'snoozed', '', '', 'closed'][c.status] || 'open',
        source: { type: 'email', id: `s${c.id}`, body: c.mails[0].html, author: who(c.mails[0].from), attachments: [] }, contacts: { type: 'contact.list', contacts: c.asked ? [{ type: 'contact', id: String(c.asked.id) }] : [] },
        priority: c.dirt === 'priority' ? ODD_PRIORITY : ['low', 'not_priority', 'priority', 'urgent'][c.priority], admin_assignee_id: c.owner?.id ?? null, tags: { type: 'tag.list', tags: c.tags.map((name) => ({ type: 'tag', id: name, name })) },
        conversation_parts: { type: 'conversation_part.list', conversation_parts: [
          { type: 'conversation_part', id: `a${c.id}`, part_type: 'assignment', body: null, created_at: seconds(c.at), author: { type: 'bot', id: '1', name: 'Operator' } },
          ...[...mailsOf({ ...c, mails: c.mails.slice(1) }), ...(c.dirt === 'messageTwice' ? [{ ...c.mails[0], id: 1e7 + c.id }, { ...c.mails[0], id: 1e7 + c.id }] : [])]
            .map((m) => ({ type: 'conversation_part', id: String(m.id), part_type: m.note ? 'note' : 'comment', body: m.html, created_at: seconds(m.at), author: who(m.from), attachments: [] })),
        ] },
      })));
      return [{ name: '20261230-conversations.jsonl.gz', bytes: gzipSync(lines(conversations)) },
        { name: 'contacts.json', bytes: utf8(json({ type: 'list', data: w.people.filter((p) => !p.lost).map((p) => ({ type: 'contact', id: String(p.id), role: 'user', name: p.name, email: p.email, companies: { data: p.org ? [{ id: String(p.org) }] : [] } })), total_count: w.people.length, pages: { next: null } })) },
        { name: 'admins.json', bytes: utf8(json({ type: 'admin.list', admins: w.staff.map((p) => ({ type: 'admin', id: String(p.id), name: p.name, email: p.email })) })) }];
    },
  },
  helpscout: {
    label: 'Helpscout', dirt: ['gone', 'nobody', 'future', 'undated', 'status', 'long', 'empty', 'formula', 'nul', 'messageTwice', 'twice'], hasPriority: false, statuses: [0, 1, 4],
    make: (w) => {
      const who = (p: Someone | null) => (p && { id: p.id, type: p.staff ? 'user' : 'customer', ...(p.lost ? {} : { first: p.name.split(' ')[0], last: p.name.split(' ').slice(1).join(' '), email: p.email }) });
      const conversations = twice(w.cases, (c, old) => ({
        id: 9_000_000 + c.id, number: c.id, threads: c.mails.length, type: 'email', status: c.dirt === 'gone' ? 'spam' : c.dirt === 'status' && !old ? ODD_STATUS : ['active', 'pending', '', '', 'closed'][c.status] || 'active', state: 'published', subject: c.subject, mailboxId: 3,
        assignee: who(c.owner), createdBy: who(c.asked), createdAt: dateOf(c, iso), userUpdatedAt: iso(c.moved), tags: c.tags.map((tag) => ({ id: 1, tag })), primaryCustomer: who(c.asked),
        _embedded: { threads: [...mailsOf(c).reverse().map((m) => ({ id: m.id, type: m.note ? 'note' : m.from?.staff ? 'message' : 'customer', state: 'published', body: m.html, createdBy: who(m.from), createdAt: iso(m.at), _embedded: { attachments: [] } })), { id: 5e7 + c.id, type: 'lineitem', action: { text: 'Assigned' }, createdAt: iso(c.at) }] },
      }));
      const pages: Array<{ name: string; bytes: Buffer }> = [];
      for (let i = 0; i < conversations.length; i += 250) pages.push({ name: `page-${pages.length + 1}.json`, bytes: utf8(json({ _embedded: { conversations: conversations.slice(i, i + 250) }, _links: { self: { href: 'x' } }, page: { number: pages.length + 1, size: 250 } }, null, i ? 0 : 2)) });
      return pages;
    },
  },
  'helpscout-list': {
    zone: 'Europe/Berlin', dirt: ['nobody', 'undated', 'status', 'formula'], mails: 'none', hasPriority: false, statuses: [0, 1, 4],
    make: (w, problems) => {
      problems.no_zone = w.cases.length * 2 - (problems.no_date ?? 0);
      const at = (d: unknown) => (d ? inZone(new Date(String(d)), 'Europe/Berlin', 'sv-SE') : '');
      const rows = w.cases.map((c) => [String(9e6 + c.id), String(c.id), 'email', c.owner?.name ?? 'Unassigned', c.dirt === 'status' ? ODD_STATUS : ['active', 'pending', '', '', 'closed'][c.status] || 'active', c.asked?.name ?? '', c.asked?.email ?? '', '3', c.subject, at(dateOf(c, iso)), at(c.moved), c.tags.join(', ')].map((v) => cell(v, ',')).join(','));
      return [{ name: 'conversations.csv', bytes: utf8(['ID,Conversation #,Type,Assignee,Status,Customer name,Customer email address,Thread count,Subject,Created on,Last modified,Tags', ...rows].join('\n')) }];
    },
  },
  gorgias: {
    label: 'Gorgias', dirt: ['gone', 'nobody', 'future', 'undated', 'priority', 'empty', 'formula', 'nul', 'messageTwice', 'twice', 'long'], statuses: [0, 4],
    make: (w) => {
      const bare = (d: Date) => iso(d).replace('Z', '000');
      const who = (p: Someone | null) => p && { id: p.id, ...(p.lost ? {} : { name: p.name, email: p.email }) };
      return [{ name: 'tickets.json', bytes: utf8(json({ object: 'list', data: twice(w.cases, (c) => ({
        id: c.id, status: c.status === 4 ? 'closed' : 'open', priority: c.dirt === 'priority' ? ODD_PRIORITY : ['low', 'normal', 'high', 'critical'][c.priority], channel: 'email', spam: c.dirt === 'gone', subject: c.subject, customer: who(c.asked), assignee_user: who(c.owner), tags: c.tags.map((name) => ({ name })),
        created_datetime: dateOf(c, bare), updated_datetime: bare(c.moved), messages: mailsOf(c).map((m) => ({ id: m.id, ticket_id: c.id, public: !m.note, from_agent: !!m.from?.staff, body_text: m.text, body_html: m.html, sender: who(m.from), created_datetime: bare(m.at), sent_datetime: null, attachments: [] })),
      })), meta: { next_cursor: null } }, null, 1)) }];
    },
  },
  front: {
    label: 'Front', hasPriority: false, dirt: ['nobody', 'future', 'undated', 'status', 'empty', 'formula', 'nul', 'messageTwice'], statuses: [0, 1, 4],
    make: (w) => {
      const handle = (p: Someone) => ({ name: p.name, handle: p.email });
      const mate = (p: Someone | null) => p && { id: `tea_${p.id}`, email: p.email, first_name: p.name.split(' ')[0], last_name: p.name.split(' ')[1] };
      w.people[0].lost = false;
      return [{ name: 'front.jsonl', bytes: lines(w.cases.map((c) => utf8(json({
        id: `cnv_${c.id}`, ticket_ids: [String(c.id)], subject: c.subject, status: c.dirt === 'status' ? ODD_STATUS : c.status === 4 ? 'archived' : 'assigned', status_category: c.dirt === 'status' ? undefined : ['open', 'waiting', '', '', 'resolved'][c.status] || 'open',
        assignee: mate(c.owner), recipient: c.asked ? { ...handle(c.asked), role: 'from' } : null, tags: c.tags.map((name) => ({ id: name, name })), created_at: dateOf(c, seconds), updated_at: seconds(c.moved),
        messages: mailsOf(c).filter((m) => !m.note).map((m) => ({ id: `msg_${m.id}`, type: 'email', is_inbound: !m.from?.staff, draft_mode: null, created_at: seconds(m.at) + 0.0004, author: m.from?.staff ? mate(m.from) : null, recipients: m.from && !m.from.staff ? [{ ...handle(m.from), role: 'from' }] : [], body: m.html, text: m.text })),
        comments: c.mails.filter((m) => m.note).map((m) => ({ id: `com_${m.id}`, author: mate(m.from), body: m.text, posted_at: seconds(m.at) })),
      })))) }];
    },
  },
  spreadsheet: {
    zone: 'Europe/Berlin', dirt: ['broken', 'undated', 'nobody', 'status', 'formula', 'western', 'empty', 'twice'], mails: 'first', hasPriority: false, statuses: [0, 1, 3, 4],
    make: (w, problems) => {
      // Saved by a German Excel: semicolons, Windows-1252, 31.12.2026 14:05.
      const known = (t: string) => t.replace(/[^\x00-\xff’“”–]/gu, '').replace(/ +/g, ' ');
      for (const c of w.cases) { c.subject = known(c.subject).trim(); c.mails[0].text = known(c.mails[0].text).trim(); if (c.dirt === 'empty') c.mails[0].text = ''; if (c.asked) c.asked.name = known(c.asked.name); if (c.owner) c.owner.name = known(c.owner.name); }
      const at = (d: unknown) => (d ? inZone(new Date(String(d)), 'Europe/Berlin', 'de-DE') : '');
      problems.no_zone = 0;
      // The titles have an umlaut as well.
      problems.encoding = 1;
      const rows = twice(w.cases, (c, old) => {
        const cells = [String(c.id), c.subject, c.asked?.name ?? '', c.asked?.email ?? '', c.dirt === 'status' && !old ? ODD_STATUS : ['offen', 'wartend', '', 'gelöst', 'geschlossen'][c.status], at(dateOf(c, iso)), at(c.moved), c.owner?.name ?? '', c.tags.join(', '), c.mails[0].text];
        const line = `${cells.map((v) => cell(v, ';')).join(';')}${c.dirt === 'broken' ? ';;;zu;viel' : ''}`;
        if (c.dirt !== 'broken' && !old) problems.no_zone += cells[5] ? 2 : 1;
        problems.encoding += line.split('\n').filter((l) => /[^\x00-\x7f]/.test(l)).length;
        return western(line);
      });
      return [{ name: 'Anfragen.csv', bytes: Buffer.concat([western('Nr;Betreff;Kunde;E-Mail;Status;Erstellt am;Geändert;Bearbeiter;Tags;Nachricht\r\n'), ...rows.flatMap((r) => [r, utf8('\r\n')])]) }];
    },
  },
};

/** A day later: ten tickets were answered and moved on, five are new. */
function goOn(w: World): void {
  const clean = w.cases.filter((c) => !c.dirt && c.asked && !c.asked.lost);
  for (const c of clean.slice(0, 10)) {
    c.status = c.status === 4 ? 0 : 4;
    c.moved = new Date(c.moved.getTime() + 24 * 60 * MINUTE);
    c.mails.push({ ...c.mails[0], id: c.mails[0].id + 5e6, text: 'One more thing', html: '<p>One more thing</p>', at: c.moved });
  }
  for (const c of clean.slice(-5)) w.cases.push({ ...c, id: c.id + 1e6, subject: `New: ${c.subject}`, mails: c.mails.map((m) => ({ ...m, id: m.id + 6e6 })) });
}

export function makeExport(format: string, count: number, { seed = 7, later = false } = {}): MadeExport {
  const f = FORMATS[format];
  const w = world(count, seed, f.dirt);
  if (later) goOn(w);
  if (f.statuses) for (const c of w.cases) if (!f.statuses.includes(c.status)) c.status = 0;
  if (!f.peopleFile) for (const p of w.people) if (p.as) p.name = p.as.name;
  if (f.hasPriority === false) for (const c of w.cases) c.priority = 1;
  const d = { ...none, ...w.dirt };
  const problems: Record<string, number> = {
    broken_line: d.broken, gone: d.gone, duplicate_ticket: d.twice, no_requester: d.nobody, future_date: d.future, no_date: d.undated, unknown_status: d.status, unknown_priority: d.priority,
    ...(f.mails ? {} : { long_message: d.long, duplicate_message: d.messageTwice }), ...(f.mails ? {} : { empty_message: d.empty }), formula: d.formula, bad_characters: d.nul, encoding: d.western,
    ...(f.peopleFile ? { unknown_person: 1, duplicate_person: 1 } : {}), ...(format === 'zendesk' ? { orphan_message: w.strays.length } : {}), ...(f.mails === 'none' ? { no_messages: w.cases.length - d.broken - d.gone } : {}),
  };
  const files = f.make(w, problems);
  if (!f.peopleFile && f.label && w.people[0].lost) problems.unknown_person = 1;
  for (const [k, n] of Object.entries(problems)) if (!n) delete problems[k];

  const nameOf = (p: Someone | null): string => (!p ? 'Unknown' : p.lost && f.label ? `${f.label} ${p.id}` : f.peopleFile && p.as ? p.as.name : p.name);
  const arrive = w.cases.filter((c) => c.dirt !== 'broken' && c.dirt !== 'gone');
  // Where the first text has no date of its own, the nearest one is that of the second, or of the last change.
  const oneDate = f.mails || format.startsWith('freshdesk') || format === 'intercom';
  const began = (c: Case): Date => (oneDate && (c.dirt === 'undated' || c.dirt === 'future') ? (f.mails ? c.moved : c.mails[1]?.at ?? c.moved) : c.at);
  return {
    files, zone: f.zone ?? 'UTC',
    expected: {
      problems,
      tickets: arrive.map((c) => ticketLine({
        id: String(c.id), subject: c.subject, status: c.dirt === 'status' ? 'open' : STATUSES[c.status], priority: c.dirt === 'priority' ? 'normal' : PRIORITIES[c.priority], asked: nameOf(c.asked), owner: c.owner?.name ?? '', tags: c.tags,
        at: iso(began(c)),
      })).sort(),
      messages: f.mails === 'none' ? [] : arrive.flatMap((c) => [...(f.mails === 'first' ? c.mails.slice(0, 1) : c.mails), ...(c.dirt === 'messageTwice' && (format === 'freshdesk' || format === 'intercom') ? [c.mails[0]] : [])]
        .filter((m) => m.text).map((m) => messageLine({ ticket: String(c.id), from: nameOf(m.from), text: m.text.replace('\u0000', ''), note: m.note, at: iso(m === c.mails[0] ? began(c) : m.at) }))).sort(),
    },
  };
}

if (process.argv[1]?.includes('make-dirty-exports')) {
  const args = process.argv.slice(2);
  const [dir, ...wanted] = args.filter((a) => !a.startsWith('--'));
  if (!dir) throw new Error('Say where to: pnpm tsx scripts/make-dirty-exports.ts DIR [FORMAT...] [--tickets=N]');
  const asked = Number(args.find((a) => a.startsWith('--tickets='))?.slice(10)) || 0;
  for (const format of wanted.length ? wanted : Object.keys(FORMATS)) {
    const { files, expected, zone } = makeExport(format, asked || (format === 'zendesk' ? 10_000 : 2_000), { later: args.includes('--later') });
    for (const { name, bytes } of files) {
      const path = join(dir, format, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes);
    }
    writeFileSync(join(dir, `${format}.expected.json`), JSON.stringify({ zone, ...expected }, null, 1));
    console.log(`${format}: ${expected.tickets.length} tickets, ${expected.messages.length} messages, ${(files.reduce((n, f) => n + f.bytes.length, 0) / 1e6).toFixed(1)} MB`);
  }
}
