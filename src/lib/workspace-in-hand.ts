/**
 * Whose desk the program is working on. Never a guess: an installation serves
 * several companies, and "the first one in the table" is somebody else's.
 */

import { AsyncLocalStorage } from 'async_hooks';

declare global {
  var __cliaasActingFor: AsyncLocalStorage<string> | undefined;
}
const acting = (global.__cliaasActingFor ??= new AsyncLocalStorage<string>());

/** For work on a desk at which nobody is signed in: a customer's page, an event, a mail that came in. Everything inside belongs to this workspace. */
export const actingFor = <T>(workspaceId: string | undefined, run: () => T): T => (workspaceId ? acting.run(workspaceId, run) : run());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  const [{ getDb }, { workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const db = getDb();
  if (!db) throw new WhichDesk('The database cannot be reached.');
  const all = await db.select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug }).from(workspaces).orderBy(workspaces.createdAt).limit(200);
  const named = process.env.CLIAAS_WORKSPACE?.trim();
  if (named) {
    const found = all.find((w) => (UUID.test(named) ? w.id === named : w.slug === named || w.name === named));
    if (!found) throw new WhichDesk(`There is no workspace called ${named} (CLIAAS_WORKSPACE).`);
    return found.id;
  }
  if (!all.length) throw new WhichDesk('The database has no workspace yet. Sign up in the web app first.');
  if (all.length > 1) throw new WhichDesk(`This database holds ${all.length} desks. Say which with CLIAAS_WORKSPACE: ${all.slice(0, 5).map((w) => w.slug ?? w.name).join(', ')}${all.length > 5 ? ' ...' : ''}`);
  return all[0].id;
}
