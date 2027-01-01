/** The help centre of a brand, /help/<subdomain>: read without an account. The subdomain is one of a kind, so it says whose pages these are. */

import { wholeDb } from './store-helpers';

export async function brandAt(subdomain: string) {
  const conn = await wholeDb();
  if (!conn) return null;
  const { eq } = await import('drizzle-orm');
  const { brands } = conn.schema;
  return (await conn.db.select().from(brands).where(eq(brands.subdomain, subdomain)).limit(1))[0] ?? null;
}
