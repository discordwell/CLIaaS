/** The short name of a desk in the address of its customer pages: /portal/<short name>. Small letters, digits and hyphens, one of a kind. */

import { arrayContains, eq, like, or, sql, type SQL } from 'drizzle-orm';
import type { AppDb } from '@/db';
import { workspaces } from '@/db/schema';

type Db = Pick<AppDb, 'select'>;

/** Parts of the portal itself: /portal/kb and so on. */
const TAKEN = new Set(['kb', 'tickets', 'csat', 'survey', 'forums', 'auth', 'api', 'new', 'help', 'admin', 'portal', 'settings']);

export const isSlug = (text: string): boolean => /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(text) && !TAKEN.has(text);

/** The desk that has this address, or had it before. */
export const hasSlug = (slug: string): SQL => or(eq(workspaces.slug, slug), arrayContains(workspaces.formerSlugs, [slug]))!;

export function slugOf(name: string): string {
  const plain = name.replace(/ß/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 32).replace(/^-+|-+$/g, '');
  return isSlug(plain) ? plain : plain ? `${plain}-help` : 'help-desk';
}

/** Made from the name; the second of that name gets a 2. */
export async function freeSlug(db: Db, name: string): Promise<string> {
  const wish = slugOf(name);
  const near = await db.select({ slug: workspaces.slug, former: workspaces.formerSlugs }).from(workspaces)
    .where(or(like(workspaces.slug, `${wish}%`), sql`exists (select 1 from unnest(${workspaces.formerSlugs}) f where f like ${`${wish}%`})`));
  const taken = new Set(near.flatMap((w) => [w.slug, ...w.former]));
  if (!taken.has(wish)) return wish;
  for (let n = 2; ; n++) if (!taken.has(`${wish}-${n}`)) return `${wish}-${n}`;
}
