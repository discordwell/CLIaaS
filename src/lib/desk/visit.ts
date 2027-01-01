/** A visitor's way through the sample desk: which desk is theirs, what they have done there, where they go afterwards. */

import { cookies } from 'next/headers';
import { getSession } from '../auth';
import { untouched } from './draft';
import { byUrgency } from './due';
import { SAMPLE_COOKIE, isSampleId, sampleDesk, sampleSince } from './sample';
import { whoAnswers } from './sample-model';
import type { DeskRow, Requester } from './types';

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
  /** The ticket an agent reads now. */
  reading: { number: string; subject: string } | null;
  /** The last ticket the visitor wrote as a customer. */
  wrote: { number: string; state: 'open' | 'draft' | 'handoff' | 'answered' } | null;
  /** All of them, for the bar to know when one is open. */
  own: string[];
  /** Who answers those: a model, or the articles alone. */
  answers: Awaited<ReturnType<typeof whoAnswers>>;
}

export async function homeOf(): Promise<Home> {
  if (!process.env.DATABASE_URL) return 'files';
  return (await getSession()) ? 'account' : null;
}

export async function visitorId(): Promise<string | null> {
  const id = (await cookies()).get(SAMPLE_COOKIE)?.value;
  return isSampleId(id) ? id : null;
}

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
  const written = touched.filter((t) => isVisitor(t.requester)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const [own] = written;
  const read = rows.find((t) => t.claim?.actor.kind === 'agent' && Date.parse(t.claim.until) > Date.now());
  return {
    home: await homeOf(), since, first: firstDraft(rows)?.number ?? null, answered, left: untouched(rows).length,
    reading: read ? { number: read.number, subject: read.subject } : null,
    wrote: own ? { number: own.number, state: own.lastFrom === 'us' ? 'answered' : own.proposal ? 'draft' : own.handoff ? 'handoff' : 'open' } : null,
    own: written.map((t) => t.number), answers: await whoAnswers(id),
  };
}

/** The visitor as a customer comes from a shop that no ticket of the sample company knows. */
export const VISITOR_AT = 'corner-cycles.example';
const INVENTED = ['Robin Hale', 'Nora Lindqvist', 'Sam Achebe', 'Lena Brandt', 'Tobias Renn', 'Mira Solano'];

export const isVisitor = (who: Requester): boolean => !!who.email?.endsWith(`@${VISITOR_AT}`);

/** Who writes when the visitor gives no name. The same visitor is always the same person. */
export const inventedName = (id: string): string => INVENTED[[...id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % INVENTED.length];
