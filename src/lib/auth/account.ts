/**
 * What an account is right now. A session or an API key only says which account it
 * belongs to; role, name and whether it is open at all are asked here at every
 * request, so that what an admin takes away is gone at once and not in a week.
 */

import { eq, sql } from 'drizzle-orm';
import type { Role } from '../api-auth';

export interface Account {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  workspaceId: string;
  tenantId: string;
  /** Sessions of an older number have ended. */
  sessionVersion: number;
}

const KNOW_FOR_MS = 3_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

declare global {
  // One for the whole process: each route of a build has modules of its own.
  var __cliaasAccounts: Map<string, { account: Account | null; until: number }> | undefined;
}
const known = (global.__cliaasAccounts ??= new Map());

/** After a change, so that it holds in this process at once. Other processes follow within seconds. */
export const forgetAccount = (id: string): void => void known.delete(id);

export async function accountOf(id: string): Promise<Account | null> {
  if (!UUID.test(id)) return null;
  const now = Date.now();
  const kept = known.get(id);
  if (kept && kept.until > now) return kept.account;
  const [{ db }, { users, workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  const [row] = await db.select({
    id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, sessionVersion: users.sessionVersion,
    workspaceId: users.workspaceId, tenantId: workspaces.tenantId,
  }).from(users).innerJoin(workspaces, eq(workspaces.id, users.workspaceId)).where(eq(users.id, id)).limit(1);
  const account = row ? { ...row, email: row.email ?? '', role: row.role as Role, active: row.status === 'active' } : null;
  if (known.size > 5_000) known.clear();
  known.set(id, { account, until: now + KNOW_FOR_MS });
  return account;
}

/** Every account with this address, in whatever desk. Phones write the first letter large: that is the same address. */
export async function accountsAt(email: string) {
  const [{ db }, { users, workspaces }] = await Promise.all([import('@/db'), import('@/db/schema')]);
  return db.select({
    id: users.id, email: users.email, name: users.name, role: users.role, status: users.status, passwordHash: users.passwordHash,
    workspaceId: users.workspaceId, workspace: workspaces.name, tenantId: workspaces.tenantId, createdAt: users.createdAt,
  }).from(users).innerJoin(workspaces, eq(workspaces.id, users.workspaceId)).where(sql`lower(${users.email}) = ${sameAddress(email)}`);
}

export const sameAddress = (email: string): string => email.trim().toLowerCase();
