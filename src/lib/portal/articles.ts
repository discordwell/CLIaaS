/** The articles customers may read: the published ones, without what is for the team and without the house rules. */

import { loadKBArticles, type KBArticle } from '@/lib/data';
import { tryDb } from '@/lib/store-helpers';
import { openWorkspace } from '../desk/open';
import { HOUSE_RULES, type Article } from '../desk/types';

export const forCustomers = (a: Article): boolean => (a.visibility ?? 'public') === 'public' && a.category !== HOUSE_RULES;

/** With everything that is stored about them. */
export async function publicArticles(workspaceId: string | undefined): Promise<KBArticle[]> {
  const shown = new Set((await (await openWorkspace(workspaceId)).store.library()).filter(forCustomers).map((a) => a.id));
  return (await loadKBArticles()).filter((a) => shown.has(a.id));
}

/** One view more. */
export async function articleSeen(id: string): Promise<void> {
  const conn = await tryDb();
  if (!conn) return;
  const { eq, sql } = await import('drizzle-orm');
  const { kbArticles } = conn.schema;
  await conn.db.update(kbArticles).set({ viewCount: sql`coalesce(${kbArticles.viewCount}, 0) + 1` }).where(eq(kbArticles.id, id));
}
