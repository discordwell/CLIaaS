import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Desk } from '../desk';
import { FileStore, localDesk } from '../file-store';
import { newId } from '../plan';

let dir: string;
const program = (): Desk => new Desk(new FileStore(() => localDesk(dir)), { me: { kind: 'person', name: 'Mina' }, sample: true });
const store = () => program().store as FileStore;
const texts = async (ref: string) => (await program().thread(ref))?.messages.map((m) => m.body);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'desk-merge-'));
  const lines = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join('\n');
  writeFileSync(join(dir, 'tickets.jsonl'), lines([['a', ['gate']], ['b', ['gate', 'urgent']], ['c', []]].map(([id, tags]) => ({ id, externalId: `n${id}`, subject: id, requester: 'jo', tags, createdAt: '2026-06-01T08:00:00.000Z' }))));
  writeFileSync(join(dir, 'messages.jsonl'), lines([['a', 9], ['b', 10], ['a', 11], ['c', 12]].map(([ticketId, hour]) => ({ id: `${ticketId}${hour}`, ticketId, author: 'jo', body: `${ticketId}${hour}`, createdAt: `2026-06-01T${String(hour).padStart(2, '0')}:00:00.000Z` }))));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('merging tickets in files', () => {
  it('puts the messages in order of time, and both tickets are as before when they are taken apart', async () => {
    const watching = program();
    const { cursor } = await watching.changes(null);
    const [{ id }] = store().merge('a', ['b'], { kind: 'person', name: 'Mina' });
    expect(await texts('a')).toEqual(['a9', 'b10', 'a11']);
    expect((await program().thread('a'))!.ticket.tags).toEqual(['gate', 'urgent']);
    expect(await program().thread('b')).toBeNull();
    expect(await watching.changes(cursor)).toMatchObject({ rows: [{ id: 'a' }], gone: ['b'] });
    await program().act('a', { type: 'reply', body: 'Both are fixed.' });

    store().unmerge(id);
    expect(await texts('a')).toEqual(['a9', 'a11', 'Both are fixed.']);
    expect(await texts('nb')).toEqual(['b10']);
    expect((await program().thread('a'))!.ticket.tags).toEqual(['gate']);
    expect((await program().thread('b'))!.others.map((t) => t.id).sort()).toEqual(['a', 'c']);
    expect(() => store().unmerge(id)).toThrow('apart already');
  });

  it('does not give the number of a merged ticket to a new one', async () => {
    const [first, second] = [await program().create({ subject: 'One', body: 'x', requester: { name: 'jo' } }), await program().create({ subject: 'Two', body: 'x', requester: { name: 'jo' } })];
    const [{ id }] = store().merge(first.ticket.id, [second.ticket.id], { kind: 'person', name: 'Mina' });
    const third = await program().create({ subject: 'Three', body: 'x', requester: { name: 'jo' } });
    store().unmerge(id);
    expect(new Set([first, second, third].map((t) => t.ticket.number)).size).toBe(3);
    expect((await program().thread(second.ticket.number))!.ticket.id).toBe(second.ticket.id);
  });

  it('waits for an answer that is on its way: a ticket that is gone would never send it', async () => {
    await program().act('b', { type: 'reply', body: 'Hello', hold: { id: newId(), seconds: 5 } });
    expect(() => store().merge('a', ['b'], { kind: 'person', name: 'Mina' })).toThrow('on its way');
    expect(() => store().merge('a', ['a'], { kind: 'person', name: 'Mina' })).toThrow('itself');
  });
});
