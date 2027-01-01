/** Which desk an import goes into. For the web, the CLI and scripts alike, so nothing of the web framework in here. */

import type { Importer } from './merge';

/** Without a workspace: the desk of plain files on this machine. */
export async function importerFor(workspaceId?: string, dir?: string): Promise<Importer> {
  if (dir || !process.env.DATABASE_URL) return (await import('./write-files')).fileImporter(dir);
  const [{ getDb }, { databaseImporter }] = await Promise.all([import('@/db'), import('./write-db')]);
  const db = getDb();
  if (!db || !workspaceId) throw new Error('The database cannot be reached.');
  return databaseImporter(db, workspaceId);
}
