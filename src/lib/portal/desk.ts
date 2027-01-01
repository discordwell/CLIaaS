/**
 * Whose customer pages these are. Each desk has an address of its own,
 * /portal/<short name>; without one only an installation with a single desk knows
 * what is meant. Never somebody else's: then there is no such page.
 */

import { eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { actingFor } from '../workspace-in-hand';
import { freeSlug, hasSlug } from './slug';

export interface PortalDesk {
  slug: string;
  /** Of the company; a desk of plain files has none. */
  name: string | null;
  /** Undefined: the desk of plain files. */
  workspaceId?: string;
}

/** The address of a desk of plain files. No company can take it (slug.ts). */
export const FILES_SLUG = 'help';

export async function portalDesk(slug?: string | null): Promise<PortalDesk | null> {
  if (!process.env.DATABASE_URL) return !slug || slug === FILES_SLUG ? { slug: FILES_SLUG, name: null } : null;
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const columns = { workspaceId: w.id, name: w.name, slug: w.slug };
  if (slug) {
    const [found] = await db.select(columns).from(w).where(hasSlug(slug.toLowerCase())).limit(1);
    return found ? { ...found, slug: found.slug! } : null;
  }
  const some = await db.select(columns).from(w).limit(2);
  return some.length === 1 ? { ...some[0], slug: some[0].slug ?? await giveSlug(some[0]) } : null;
}

/** A desk from before desks had addresses gets one when it is first asked for. */
export async function slugOfDesk(workspaceId: string): Promise<string> {
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [found] = await db.select({ workspaceId: w.id, name: w.name, slug: w.slug }).from(w).where(eq(w.id, workspaceId)).limit(1);
  return found.slug ?? giveSlug(found);
}

async function giveSlug({ workspaceId, name }: { workspaceId: string; name: string }): Promise<string> {
  const [{ db }, { workspaces: w }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const slug = await freeSlug(db, name);
  await db.update(w).set({ slug }).where(eq(w.id, workspaceId));
  return slug;
}

/** For the /api/portal routes: `?desk=<short name>` says whose. What runs inside belongs to that desk. */
export async function withPortal(request: NextRequest, run: (desk: PortalDesk) => Promise<Response>): Promise<Response> {
  const desk = await portalDesk(request.nextUrl.searchParams.get('desk'));
  if (!desk) return NextResponse.json({ error: 'There is no such help page. Ask the company for the address of theirs.' }, { status: 404 });
  try {
    return await actingFor(desk.workspaceId, () => run(desk));
  } catch (err) {
    console.error('[portal]', err);
    return NextResponse.json({ error: 'That did not work. Try again.' }, { status: 500 });
  }
}
