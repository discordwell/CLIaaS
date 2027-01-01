import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Desk } from '../desk';
import { byUrgency, dueFor } from '../due';
import { FileStore, localDesk } from '../file-store';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function deskWith(messages: Array<[ticket: string, author: string, at: string]>): Desk {
  const dir = mkdtempSync(join(tmpdir(), 'desk-waiting-'));
  dirs.push(dir);
  const lines = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join('\n');
  const tickets = [...new Set(messages.map(([t]) => t))];
  writeFileSync(join(dir, 'tickets.jsonl'), lines(tickets.map((id) => ({ id, externalId: id, subject: id, status: 'open', priority: 'normal', requester: 'mina', createdAt: '2026-06-01T08:00:00.000Z' }))));
  writeFileSync(join(dir, 'messages.jsonl'), lines(messages.map(([ticketId, author, at], i) => ({ id: `m${i}`, ticketId, author, type: 'reply', body: 'text', createdAt: at }))));
  return new Desk(new FileStore(() => localDesk(dir)), { me: { kind: 'person', name: 'You' }, sample: true });
}

describe('how long a customer waits', () => {
  it('is not less because they wrote again', async () => {
    const desk = deskWith([
      ['patient', 'mina', '2026-06-10T09:00:00.000Z'],
      ['asks-three-times', 'mina', '2026-06-08T09:00:00.000Z'],
      ['asks-three-times', 'team', '2026-06-08T10:00:00.000Z'],
      ['asks-three-times', 'mina', '2026-06-09T09:00:00.000Z'],
      ['asks-three-times', 'mina', '2026-06-10T15:00:00.000Z'],
      ['asks-three-times', 'mina', '2026-06-11T08:55:00.000Z'],
    ]);
    const rows = (await desk.rows()).sort(byUrgency);
    expect(rows.map((t) => t.id)).toEqual(['asks-three-times', 'patient']);
    expect(rows[0]).toMatchObject({ waitingSince: '2026-06-09T09:00:00.000Z', lastAt: '2026-06-11T08:55:00.000Z' });
    expect(dueFor(rows[0], Date.parse('2026-06-11T09:00:00.000Z'))).toMatchObject({ waited: 48 * 60, state: 'late' });

    await desk.act('asks-three-times', { type: 'reply', body: 'Sorry for the wait.' });
    expect((await desk.thread('asks-three-times'))!.ticket.waitingSince).toBeNull();
  });

  it('begins anew when they write on a ticket that was solved without an answer', async () => {
    const desk = deskWith([['thanks', 'team', '2026-06-08T10:00:00.000Z'], ['thanks', 'mina', '2026-06-08T11:00:00.000Z']]);
    await desk.act('thanks', { type: 'set', status: 'solved' });
    const { ticket } = (await desk.receive('thanks', 'Now something else is broken.'))!;
    expect(ticket).toMatchObject({ status: 'open', waitingSince: ticket.lastAt });
  });

  it('weeks before an import brought the ticket is not late here, and no agent answers it by itself', async () => {
    const desk = deskWith([['old', 'mina', '2026-01-08T10:00:00.000Z'], ['older', 'mina', '2026-01-02T10:00:00.000Z'], ['fresh', 'mina', '2026-06-08T10:00:00.000Z']]);
    writeFileSync(join(dirs[0], 'manifest.json'), JSON.stringify({ name: '2026-06-09-100000-zendesk', at: '2026-06-09T10:00:00.000Z' }));
    const now = Date.parse('2026-06-10T09:00:00.000Z');
    const rows = (await desk.rows()).sort(byUrgency);
    expect(rows.map((t) => [t.id, dueFor(t, now)!.state])).toEqual([['fresh', 'late'], ['old', 'old'], ['older', 'old']]);

    await desk.setPolicy({ mode: 'send', minConfidence: 0.8 });
    const agent = { kind: 'agent', name: 'Claude' } as const;
    expect(await desk.act('old', { type: 'reply', body: 'Hello', confidence: 1 }, agent)).toMatchObject({ did: 'propose' });
    expect(await desk.act('fresh', { type: 'reply', body: 'Hello', confidence: 1 }, agent)).toMatchObject({ did: 'reply' });

    // Whoever writes again stands in the queue like everybody else.
    const { ticket } = (await desk.receive('older', 'Is anybody there?'))!;
    expect(dueFor(ticket, Date.now())!.state).toBe('late');
  });
});
