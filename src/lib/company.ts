/** What a workspace is called, and what time it is there. */

import { eq } from 'drizzle-orm';

export async function company(workspaceId: string): Promise<{ name: string; timeZone: string }> {
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  return (await db.select({ name: w.name, timeZone: w.timezone }).from(w).where(eq(w.id, workspaceId)).limit(1))[0] ?? { name: '', timeZone: 'UTC' };
}

export const companyName = async (workspaceId: string): Promise<string> => (await company(workspaceId)).name;
