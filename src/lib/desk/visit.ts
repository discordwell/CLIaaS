/** A visitor's way through the sample desk: which desk is theirs, what they have done there, where they go afterwards. */

import { cookies } from 'next/headers';
import { getSession } from '../auth';
import { untouched } from './draft';
import { Desk } from './desk';
import { byUrgency } from './due';
import { SAMPLE_COOKIE, isSampleId, openSample, sampleSince } from './sample';
import type { DeskRow } from './types';

/** Where the visitor belongs without the sample: an account, a desk on this machine, or nowhere yet. */
export type Home = 'account' | 'files' | null;

export interface Visit {
  home: Home;
  /** Tells one sample desk from the next. */
  since: string;
  /** The draft to begin with. */
  first: string | null;
  /** The last answer that went out from the visitor's hand. */
  answered: { number: string; name: string } | null;
  /** Tickets no agent has looked at. */
  left: number;
  /** The ticket the visitor wrote as a customer. */
  wrote: { number: string; state: 'open' | 'draft' | 'handoff' | 'answered' } | null;
}

export async function homeOf(): Promise<Home> {
  if (!process.env.DATABASE_URL) return 'files';
  return (await getSession()) ? 'account' : null;
}

export async function visitorId(): Promise<string | null> {
  const id = (await cookies()).get(SAMPLE_COOKIE)?.value;
  return isSampleId(id) ? id : null;
}

export const sampleDesk = (id: string): Desk => new Desk(openSample(id), { me: { kind: 'person', name: 'You' }, sample: true });

/** The surest draft comes first: a visitor's first approval should be an easy one. */
export const firstDraft = (rows: DeskRow[]): DeskRow | undefined =>
  rows.filter((t) => t.proposal).sort((a, b) => b.proposal!.confidence - a.proposal!.confidence || byUrgency(a, b))[0];

export async function visit(id: string): Promise<Visit> {
  const desk = sampleDesk(id);
  const rows = await desk.rows();
  const since = sampleSince(id);
  const touched = rows.filter((t) => t.updatedAt > since).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  let answered: Visit['answered'] = null;
  let when = '';
  for (const t of touched) {
    const mine = (await desk.thread(t.id))?.events.findLast((e) => (e.type === 'approve' || e.type === 'reply') && e.actor.kind === 'person' && e.at > since);
    if (mine && mine.at > when) [answered, when] = [{ number: t.number, name: t.requester.name }, mine.at];
  }
  const own = touched.filter((t) => t.createdAt > since && t.requester.name === VISITOR.name).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  return {
    home: await homeOf(), since, first: firstDraft(rows)?.number ?? null, answered, left: untouched(rows).length,
    wrote: own ? { number: own.number, state: own.lastFrom === 'us' ? 'answered' : own.proposal ? 'draft' : own.handoff ? 'handoff' : 'open' } : null,
  };
}

/** The visitor in the customer's part. */
export const VISITOR = { name: 'You, as a customer', email: 'you@visitor.example' };
