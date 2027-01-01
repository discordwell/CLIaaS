import { expect, it } from 'vitest';
import { countStats } from '../stats';
import type { Actor, DeskRow } from '../types';

// Somebody changed their name, and the reports had two people.
it('counts a person once, under the name they have now', () => {
  const mara: Actor = { kind: 'person', id: 'u1', name: 'Mara Lind' };
  const before: Actor = { ...mara, name: 'Mara' };
  const agent = (session: string): Actor => ({ kind: 'agent', name: 'Claude Code', id: session });
  const at = '2027-01-01T10:00:00.000Z';
  const row = { id: 't', number: '1', createdAt: at, priority: 'normal', status: 'solved', tags: [], requester: { name: 'x' } } as unknown as DeskRow;
  const reply = (from: Actor) => ({ ticketId: 't', at, from, kind: 'reply' as const });
  const { who } = countStats({
    rows: [row], days: 7, timeZone: 'UTC', now: new Date('2027-01-01T12:00:00Z'), team: [mara],
    activity: { messages: [reply(before), reply(mara), reply({ kind: 'person', name: 'Mara Lind' }), reply(agent('a')), reply(agent('b'))], events: [], proposals: [] },
  });
  expect(who.map((w) => [w.actor.name, w.replies])).toEqual([['Mara Lind', 3], ['Claude Code', 2]]);
});
