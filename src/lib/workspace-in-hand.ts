/**
 * Whose desk the program is working on. Never a guess: an installation serves
 * several companies, and "the first one in the table" is somebody else's.
 */

import { AsyncLocalStorage } from 'async_hooks';
import type { AppDb } from '@/db';

declare global {
  var __cliaasActingFor: AsyncLocalStorage<string> | undefined;
}
const acting = (global.__cliaasActingFor ??= new AsyncLocalStorage<string>());

/** For work on a desk at which nobody is signed in: a customer's page, an event, a mail that came in. Everything inside belongs to this workspace. */
export const actingFor = <T>(workspaceId: string | undefined, run: () => T): T => (workspaceId ? acting.run(workspaceId, run) : run());

/** Nobody has said which desk. */
export class WhichDesk extends Error {}

/** The headers of the web request we are in; null at the command line and in work that no request started. */
async function requestHeaders(): Promise<Headers | null> {
  try {
    const { headers } = await import('next/headers');
    return await headers();
  } catch {
    return null;
  }
}

interface Desk { id: string; name: string; slug: string | null }

const desks = async (db: Pick<AppDb, 'select'>): Promise<Desk[]> => {
  const { workspaces: w } = await import('@/db/schema');
  return db.select({ id: w.id, name: w.name, slug: w.slug }).from(w).orderBy(w.createdAt);
};

/** The desk somebody means in CLIAAS_WORKSPACE. Ids and short names are one of a kind; of the same name, which anybody may give their company, the oldest. */
const called = (all: Desk[], word: string): Desk | undefined => all.find((w) => w.id === word) ?? all.find((w) => w.slug === word) ?? all.find((w) => w.name === word);

/**
 * Keys of another helpdesk (ZENDESK_... and so on) stand in the environment, once for
 * the whole installation. They belong to one desk: the one named in CLIAAS_WORKSPACE,
 * or the only one. Another company must not read or answer there.
 */
export async function holdsConnectors(workspaceId: string | undefined): Promise<boolean> {
  if (!workspaceId || !process.env.DATABASE_URL) return true;
  const { getDb } = await import('@/db');
  const db = getDb();
  if (!db) return false;
  const all = await desks(db);
  const word = process.env.CLIAAS_WORKSPACE?.trim();
  return (word ? called(all, word) : all.length === 1 ? all[0] : undefined)?.id === workspaceId;
}

/** In a web request the desk of whoever asks. At the command line the one named in CLIAAS_WORKSPACE, or the only one there is. */
export async function workspaceInHand(): Promise<string> {
  const given = acting.getStore();
  if (given) return given;
  const sent = await requestHeaders();
  if (sent) {
    const { getAuthUser } = await import('./api-auth');
    const user = await getAuthUser(new Request('http://page.local/', { headers: sent }));
    if (!user) throw new WhichDesk('Nobody is signed in, so there is no desk to work on.');
    return user.workspaceId;
  }
  if (process.env.NEXT_RUNTIME) throw new WhichDesk('This runs for no request: say which workspace it is for.');

  const { getDb } = await import('@/db');
  const db = getDb();
  if (!db) throw new WhichDesk('The database cannot be reached.');
  const all = await desks(db);
  if (!all.length) throw new WhichDesk('The database has no workspace yet. Sign up in the web app first.');
  const word = process.env.CLIAAS_WORKSPACE?.trim();
  const names = `${all.slice(0, 5).map((w) => w.slug ?? w.name).join(', ')}${all.length > 5 ? ' ...' : ''}`;
  if (word) {
    const found = called(all, word);
    if (!found) throw new WhichDesk(`There is no workspace called ${word} (CLIAAS_WORKSPACE). There are: ${names}`);
    return found.id;
  }
  if (all.length > 1) throw new WhichDesk(`This database holds ${all.length} desks. Say which with CLIAAS_WORKSPACE: ${names}`);
  return all[0].id;
}
