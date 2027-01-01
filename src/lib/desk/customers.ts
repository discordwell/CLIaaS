/** Who writes to us, with what they have written. */

import { needsReply } from './due';
import type { DeskRow, Requester } from './types';

export interface CustomerLine extends Requester {
  /** Address of the customer's page. */
  ref: string;
  tickets: number;
  open: number;
  /** Tickets on which they wait for us. */
  waiting: number;
  lastAt: string | null;
}

/** Not everybody has an id: whoever first wrote here is known by the e-mail address, or only by name. */
export const customerRef = (c: Requester): string => c.id ?? c.email ?? c.name;

export function customerLines(customers: Requester[], rows: DeskRow[]): CustomerLine[] {
  const lines = customers.map((c): CustomerLine => ({ ...c, ref: customerRef(c), tickets: 0, open: 0, waiting: 0, lastAt: null }));
  const byKey = new Map<string, CustomerLine>();
  for (const line of lines) for (const key of [line.id, line.email]) if (key && !byKey.has(key)) byKey.set(key, line);
  for (const line of lines) if (!line.id && !line.email && !byKey.has(line.name)) byKey.set(line.name, line);
  for (const row of rows) {
    const { id, email, name } = row.requester;
    const line = byKey.get(id ?? '') ?? byKey.get(email ?? '') ?? byKey.get(name);
    if (!line) continue;
    line.tickets++;
    if (row.status !== 'solved' && row.status !== 'closed') line.open++;
    if (needsReply(row)) line.waiting++;
    if (!line.lastAt || row.lastAt > line.lastAt) line.lastAt = row.lastAt;
  }
  return lines;
}

/** Nobody is called like this: it stands where no name was given. */
export const isNoName = (name: string | undefined): boolean => !name?.trim() || name === 'Unknown' || /^\S+@\S+$/.test(name.trim());

/** A name that somebody gives takes the place of an address, never of a name. */
export const calledNow = (known: string | undefined, given: string | undefined): string | undefined =>
  [known, given, known, given].find((name, i) => (i < 2 ? !isNoName(name) : name?.trim()))?.trim();

export const ticketsOf = (c: Requester, rows: DeskRow[]): DeskRow[] => rows
  .filter(({ requester: r }) => (c.id && r.id ? c.id === r.id : c.email && r.email ? c.email === r.email : c.name === r.name))
  .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
