/**
 * An invitation is a link that an admin passes on. Whoever opens it chooses a
 * password and is in; nothing has to be mailed. It holds for two weeks and works once.
 */

import { SignJWT, jwtVerify } from 'jose';
import { and, eq } from 'drizzle-orm';
import { getJwtSecret } from '@/lib/auth';
import type { CreateAccountResult } from './create-account';

/** A key of its own, so that an invitation can never pass as a session. */
const key = (): Uint8Array => new Uint8Array([...getJwtSecret(), ...new TextEncoder().encode(':invite')]);

export const inviteToken = (userId: string): Promise<string> =>
  new SignJWT({ invited: userId }).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime('14d').sign(key());

/** Who is meant, or null when the link is too old, was used already, or is no invitation. */
export async function invitedBy(token: string): Promise<{ id: string; email: string; name: string; workspace: string; workspaceId: string; tenantId: string; role: string } | null> {
  let id: string;
  try {
    id = String((await jwtVerify(token, key())).payload.invited);
  } catch {
    return null;
  }
  const [{ db }, { users, workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [found] = await db.select({
    id: users.id, email: users.email, name: users.name, role: users.role, workspace: workspaces.name, workspaceId: users.workspaceId, tenantId: workspaces.tenantId,
  }).from(users).innerJoin(workspaces, eq(workspaces.id, users.workspaceId)).where(and(eq(users.id, id), eq(users.status, 'invited'))).limit(1);
  return found?.email ? { ...found, email: found.email } : null;
}

export async function acceptInvite(token: string, name: string, passwordHash: string): Promise<CreateAccountResult | null> {
  const invited = await invitedBy(token);
  if (!invited) return null;
  const [{ db }, { users }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [user] = await db.update(users).set({ name, passwordHash, status: 'active', updatedAt: new Date() })
    .where(and(eq(users.id, invited.id), eq(users.status, 'invited'))).returning({ id: users.id, role: users.role });
  return user ? { user: { id: user.id, email: invited.email, name, role: user.role }, workspaceId: invited.workspaceId, tenantId: invited.tenantId } : null;
}
