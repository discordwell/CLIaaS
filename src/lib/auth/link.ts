/**
 * A link that opens an account once: an invitation, or a new way in for somebody
 * who forgot the password. Whoever opens it chooses a password and is in. Nothing
 * has to be mailed: an admin can pass it on. A new link ends the one before.
 */

import { createHash, randomBytes } from 'crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { forgetAccount } from './account';

const HOURS = { invitation: 14 * 24, account: 24 } as const;
const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

export interface LinkOwner {
  id: string;
  email: string;
  name: string;
  workspace: string;
  /** Has never been in: asks for the name, too. */
  invited: boolean;
}

export async function makeLink(user: { id: string; status: string }): Promise<string> {
  const token = randomBytes(24).toString('base64url');
  const [{ db }, { users }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const hours = user.status === 'invited' ? HOURS.invitation : HOURS.account;
  await db.update(users).set({ linkHash: hashOf(token), linkUntil: new Date(Date.now() + hours * 3_600_000) }).where(eq(users.id, user.id));
  return token;
}

/** Null when the link is too old, was used already, or never was one. */
export async function whoseLink(token: string): Promise<LinkOwner | null> {
  const [{ db }, { users, workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [found] = await db.select({ id: users.id, email: users.email, name: users.name, status: users.status, passwordHash: users.passwordHash, workspace: workspaces.name })
    .from(users).innerJoin(workspaces, eq(workspaces.id, users.workspaceId))
    .where(and(eq(users.linkHash, hashOf(token)), gt(users.linkUntil, new Date()), inArray(users.status, ['active', 'invited']))).limit(1);
  if (!found?.email) return null;
  const { status, passwordHash, ...owner } = found;
  return { ...owner, email: found.email, invited: status === 'invited' || !passwordHash };
}

/** Sets the password and ends every session there was. One statement, so that two clicks at once open it once. */
export async function openLink(token: string, passwordHash: string, name?: string): Promise<{ id: string } | null> {
  const [{ db }, { users }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [user] = await db.update(users)
    .set({ passwordHash, status: 'active', linkHash: null, linkUntil: null, sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date(), ...(name ? { name } : {}) })
    .where(and(eq(users.linkHash, hashOf(token)), gt(users.linkUntil, new Date()), inArray(users.status, ['active', 'invited'])))
    .returning({ id: users.id });
  if (user) forgetAccount(user.id);
  return user ?? null;
}
