import { NextResponse, type NextRequest } from 'next/server';
import { and, eq, ne } from 'drizzle-orm';
import { parseJsonBody } from '@/lib/parse-json-body';
import { hasSlug, isSlug } from '@/lib/portal/slug';
import { requirePerm } from '@/lib/rbac';
import { timeZoneOf } from '@/lib/time-zone';

export const dynamic = 'force-dynamic';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** `{ name }` of the company, `{ timeZone }` where it is, `{ slug }`: the short name in the address of the customer pages. */
export async function PATCH(request: NextRequest) {
  const auth = await requirePerm(request, 'admin:settings');
  if ('error' in auth) return auth.error;
  if (!process.env.DATABASE_URL) return bad('A desk of plain files has no name of its own.', 503);
  const parsed = await parseJsonBody<{ name?: string; slug?: string; timeZone?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [mine] = await db.select({ slug: w.slug, former: w.formerSlugs }).from(w).where(eq(w.id, auth.user.workspaceId)).limit(1);
  const set: Partial<typeof w.$inferInsert> = {};

  if (parsed.data.name !== undefined) {
    const name = String(parsed.data.name).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name) return bad('What is your company called?');
    set.name = name;
  }
  if (parsed.data.timeZone !== undefined) {
    const timezone = timeZoneOf(parsed.data.timeZone);
    if (!timezone) return bad('There is no such time zone.');
    set.timezone = timezone;
  }
  if (parsed.data.slug !== undefined) {
    const slug = String(parsed.data.slug).trim().toLowerCase();
    if (!isSlug(slug)) return bad('The short name has small letters, digits and hyphens, at most 40. Words like "help" are taken.');
    if ((await db.select({ id: w.id }).from(w).where(and(hasSlug(slug), ne(w.id, auth.user.workspaceId))).limit(1)).length) return bad('Another desk has this short name. Choose a different one.', 409);
    set.slug = slug;
    if (mine.slug && mine.slug !== slug) set.formerSlugs = [...new Set([...mine.former.filter((s) => s !== slug), mine.slug])];
  }
  if (!Object.keys(set).length) return bad('Nothing to change.');
  const [saved] = await db.update(w).set(set).where(eq(w.id, auth.user.workspaceId)).returning({ name: w.name, slug: w.slug });
  return NextResponse.json(saved);
}
