/** Applying a `Change` to a ticket held in memory. Used by the file store. */

import type { Change, DeskEvent, DeskMessage, DeskRow, Proposal } from './types';

export interface TicketState {
  row: DeskRow;
  messages: DeskMessage[];
  events: DeskEvent[];
  proposals: Proposal[];
}

export const snippetOf = (body: string): string => body.replace(/\s+/g, ' ').trim().slice(0, 160);

/** Fill what the list shows from the messages. */
export function summarize(state: TicketState): void {
  const { row, messages, proposals } = state;
  row.messages = messages.length;
  const visible = messages.filter((m) => m.kind === 'reply');
  const last = visible[visible.length - 1];
  row.lastAt = last?.at ?? row.createdAt;
  row.lastFrom = last ? (last.from.kind === 'customer' ? 'customer' : 'us') : null;
  row.snippet = last ? snippetOf(last.body) : '';
  const waiting = proposals.find((p) => p.state === 'waiting');
  row.proposal = waiting ? { id: waiting.id, confidence: waiting.confidence, actor: waiting.actor } : null;
}

/** Returns false when the change came too late: its proposal was decided before. */
export function applyChange(state: TicketState, change: Change): boolean {
  if (change.needsWaiting && state.proposals.find((p) => p.id === change.needsWaiting)?.state !== 'waiting') return false;
  const { patch } = change;
  if (patch) {
    for (const key of ['status', 'priority', 'assignee', 'tags', 'claim', 'handoff'] as const) {
      if (patch[key] !== undefined) (state.row as unknown as Record<string, unknown>)[key] = patch[key];
    }
  }
  if (change.message) state.messages.push(change.message);
  for (const p of change.proposals ?? []) {
    const i = state.proposals.findIndex((q) => q.id === p.id);
    if (i >= 0) state.proposals[i] = p;
    else state.proposals.unshift(p);
  }
  state.events.push(...change.events);
  // Taking a ticket in hand is not news about the ticket.
  if (change.message || change.events.some((e) => e.type !== 'claim' && e.type !== 'release')) state.row.updatedAt = change.at;
  summarize(state);
  return true;
}
