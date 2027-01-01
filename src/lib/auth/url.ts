/**
 * Where people reach the program, for links in mails. A request says so itself and
 * may lie: a mail with a link that opens an account must not go by that. So it is
 * the address set for the installation, or the one its admins signed in at.
 */

import { eq } from 'drizzle-orm';
import { ROLE_HIERARCHY, type Role } from '../api-auth';

const configured = (): string | undefined => process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/+$/, '') || undefined;

/** As this browser reached us. */
export function urlOf(request: Pick<Request, 'headers'>): string | undefined {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  return host ? `${request.headers.get('x-forwarded-proto')?.split(',')[0].trim() === 'https' ? 'https' : 'http'}://${host}` : undefined;
}

export async function rememberUrl(request: Request, account: { role: string; workspaceId: string }): Promise<void> {
  const url = urlOf(request);
  if (!url || configured() || ROLE_HIERARCHY[account.role as Role] < ROLE_HIERARCHY.admin) return;
  const [{ db }, { workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  await db.update(workspaces).set({ url }).where(eq(workspaces.id, account.workspaceId));
}

export async function linkBase(workspaceId: string): Promise<string | undefined> {
  if (configured()) return configured();
  const [{ db }, { workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [workspace] = await db.select({ url: workspaces.url }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  return workspace?.url ?? undefined;
}
