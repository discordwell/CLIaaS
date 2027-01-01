/** The whole life of an import, the same for both stores. */

import { expect, type Mock } from 'vitest';
import { makeExport } from '../../../../scripts/make-dirty-exports';
import type { Desk } from '../../desk/desk';
import { byUrgency, dueFor } from '../../desk/due';
import { compare, decidedBefore, prefixesOf, type Importer } from '../merge';
import { choose } from '../choose';
import { readExport } from '../read';
import type { Choice, Decisions } from '../types';

const read = async (later: boolean) => {
  const made = makeExport('freshdesk', 60, { later });
  const { model } = await readExport(made.files.map((f) => ({ name: f.name, blob: new Blob([f.bytes as BlobPart]) })), { zone: made.zone });
  return { model, expected: made.expected };
};

export async function importLife(importer: Importer, desk: Desk): Promise<void> {
  const about = { from: 'Freshdesk', by: 'Test', files: ['Export.zip'], problems: [] };
  const [today, tomorrow] = [await read(false), await read(true)];
  const picture = async () => (await desk.rows()).map((r) => [r.number, r.subject, r.status, r.priority, r.assignee?.name, r.requester.name, r.messages, r.updatedAt].join('|')).sort();
  const before = await picture();

  const first = await importer.write(today.model, about);
  expect(first).toMatchObject({ added: today.expected.tickets.length, updated: 0 });
  const after = await picture();
  expect(await importer.write((await read(false)).model, about)).toMatchObject({ added: 0, updated: 0, name: '' });
  expect(await picture()).toEqual(after);

  // One ticket gets work here before its helpdesk moves on, one after.
  const moving = tomorrow.model.tickets.filter((t) => today.model.tickets.some((o) => o.id === t.id && o.updatedAt !== t.updatedAt)).map((t) => t.externalId);
  expect(moving).toHaveLength(10);
  await desk.act(moving[0], { type: 'set', priority: (await desk.thread(moving[0]))!.ticket.priority === 'urgent' ? 'low' : 'urgent' });
  const mine = (await desk.thread(moving[0]))!.ticket.priority;
  const second = await importer.write(tomorrow.model, about);
  expect(second).toMatchObject({ added: 5, updated: 10 });
  const moved = (await desk.thread(moving[0]))!;
  expect(moved.ticket.priority).toBe(mine);
  expect(moved.messages.filter((m) => m.body === 'One more thing')).toHaveLength(1);

  expect(await importer.undo(first.name)).toMatchObject({ ok: false, code: 'built_on' });
  expect(await importer.undo(second.name)).toMatchObject({ ok: true });
  expect(await importer.undo(first.name)).toMatchObject({ ok: false, code: 'worked_on', tickets: [moving[0]] });
  expect(await importer.undo(first.name, true)).toMatchObject({ ok: true, kept: [moving[0]] });
  expect((await desk.rows()).map((r) => r.number)).toContain(moving[0]);
  expect(await desk.rows()).toHaveLength(before.length + 1);

  // The rest once more, in and out.
  const third = await importer.write(today.model, about);
  expect(third.added).toBe(today.expected.tickets.length - 1);
  expect(await importer.undo(third.name)).toMatchObject({ ok: true });
}

const NOW = Date.now();
const day = (n: number): string => new Date(NOW - n * 86_400_000).toISOString().replace(/\.\d+/, '');

interface Made { id: number; status: string; asked: number; days: number; mails?: number[] }
const zendesk = (tickets: Made[]): string => JSON.stringify({
  tickets: tickets.map(({ id, status, asked, days, mails = [days] }) => ({
    id, subject: `T${id}`, status, requester_id: asked, submitter_id: asked, assignee_id: 7, created_at: day(days), updated_at: day(Math.min(...mails)), url: 'https://acme.zendesk.com/api/v2/tickets/',
    comments: mails.map((d, i) => ({ id: id * 100 + i, author_id: asked, body: `Mail ${i}`, public: true, created_at: day(d) })),
  })),
  users: [{ id: 5, name: 'Ana Roe', email: 'ana@x.example', role: 'end-user' }, { id: 6, name: 'Bo Lind', email: 'bo@x.example', role: 'end-user' }, { id: 7, name: 'Omar Desk', email: 'omar@desk.example', role: 'agent' }],
});

/** What a person decided stays decided, nobody is told anything, one address is one customer. */
export async function importAgain(importer: Importer, desk: Desk, told: Mock): Promise<void> {
  const bring = async (text: string, name: string, decisions: Decisions = {}, choice: Choice = {}) => {
    const read = await readExport([{ name, blob: new Blob([text]) }], { zone: 'UTC', statuses: decisions.statuses });
    const model = choose(read.model, choice);
    // The browser asks first, and the store comes to the same answer.
    const before = compare(model, await importer.known(prefixesOf(model)), { decided: decisions.statuses });
    const done = await importer.write(model, { from: read.from, by: 'Test', files: [name], problems: read.problems, decisions });
    expect([before.added.length, before.changed.length, before.unchanged]).toEqual([done.added, done.updated, done.unchanged]);
    return { done, before };
  };
  const ticket = async (number: number) => (await desk.thread(String(number)))!.ticket;
  for (const type of ['trigger', 'automation'] as const) {
    await desk.store.saveRule({ id: crypto.randomUUID(), type, name: type, enabled: true, conditions: { all: [{ field: 'subject', operator: 'contains', value: 'T' }], any: [] }, actions: [{ type: 'add_tag', value: 'ruled' }] });
  }

  const first: Made[] = [{ id: 1, status: 'Waiting for parts', asked: 5, days: 3 }, { id: 2, status: 'open', asked: 5, days: 400 }, { id: 3, status: 'open', asked: 6, days: 2 }, { id: 4, status: 'solved', asked: 6, days: 9 }];
  const decided: Decisions = { statuses: { 'Waiting for parts': 'on_hold' } };
  told.mockClear();
  const { done } = await bring(zendesk(first), 'zendesk.json', decided);
  expect(told).not.toHaveBeenCalled();
  expect((await desk.rows()).flatMap((r) => r.tags)).toEqual([]);
  expect((await ticket(1)).status).toBe('on_hold');
  expect((await desk.store.people()).map((p) => p.name)).toContain('Omar Desk');

  // Late is who waits here. What was old when it came in is not, and comes last.
  const queue = (await desk.rows()).filter((r) => r.status === 'open').sort(byUrgency);
  expect(queue.map((r) => [r.number, dueFor(r, Date.now())!.state])).toEqual([['3', 'late'], ['2', 'old']]);

  // The same file again with the decision forgotten, and with the one that was kept.
  expect((await bring(zendesk(first), 'zendesk.json')).done).toMatchObject({ name: '', updated: 0 });
  expect((await bring(zendesk(first), 'zendesk.json', decidedBefore(await importer.list()))).done).toMatchObject({ name: '', updated: 0 });
  expect((await ticket(1)).status).toBe('on_hold');

  // Work done here is not undone by a later export, however late it is. Who wrote again there comes back.
  await desk.act('3', { type: 'set', status: 'solved' });
  await desk.act('1', { type: 'set', status: 'closed' });
  expect(told).toHaveBeenCalled();
  const ahead = -0.01;
  const second = await bring(zendesk([{ ...first[0], status: 'solved', mails: [3, ahead] }, first[1], { ...first[2], status: 'pending' }, { ...first[3], status: 'closed' }]), 'zendesk.json', decided);
  expect(second.before.changed.map((c) => [c.now.externalId, c.kept])).toEqual([['1', ['status']], ['3', ['status']], ['4', []]]);
  expect([(await ticket(1)).status, (await ticket(3)).status, (await ticket(4)).status]).toEqual(['open', 'solved', 'closed']);
  expect((await ticket(1)).waitingSince).not.toBeNull();
  expect(await importer.undo(second.done.name)).toMatchObject({ ok: true });
  expect((await ticket(4)).status).toBe('solved');

  // Closed for its silence, and not opened by an import that does not say so again.
  const silent = await bring(zendesk(first), 'zendesk.json', decided, { quiet: day(90) });
  expect(silent.done.updated).toBe(1);
  expect((await desk.thread('2'))!).toMatchObject({ ticket: { status: 'closed' }, events: [{ type: 'imported' }] });
  expect((await bring(zendesk(first), 'zendesk.json', decided)).done.updated).toBe(0);
  expect((await bring(zendesk([first[0], { ...first[1], mails: [400, 1] }]), 'zendesk.json', decided)).done.updated).toBe(1);
  expect((await ticket(2)).status).toBe('open');

  // The same people from another helpdesk.
  const list = await bring('Ticket Id,Subject,Requester Name,Requester Email,Agent,Created Time,Status\n9,Nine,A. Roe,ANA@x.example,Omar Desk,2026-03-02 10:00,Open\n', 'tickets.csv');
  expect((await desk.store.customers()).filter((c) => c.email?.toLowerCase() === 'ana@x.example').map((c) => c.name)).toEqual(['Ana Roe']);
  expect((await desk.store.people()).filter((p) => p.name === 'Omar Desk')).toHaveLength(1);
  expect((await desk.thread('9'))!.others.map((o) => o.number).sort()).toEqual(['1', '2']);

  // Everything out again, the first one first where that is possible: nobody stays whom no ticket needs.
  const names = (await importer.list()).map((r) => r.name);
  expect(names).toHaveLength(4);
  expect(await importer.undo(done.name)).toMatchObject({ ok: false, code: 'built_on', later: { from: 'Zendesk' } });
  for (const name of names.filter((n) => n !== list.done.name)) expect(await importer.undo(name, name === done.name)).toMatchObject({ ok: true });
  expect((await desk.rows()).map((r) => r.number).sort()).toEqual(['1', '3', '9']);
  expect((await desk.store.customers()).map((c) => c.name).sort()).toEqual(['Ana Roe', 'Bo Lind']);
  expect(await importer.undo(list.done.name)).toMatchObject({ ok: true });
  expect((await desk.store.customers()).map((c) => c.name).sort()).toEqual(['Ana Roe', 'Bo Lind']);
}
