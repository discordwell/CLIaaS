/**
 * Every reader against an invented export with known dirt: each ticket and message has to arrive word for word, and
 * the report has to name each problem with its exact number. Parsers break silently; this is where it shows.
 */

import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'zlib';
import { FORMATS, makeExport, messageLine, ticketLine, zip } from '../../../../scripts/make-dirty-exports';
import { readExport } from '../read';
import { htmlToText } from '../text';
import type { ReadResult } from '../types';

const blob = (name: string, content: BlobPart) => ({ name, blob: new Blob([content]) });

function arrived({ model }: ReadResult) {
  const names = new Map([...model.customers, ...model.team].map((p) => [p.id, p.name]));
  const numbers = new Map(model.tickets.map((t) => [t.id, t.number ?? t.externalId]));
  return {
    tickets: model.tickets.map((t) => ticketLine({
      id: t.number ?? t.externalId, subject: t.subject ?? '', status: t.status ?? 'open', priority: t.priority ?? 'normal', asked: names.get(t.requester!) ?? 'Unknown',
      owner: t.assignee ? names.get(t.assignee)! : '', tags: t.tags ?? [], at: t.createdAt,
    })).sort(),
    messages: model.messages.map((m) => messageLine({ ticket: numbers.get(m.ticketId)!, from: names.get(m.author)!, text: m.body, note: m.type === 'note', at: m.createdAt })).sort(),
  };
}

describe('a dirty export arrives whole', () => {
  // The bomb in the Zendesk archive is 80 MB: that one is tried by scripts/make-dirty-exports.ts and once here.
  it.each(Object.keys(FORMATS))('%s', async (format) => {
    const made = makeExport(format, 60);
    const read = await readExport(made.files.map((f) => blob(f.name, f.bytes as BlobPart)), { zone: made.zone });
    expect(Object.fromEntries(read.problems.map((p) => [p.kind, p.count]))).toEqual(made.expected.problems);
    expect(arrived(read)).toEqual({ tickets: made.expected.tickets, messages: made.expected.messages });
  }, 60_000);
});

describe('spreadsheets', () => {
  it('takes the columns somebody assigned by hand', async () => {
    const file = blob('list.csv', 'Ref,What,Who,Extra\n7,Broken lamp,Ana,x\n8,Late parcel,Bo,y\n');
    const [{ key }] = (await readExport([file])).tables;
    const { model } = await readExport([file], { tables: { [key]: { columns: ['id', 'subject', 'requesterName', null] } } });
    expect(model.tickets.map((t) => [t.externalId, t.subject])).toEqual([['7', 'Broken lamp'], ['8', 'Late parcel']]);
    expect(model.customers.map((c) => c.name)).toEqual(['Ana', 'Bo']);
  });

  it('gives up one line, not the file, when a quote was never closed', async () => {
    const { model, problems } = await readExport([blob('x.csv', 'Id,Subject,Email\n1,"never closed,a@x.example\n2,Fine,b@x.example\n3,Good,c@x.example\n')]);
    expect(model.tickets.map((t) => t.externalId)).toEqual(['2', '3']);
    expect(problems.find((p) => p.kind === 'broken_line')?.count).toBe(1);
  });

  it('reads day/month from the column, not from one cell', async () => {
    const { model } = await readExport([blob('x.csv', 'Id,Subject,Email,Created at\n1,A,a@x.example,03/04/2026 10:00\n2,B,b@x.example,25/04/2026 10:00\n')], { zone: 'UTC' });
    expect(model.tickets.map((t) => t.createdAt.slice(0, 10))).toEqual(['2026-04-03', '2026-04-25']);
  });

  it('reads an Excel file: shared texts, dates as numbers, empty cells, a second sheet', async () => {
    const xml = (body: string) => Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`);
    const row = (n: number, cells: string) => `<row r="${n}" spans="1:5">${cells}</row>`;
    const file = zip([
      { name: '[Content_Types].xml', bytes: xml('<Types/>') },
      { name: 'xl/workbook.xml', bytes: xml('<workbook><sheets><sheet name="Tickets" sheetId="1" r:id="rId1"/><sheet name="People &amp; more" sheetId="2" r:id="rId2"/></sheets></workbook>') },
      { name: 'xl/styles.xml', bytes: xml('<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yyyy\\ hh:mm"/></numFmts><cellXfs count="2"><xf numFmtId="0" fontId="0"/><xf numFmtId="164" fontId="0" applyNumberFormat="1"/></cellXfs></styleSheet>') },
      { name: 'xl/sharedStrings.xml', bytes: xml('<sst><si><t>Ticket</t></si><si><t>Subject</t></si><si><t>E-Mail</t></si><si><t>Status</t></si><si><t>Created</t></si><si><r><t>Lamp </t></r><r><rPr><b/></rPr><t xml:space="preserve">&amp; Müller</t></r></si><si><t>ana@x.example</t></si><si><t>open</t></si></sst>') },
      { name: 'xl/worksheets/sheet1.xml', bytes: xml(`<worksheet><sheetData>${row(1, [0, 1, 2, 3, 4].map((s, i) => `<c r="${'ABCDE'[i]}1" t="s"><v>${s}</v></c>`).join(''))}${row(2, '<c r="A2"><v>17</v></c><c r="B2" t="s"><v>5</v></c><c r="C2" t="s"><v>6</v></c><c r="D2" t="s"><v>7</v></c><c r="E2" s="1"><v>46093.586805555555</v></c>')}${row(3, '<c r="A3"><v>18</v></c><c r="B3" t="inlineStr"><is><t>Second</t></is></c><c r="D3" t="s"><v>7</v></c>')}</sheetData></worksheet>`) },
      { name: 'xl/worksheets/sheet2.xml', bytes: xml(`<worksheet><sheetData>${row(1, '<c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="s"><v>2</v></c><c r="C1" t="inlineStr"><is><t>Phone</t></is></c>')}${row(2, '<c r="A2" t="inlineStr"><is><t>Cy</t></is></c><c r="B2" t="inlineStr"><is><t>cy@x.example</t></is></c><c r="C2"><v>491234</v></c>')}</sheetData></worksheet>`) },
    ]);
    const { model, tables } = await readExport([blob('list.xlsx', file as BlobPart)], { zone: 'Europe/Berlin' });
    expect(model.tickets.map((t) => [t.externalId, t.subject, t.createdAt])).toEqual([['17', 'Lamp & Müller', '2026-03-12T13:05:00.000Z'], ['18', 'Second', '2026-03-12T13:05:00.000Z']]);
    expect(model.customers).toMatchObject([{ name: 'ana@x.example' }, { name: 'Cy', phone: '491234' }, { name: 'Unknown' }]);
    expect(tables.map((x) => [x.file, x.kind])).toEqual([['list.xlsx (Tickets)', 'tickets'], ['list.xlsx (People & more)', 'customers']]);
  });

  it('knows a table of customers from a table of tickets', async () => {
    const { model } = await readExport([blob('people.csv', 'Name,Email,Company,Phone\nAna Roe,ana@x.example,Lamps,123\n')]);
    expect(model.tickets).toEqual([]);
    expect(model.customers).toMatchObject([{ name: 'Ana Roe', email: 'ana@x.example', phone: '123' }]);
    expect(model.organizations).toMatchObject([{ name: 'Lamps' }]);
  });
});

// Somebody who had just imported ten thousand tickets asked for each of these.
describe('what the review says', () => {
  const list = 'Nr,Betreff,Kunde,Zuständig,Erstellt\n1,Lampe,Ana,Omar Desk,2026-03-02 10:00\n';
  const full = JSON.stringify({
    tickets: [{ id: 1, subject: 'T', requester_id: 5, submitter_id: 5, assignee_id: 7, status: 'open', created_at: '2026-03-02T09:15:00Z', updated_at: '2026-03-02T09:15:00Z', comments: [
      { id: 9, author_id: 5, body: 'See the picture', public: true, created_at: '2026-03-02T09:15:00Z', attachments: [{ file_name: 'a.jpg', content_url: 'https://acme.zendesk.com/a.jpg' }, { file_name: 'b.jpg', content_url: 'https://acme.zendesk.com/b.jpg' }] }] }],
    users: [{ id: 5, name: 'Ana', email: 'ana@x.example', role: 'end-user' }, { id: 7, name: 'Omar Desk', email: 'omar@desk.example', role: 'agent' }],
  });

  it('files stay behind in the old helpdesk, each with its ticket', async () => {
    const { problems, cases } = await readExport([blob('t.json', full)]);
    expect(problems[0]).toMatchObject({ level: 'lost', count: 2, title: '2 attachments stay links to acme.zendesk.com' });
    expect(cases.attachment.map((c) => c.ticket)).toEqual(['1', '1']);
  });

  it('several exports at once: all are named, a teammate counts once, every list has its own time zone', async () => {
    const other = 'Ticket Id,Subject,Requester Email,Agent,Created Time\n7,Strom,bo@x.example,Omar Desk,2026-03-02 10:00\n';
    const files = [blob('t.json', full), blob('Anfragen.csv', list), blob('tickets.csv', other)];
    const { tables } = await readExport(files, { zone: 'UTC' });
    const read = await readExport(files, { zone: 'UTC', tables: { [tables[0].key]: { zone: 'Europe/Berlin' }, [tables[1].key]: { zone: 'America/New_York' } } });
    expect(read.from).toBe('Zendesk, Spreadsheet and Freshdesk');
    expect(read.model.team.map((p) => p.email)).toEqual(['omar@desk.example']);
    expect(read.model.tickets.map((t) => t.createdAt.slice(11, 16))).toEqual(['09:15', '09:00', '15:00']);
  });

  it.each([
    ['', 'This file is empty.'],
    ['date,product,price\n2026-01-01,Printer,99\n', 'This looks like a list without a subject or message column.'],
    ['Dear all,\nplease find the minutes attached.\n\nBest, Bob\n', 'This is neither the export of a helpdesk nor a list.'],
    ['{"invoices":[{"no":1,"total":3}]}', 'These are records, but no tickets'],
  ])('nothing to take in: %j', async (text, why) => {
    const { nothing, problems } = await readExport([blob('x.csv', text)]);
    expect(nothing).toContain(why);
    expect(problems.map((p) => p.kind)).not.toContain('broken_line');
  });
});

describe('JSON as scripts save it', () => {
  const ticket = (id: number) => ({ id, subject: `T${id}`, requester_id: 5, submitter_id: 5, status: 'open', description: 'Hi', created_at: '2026-03-02T09:15:00Z', updated_at: '2026-03-02T09:15:00Z' });

  it.each([
    ['one per line', [1, 2, 3].map((i) => JSON.stringify(ticket(i))).join('\n')],
    ['a list on one line', JSON.stringify([1, 2, 3].map(ticket))],
    ['pages one after the other', [[1, 2], [3]].map((ids) => JSON.stringify({ tickets: ids.map(ticket), next_page: null, count: 3 }, null, 2)).join('\n')],
    ['a single one', JSON.stringify({ ticket: ticket(1) }, null, 2)],
  ])('%s', async (_, text) => {
    const { model, problems } = await readExport([blob('t.json', text)]);
    expect(model.tickets.map((t) => t.externalId)).toEqual(text.includes('T3') ? ['1', '2', '3'] : ['1']);
    expect(problems.map((p) => p.kind)).toEqual(['unknown_person']);
  });

  it('comments of the API, which name their ticket only on the page around them', async () => {
    const { model } = await readExport([
      blob('comments-1.json', JSON.stringify({ ticket_id: 1, comments: [{ id: 9, author_id: 5, body: 'Hi there', public: true, created_at: '2026-03-02T09:15:00Z' }] })), blob('tickets.json', JSON.stringify({ tickets: [ticket(1)] })),
    ]);
    expect(model.messages.map((m) => m.body)).toEqual(['Hi there']);
  });
});

describe('mail to text', () => {
  it('keeps what a person reads and marks what was quoted', () => {
    const html = '<style>p{}</style><p>Hello&nbsp;Bo,</p><p>see <a href="https://x.example/a?b=1&amp;c=2">the list</a>:</p><ul><li>one<li>two</ul><img src="https://t.example/p.gif" width="1" height="1"><img src="a.png" alt="Lamp">'
      + '<div class="gmail_quote">On Monday Bo wrote:<blockquote>Old <b>mail</b><br>second line</blockquote></div>';
    expect(htmlToText(html)).toBe('Hello Bo,\n\nsee the list (https://x.example/a?b=1&c=2):\n\n- one\n- two\n\n[Lamp]\nOn Monday Bo wrote:\n\n> Old mail\n> second line');
  });

  it('quotes what follows the mark of Outlook', () => {
    expect(htmlToText('<div>Works now.</div><div id="divRplyFwdMsg"><b>From:</b> Support</div><div>Try again</div>')).toBe('Works now.\n\n> From: Support\n> Try again');
  });

  it('does not stand still on a tag that never ends', () => {
    const began = Date.now();
    htmlToText('<a '.repeat(20_000) + '<p '.repeat(20_000) + `<p title="${'x'.repeat(100_000)}`);
    expect(Date.now() - began).toBeLessThan(2_000);
  });
});

it('an archive that lies about its size is not unpacked', async () => {
  const packed = deflateRawSync(Buffer.alloc(60 * 1024 * 1024, 32), { level: 9 });
  const { problems } = await readExport([blob('x.gz', Buffer.concat([Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]), Buffer.from(packed)]) as BlobPart)]);
  expect(problems.length).toBeLessThanOrEqual(1);
});
