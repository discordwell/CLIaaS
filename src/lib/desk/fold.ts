/** Applying a `Change` to a ticket held in memory. Used by the file store. */

import { isNews } from './plan';
import type { Change, DeskEvent, DeskMessage, DeskRow, Proposal } from './types';

export interface TicketState {
  row: DeskRow;
  messages: DeskMessage[];
  events: DeskEvent[];
  proposals: Proposal[];
}

export const snippetOf = (body: string): string => body.replace(/\s+/g, ' ').trim().slice(0, 160);

/** See `DeskRow.waitingSince`. The same in SQL: `select` in db-store.ts. */
function waitingSince(visible: DeskMessage[], events: DeskEvent[]): string | null {
  const asked = visible[visible.findLastIndex((m) => m.from.kind !== 'customer') + 1];
  if (!asked) return null;
  // What was solved without an answer ("Thanks!") has been dealt with: they wait since the message that opened it again.
  const again = events.findLast((e) => e.type === 'status' && e.actor.kind === 'system' && e.to === 'open' && (e.from === 'solved' || e.from === 'closed'));
  return again && again.at > asked.at ? again.at : asked.at;
}

/** Fill what the list shows from the messages. */
export function summarize(state: TicketState): void {
  const { row, messages, events, proposals } = state;
  row.messages = messages.length;
  const visible = messages.filter((m) => m.kind === 'reply');
  const last = visible[visible.length - 1];
  row.lastAt = last?.at ?? row.createdAt;
  row.lastFrom = last ? (last.from.kind === 'customer' ? 'customer' : 'us') : null;
  if (row.lastFrom === 'us' && last.delivery?.via === 'here') row.unsent = true;
  else delete row.unsent;
  row.waitingSince = last ? waitingSince(visible, events) : row.createdAt;
  row.snippet = last ? snippetOf(last.body) : '';
  const waiting = proposals.find((p) => p.state === 'waiting');
  row.proposal = waiting ? { id: waiting.id, confidence: waiting.confidence, actor: waiting.actor } : null;
}

/** Returns false when the change came too late: its proposal was decided before. */
export function applyChange(state: TicketState, change: Change): boolean {
  if (change.needsWaiting && state.proposals.find((p) => p.id === change.needsWaiting)?.state !== 'waiting') return false;
  const { patch } = change;
  if (patch) {
    for (const key of ['status', 'priority', 'assignee', 'tags', 'claim', 'handoff', 'outgoing'] as const) {
      if (patch[key] !== undefined) (state.row as unknown as Record<string, unknown>)[key] = patch[key];
    }
  }
  if (change.message) {
    // An import can bring messages that are newer than what was written here.
    const after = state.messages.findLastIndex((m) => m.at <= change.message!.at);
    state.messages.splice(after + 1, 0, change.message);
  }
  const { delivered } = change;
  if (delivered) state.messages = state.messages.map((m) => (m.id === delivered.messageId ? { ...m, delivery: delivered.delivery } : m));
  for (const p of change.proposals ?? []) {
    const i = state.proposals.findIndex((q) => q.id === p.id);
    if (i >= 0) state.proposals[i] = p;
    else state.proposals.unshift(p);
  }
  state.events.push(...change.events);
  if (isNews(change)) state.row.updatedAt = change.at;
  summarize(state);
  return true;
}
