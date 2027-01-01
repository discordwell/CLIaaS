/** What a workspace is called, and where its customers find it. */

import { eq } from 'drizzle-orm';

export async function companyName(workspaceId: string): Promise<string> {
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  return (await db.select({ name: w.name }).from(w).where(eq(w.id, workspaceId)).limit(1))[0]?.name ?? '';
}
