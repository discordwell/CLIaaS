import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Desk } from '../desk';
import { FileStore, localDesk } from '../file-store';
import { newId } from '../plan';
import type { Action, Actor } from '../types';

const mina: Actor = { kind: 'person', name: 'Mina' };
const claude: Actor = { kind: 'agent', name: 'Claude' };
let dir: string;

/** Each call is another program on the same desk. */
const program = (): Desk => new Desk(new FileStore(() => localDesk(dir)), { me: mina, sample: true });
const answers = async (): Promise<string[]> => (await program().store.thread('t1'))!.messages.filter((m) => m.from.kind !== 'customer').map((m) => m.body);

async function approval(seconds = 5): Promise<Extract<Action, { type: 'approve' }>> {
  const done = await program().act('t1', { type: 'propose', body: 'Use Export all.', reasons: [], confidence: 0.9, edits: { status: 'solved' } }, claude);
  return { type: 'approve', proposalId: done.ok ? done.proposal!.id : '', hold: { id: newId(), seconds } };
}

beforeEach(() => {
  vi.useFakeTimers();
  dir = mkdtempSync(join(tmpdir(), 'desk-hold-'));
  writeFileSync(join(dir, 'tickets.jsonl'), JSON.stringify({ id: 't1', externalId: '1001', subject: 'Export stops', requester: 'jo', createdAt: '2026-06-01T08:00:00.000Z' }));
  writeFileSync(join(dir, 'messages.jsonl'), JSON.stringify({ id: 'm1', ticketId: 't1', author: 'jo', body: 'It stops.', createdAt: '2026-06-01T08:00:00.000Z' }));
});
afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });

describe('an answer that is held for a moment', () => {
  it('goes out by itself when its time has come, with nobody looking', async () => {
    const approve = await approval();
    expect(await program().act('t1', approve)).toMatchObject({ ok: true, did: 'hold', ticket: { status: 'open', outgoing: { body: 'Use Export all.', sets: { status: 'solved' } } } });
    await vi.advanceTimersByTimeAsync(4_900);
    expect(await answers()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(await answers()).toEqual(['Use Export all.']);
    expect((await program().thread('t1'))!.ticket).toMatchObject({ status: 'solved', outgoing: null, proposal: null });
  });

  it('goes out when somebody looks, if the program that took it on is gone', async () => {
    const approve = await approval();
    await program().act('t1', approve);
    vi.clearAllTimers();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await answers()).toEqual([]);
    await Promise.all([program().rows(), program().thread('t1'), program().rows()]);
    expect(await answers()).toEqual(['Use Export all.']);
  });

  it('goes out once, however often and by whomever it is asked for', async () => {
    const approve = await approval();
    await program().act('t1', approve);
    expect(await program().act('t1', approve)).toMatchObject({ did: 'hold' });
    await vi.advanceTimersByTimeAsync(6_000);
    for (let i = 0; i < 3; i++) expect(await program().act('t1', approve)).toMatchObject({ ok: true, did: 'approve', message: { id: approve.hold!.id }, delivery: { via: 'here', ok: true } });
    expect(await answers()).toHaveLength(1);
  });

  it('is not sent once it is taken back, also when that comes first', async () => {
    const one = await approval();
    await program().act('t1', one);
    expect(await program().act('t1', { type: 'withdraw', id: one.hold!.id })).toMatchObject({ ok: true, ticket: { outgoing: null, proposal: { id: one.proposalId } } });
    const two = { ...one, hold: { id: newId(), seconds: 5 } };
    await program().act('t1', { type: 'withdraw', id: two.hold.id });
    expect(await program().act('t1', two)).toMatchObject({ ok: false, code: 'conflict' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answers()).toEqual([]);
  });

  it('cannot be taken back any more when it has gone', async () => {
    const approve = await approval(0);
    await program().act('t1', approve);
    await vi.advanceTimersByTimeAsync(100);
    expect(await program().act('t1', { type: 'withdraw', id: approve.hold!.id })).toMatchObject({ ok: false, code: 'conflict' });
    expect(await answers()).toHaveLength(1);
  });

  it('stays here when the customer writes again in that moment, and says so', async () => {
    const approve = await approval();
    await program().act('t1', approve);
    await program().receive('t1', 'Forget it, it works.');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answers()).toEqual([]);
    expect(await program().act('t1', approve)).toMatchObject({ ok: false, error: 'jo wrote again in that moment.' });
    expect((await program().thread('t1'))!.ticket).toMatchObject({ outgoing: null, proposal: { id: approve.proposalId } });
  });

  it('leaves no room for a second answer meanwhile', async () => {
    const approve = await approval();
    await program().act('t1', approve);
    for (const second of [{ ...approve, hold: { id: newId(), seconds: 5 } }, { type: 'approve' }, { type: 'reply', body: 'Hello' }, { type: 'reject' }, { type: 'claim' }] satisfies Action[]) {
      expect(await program().act('t1', second)).toMatchObject({ ok: false, code: 'conflict' });
    }
  });
});
