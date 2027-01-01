/** Which tickets need an answer, by when, and in which order. Same for people (inbox) and agents (CLI, MCP). */

import { DEFAULT_FIRST_RESPONSE_TARGET_MINUTES } from '../sla-targets';
import type { DeskRow } from './types';

export const needsReply = (t: DeskRow): boolean => t.status === 'open' && t.waitingSince !== null && !t.outgoing;

/** Since when the customer has been waiting; for a ticket that waits for nobody, since the last message. */
export const waitsSince = (t: DeskRow): string => t.waitingSince ?? t.lastAt;

/** Order in which open tickets should be answered: urgent first, then who waits longest. */
const URGENCY: Record<DeskRow['priority'], number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export function byUrgency(a: DeskRow, b: DeskRow): number {
  const [since, other] = [waitsSince(a), waitsSince(b)];
  return URGENCY[a.priority] - URGENCY[b.priority] || (since < other ? -1 : since > other ? 1 : 0);
}

export interface Due {
  /** Minutes the customer has been waiting. */
  waited: number;
  /** Minutes until the answer is late; negative when it is. */
  left: number;
  state: 'late' | 'soon' | 'later';
}

const SOON_MINUTES = 60;

/** Null when nobody is waiting for us. */
export function dueFor(t: DeskRow, now: number, replyWithin: Record<string, number> = DEFAULT_FIRST_RESPONSE_TARGET_MINUTES): Due | null {
  if (!needsReply(t) || !t.waitingSince) return null;
  const waited = Math.max(0, (now - Date.parse(t.waitingSince)) / 60_000);
  const left = (replyWithin[t.priority] ?? replyWithin.normal) - waited;
  return { waited, left, state: left < 0 ? 'late' : left <= SOON_MINUTES ? 'soon' : 'later' };
}
