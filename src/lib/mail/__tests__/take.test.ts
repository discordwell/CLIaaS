/** Mails find their ticket, each one once. */

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Desk } from '../../desk/desk';
import { openLocalStore } from '../../desk/open';
import { parseMail } from '../parse';
import { openMail } from '../store';
import { take, type Taken } from '../take';

const own = 'support@werkhof.internal';
const home = mkdtempSync(join(tmpdir(), 'cliaas-mail-'));
const write = (from: string, subject: string, text: string, more: Record<string, string> = {}) =>
  [`From: ${from}`, `To: ${own}`, `Subject: ${subject}`, `Date: ${new Date().toUTCString()}`, ...Object.entries({ 'Message-ID': `<${crypto.randomUUID()}@out>`, ...more }).map(([k, v]) => `${k}: ${v}`), '', text].join('\r\n');

describe('mail to ticket', () => {
  let desk: Desk;
  const bring = async (raw: string): Promise<Taken> => take(await parseMail(raw), { desk, mail: await openMail(), own });
  const ticket = async (t: Taken) => (await desk.thread((t as { ticketId: string }).ticketId))!;

  beforeAll(() => {
    vi.stubEnv('CLIAAS_DATA_DIR', home);
    vi.stubEnv('DATABASE_URL', '');
    desk = new Desk(openLocalStore(), { me: { kind: 'person', name: 'Kim' }, sample: false });
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true });
  });

  // Somebody typed their name, and the desk went on calling them by the address of an earlier mail.
  it('learns a name that somebody gives, and keeps one that it has', async () => {
    const first = await bring(write('tom@shop.internal', 'Bulb', 'Which one?'));
    const name = async () => (await ticket(first)).ticket.requester.name;
    expect(await name()).toBe('tom@shop.internal');
    const later = await bring(write('Tom Achter <tom@shop.internal>', 'Lamp', 'Broken.'));
    expect(await name()).toBe('Tom Achter');
    expect((await ticket(first)).messages[0].from.name).toBe('Tom Achter');
    await bring(write('Tommy <tom@shop.internal>', 'Chair', 'Broken.'));
    await bring(write('tom@shop.internal', 'Table', 'Broken.'));
    expect(new Set((await desk.rows()).filter((t) => t.requester.email === 'tom@shop.internal').map((t) => t.requester.name))).toEqual(new Set(['Tom Achter']));

    const una = await bring(write('una@shop.internal', 'Shade', 'Cracked.'));
    await bring(write('Una <una@shop.internal>', 'Re: Shade', 'A picture follows.'));
    expect((await ticket(una)).messages.map((m) => m.from.name)).toEqual(['Una', 'Una']);
    expect((await ticket(later)).ticket.requester.name).toBe('Tom Achter');
  });

  it('makes one ticket of one mail, also when it is read twice', async () => {
    const raw = write('Ann <ann@shop.internal>', 'Bikes', 'Two are missing.');
    const first = await bring(raw);
    expect(first.did).toBe('ticket');
    expect(await bring(raw)).toEqual({ did: 'known' });
    expect((await desk.rows()).filter((t) => t.subject === 'Bikes')).toHaveLength(1);
  });

  it('puts everybody of a thread on its ticket, under their own name', async () => {
    const id = `<${crypto.randomUUID()}@shop>`;
    const begun = await bring(write('Ann <ann@shop.internal>', 'Calendar', 'It is empty.', { 'Message-ID': id }));
    await desk.act((begun as { ticketId: string }).ticketId, { type: 'reply', body: 'Is it?' });
    expect((await ticket(begun)).ticket.status).toBe('pending');

    // Answers our mail, of which only the ticket in its Message-ID is known.
    const ours = `<ticket-${(begun as { ticketId: string }).ticketId}.x@werkhof.internal>`;
    expect((await bring(write('Bob <bob@home.internal>', 'Re: Calendar', 'Yes.', { 'In-Reply-To': ours }))).did).toBe('reply');
    let now = await ticket(begun);
    expect([now.ticket.status, now.messages.at(-1)!.from]).toEqual(['open', { kind: 'customer', name: 'Bob' }]);

    expect((await bring(write('Lars <lars@werkhof.internal>', 'Re: Calendar', 'I repaired it.', { References: id, Cc: 'ann@shop.internal' }))).did).toBe('reply');
    now = await ticket(begun);
    expect([now.ticket.status, now.messages.at(-1)!.from.kind]).toEqual(['pending', 'person']);
    expect((await bring(write('Lars <lars@werkhof.internal>', 'Re: Calendar', 'Only for you.', { References: id }))).did).toBe('note');
  });

  it('takes an answer from the webmail, and what was only passed on as a note', async () => {
    const id = `<${crypto.randomUUID()}@shop>`;
    const begun = await bring(write('Ann <ann@shop.internal>', 'Bill', 'Where is it?', { 'Message-ID': id }));
    const sent = async (to: string, text: string) => take(await parseMail(write(`Desk <${own}>`, 'Re: Bill', text, { References: id }).replace(`To: ${own}`, `To: ${to}`)), { desk, mail: await openMail(), own, sent: true });
    expect((await sent('tax@adviser.internal', 'Do you have it?')).did).toBe('note');
    expect((await ticket(begun)).ticket.status).toBe('open');
    expect((await sent('ann@shop.internal', 'Here it is.')).did).toBe('reply');
    expect((await ticket(begun)).ticket.status).toBe('pending');
  });

  it('keeps an answer back that was still held when a colleague answered by mail', async () => {
    const id = `<${crypto.randomUUID()}@shop>`;
    const begun = await bring(write('Ann <ann@shop.internal>', 'Both', 'Who answers?', { 'Message-ID': id }));
    const held = crypto.randomUUID();
    await desk.act((begun as { ticketId: string }).ticketId, { type: 'reply', body: 'I do.', hold: { id: held, seconds: 30 } });
    expect((await bring(write('Lars <lars@werkhof.internal>', 'Re: Both', 'Me.', { References: id, Cc: 'ann@shop.internal' }))).did).toBe('reply');
    const now = await ticket(begun);
    expect([now.ticket.outgoing, now.messages.at(-1)!.body, now.events.at(-1)]).toMatchObject([null, 'Me.', { type: 'held_back', messageId: held }]);
  });

  it('loses no mail that came without a Message-ID', async () => {
    const nameless = (from: string, text: string) => write(from, 'From a machine', text).replace(/Message-ID: .*\r\n/, '');
    expect((await take(await parseMail(nameless(own, 'x')), { desk, mail: await openMail(), own, sent: true })).did).toBe('nothing');
    expect([(await bring(nameless('a@scan.internal', 'One'))).did, (await bring(nameless('a@scan.internal', 'Two'))).did]).toEqual(['ticket', 'ticket']);
  });

  it('leaves the ticket as it is when a program answers', async () => {
    const id = `<${crypto.randomUUID()}@shop>`;
    const begun = await bring(write('Ann <ann@shop.internal>', 'Login', 'Help', { 'Message-ID': id }));
    await desk.act((begun as { ticketId: string }).ticketId, { type: 'reply', body: 'Done.' });
    expect(await bring(write('Ann <ann@shop.internal>', 'Automatic reply: Login', 'Away', { 'In-Reply-To': id, 'Auto-Submitted': 'auto-replied' }))).toEqual({ did: 'left out', why: 'auto_reply' });
    expect((await ticket(begun)).ticket.status).toBe('pending');
  });

  it('counts a late mail as waiting, though we wrote in between', async () => {
    const id = `<${crypto.randomUUID()}@shop>`;
    const begun = await bring(write('Ann <ann@shop.internal>', 'Late', 'First', { 'Message-ID': id }));
    const before = new Date(Date.now() - 60_000);
    await desk.act((begun as { ticketId: string }).ticketId, { type: 'reply', body: 'Answer' });
    await take(await parseMail(write('Ann <ann@shop.internal>', 'Re: Late', 'Second', { References: id }), { at: before }), { desk, mail: await openMail(), own });
    const now = await ticket(begun);
    expect([now.messages.at(-1)!.body, now.ticket.lastFrom, now.ticket.waitingSince !== null]).toEqual(['Second', 'customer', true]);
  });
});
