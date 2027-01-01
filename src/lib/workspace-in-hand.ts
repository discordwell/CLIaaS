/**
 * Whose desk the program is working on. Never a guess: an installation serves
 * several companies, and "the first one in the table" is somebody else's.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Nobody has said which desk. */
export class WhichDesk extends Error {}

/** At the command line: the one named in CLIAAS_WORKSPACE, or the only one there is. */
export async function workspaceInHand(): Promise<string> {
  const [{ getDb }, { workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const db = getDb();
  if (!db) throw new WhichDesk('The database cannot be reached.');
  const all = await db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).orderBy(workspaces.createdAt).limit(200);
  const named = process.env.CLIAAS_WORKSPACE?.trim();
  const names = `${all.slice(0, 5).map((w) => w.name).join(', ')}${all.length > 5 ? ' ...' : ''}`;
  if (!all.length) throw new WhichDesk('The database has no workspace yet. Sign up in the web app first.');
  if (named) {
    const found = all.find((w) => (UUID.test(named) ? w.id === named : w.name === named));
    if (!found) throw new WhichDesk(`There is no workspace called ${named} (CLIAAS_WORKSPACE). There are: ${names}`);
    return found.id;
  }
  if (all.length > 1) throw new WhichDesk(`This database holds ${all.length} desks. Say which with CLIAAS_WORKSPACE: ${names}`);
  return all[0].id;
}
