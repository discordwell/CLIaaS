import { describe, expect, it } from 'vitest';
import { planChange } from '../plan';
import type { Actor, Change, DeskThread, Policy } from '../types';

const claude: Actor = { kind: 'agent', name: 'Claude' };
const now = new Date('2026-06-15T15:00:00.000Z');
const policy: Policy = { mode: 'send', minConfidence: 0.9 };

const thread = (ticket: Partial<DeskThread['ticket']> = {}): DeskThread => ({
  ticket: {
    id: 't1', number: '1001', subject: 'Export stops', status: 'open', priority: 'normal', assignee: null, requester: { name: 'Mina' }, tags: [], source: null, channel: 'email',
    createdAt: now.toISOString(), updatedAt: now.toISOString(), lastAt: now.toISOString(), lastFrom: 'customer', waitingSince: now.toISOString(), snippet: '', messages: 0, proposal: null, claim: null, handoff: null, outgoing: null, ...ticket,
  },
  messages: [], events: [], proposals: [], others: [],
});

describe('planChange', () => {
  it('keeps the reasons of a reply an agent sends by itself', () => {
    const change = planChange(thread(), { type: 'reply', body: 'Use Export all.', confidence: 0.95, reasons: ['The list ends at 5,000 rows.'], sources: [{ id: 'a1', title: 'Export' }] }, claude, policy, now) as Change;
    const [sent] = change.proposals ?? [];
    expect(sent).toMatchObject({ state: 'sent', reasons: ['The list ends at 5,000 rows.'], sources: [{ id: 'a1' }], confidence: 0.95 });
    expect(change.events[0]).toMatchObject({ type: 'reply', messageId: change.message?.id, proposalId: sent.id });
  });

  it('tells the other screens when a claim is prolonged', () => {
    const held = thread({ claim: { actor: claude, until: new Date(now.getTime() + 60_000).toISOString() } });
    const change = planChange(held, { type: 'claim' }, claude, policy, now) as Change;
    expect(change.events).toHaveLength(1);
    expect(Date.parse(change.patch!.claim!.until)).toBeGreaterThan(now.getTime() + 60_000);
  });
});
