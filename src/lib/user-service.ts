import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';
import { ROLE_HIERARCHY, type Role } from '@/lib/api-auth';
import { forgetAccount, sameAddress } from '@/lib/auth/account';
import { hashPassword, verifyPassword } from '@/lib/password';

export type UserRow = typeof users.$inferSelect;

export interface Member {
  id: string;
  email: string | null;
  name: string;
  role: UserRow['role'];
  status: UserRow['status'];
  createdAt: Date;
  /** Has a password. Somebody who came with an import has none until an admin sends a link. */
  canSignIn: boolean;
}

/** What may leave the server about a teammate: these fields and no others. */
export const sanitizeUser = (u: UserRow): Member =>
  ({ id: u.id, email: u.email, name: u.name, role: u.role, status: u.status, createdAt: u.createdAt, canSignIn: !!u.passwordHash });

// ---- Queries ----

export async function listWorkspaceUsers(workspaceId: string) {
  return db.select().from(users).where(eq(users.workspaceId, workspaceId)).orderBy(asc(users.createdAt));
}

export async function getUser(userId: string, workspaceId: string): Promise<UserRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const [user] = await db.select().from(users).where(and(eq(users.id, userId), eq(users.workspaceId, workspaceId)));
  return user ?? null;
}

// ---- Mutations ----

const ROLES = Object.keys(ROLE_HIERARCHY) as Role[];
const levelOf = (role: string): number => ROLE_HIERARCHY[role as Role] ?? 0;

/** Nobody decides over somebody who may do more than they, and nobody but the owner over the owner. */
export const mayManage = (actor: { role: Role }, target: { role: string }): boolean =>
  target.role === 'owner' ? actor.role === 'owner' : levelOf(target.role) <= levelOf(actor.role);

async function checkSeat(workspaceId: string, tenantId: string | undefined, role: string, currentRole?: string): Promise<void> {
  if (!tenantId) return;
  const { checkSeatAvailability } = await import('@/lib/rbac/seat-check');
  const seat = await checkSeatAvailability(workspaceId, tenantId, role, currentRole);
  if (!seat.allowed) throw new Error(seat.reason ?? 'Seat limit reached');
}

/** An admin changes the role of a teammate, or shuts them out and lets them in again. */
export async function updateUser(
  userId: string,
  workspaceId: string,
  // From the web, so only what is named here is read: a request must not move an account into another company's workspace.
  { role, status }: { role?: unknown; status?: unknown },
  actorRole: Role,
  tenantId?: string,
): Promise<UserRow> {
  const target = await getUser(userId, workspaceId);
  if (!target) throw new Error('User not found');
  if (!mayManage({ role: actorRole }, target)) throw new Error('This teammate may do more than you');
  const set: Partial<typeof users.$inferInsert> = {};

  if (role !== undefined) {
    if (!ROLES.includes(role as Role)) throw new Error('There is no such role');
    if (levelOf(role as Role) > levelOf(actorRole)) throw new Error('Cannot assign a role higher than your own');
    // Whoever becomes owner can shut out every other one: only somebody who is really here.
    if (role === 'owner' && target.role !== 'owner' && target.status !== 'active') throw new Error('Only somebody who has signed in can become owner');
    // Seat-neutral when they stay in the same class of seats (agent -> admin).
    if (role !== target.role) await checkSeat(workspaceId, tenantId, role as Role, target.role);
    set.role = role as Role;
  }
  if (status !== undefined) {
    if (status !== 'active' && status !== 'disabled') throw new Error('The status is "active" or "disabled"');
    // Whoever never chose a password is invited again, not simply in.
    set.status = status === 'active' && !target.passwordHash ? 'invited' : status;
  }
  return write(target, set);
}

/** A desk always keeps an owner, also when two owners demote each other in the same moment. */
async function write(target: UserRow, set: Partial<typeof users.$inferInsert>): Promise<UserRow> {
  const inDesk = eq(users.workspaceId, target.workspaceId);
  const updated = await db.transaction(async (tx) => {
    if (target.role === 'owner') {
      const owners = await tx.select({ id: users.id }).from(users).where(and(inDesk, eq(users.role, 'owner'), eq(users.status, 'active'))).orderBy(asc(users.id)).for('update');
      if (!owners.some((o) => o.id !== target.id)) throw new Error('A desk needs an owner: this is the only one');
    }
    return (await tx.update(users).set({ ...set, updatedAt: new Date() }).where(and(eq(users.id, target.id), inDesk)).returning())[0];
  });
  forgetAccount(target.id);
  if (set.status === 'disabled') await letGo(target);
  return updated;
}

/** Nobody waits for somebody who is out: what they had begun to write on is free again. */
async function letGo({ id, name, workspaceId }: UserRow): Promise<void> {
  const desk = await (await import('@/lib/desk/open')).openWorkspace(workspaceId);
  for (const t of await desk.rows()) if (t.claim?.actor.id === id) await desk.act(t.id, { type: 'release' }, { kind: 'person', id, name });
}

export async function inviteUser(
  workspaceId: string,
  data: { email: string; name: string; role?: Role },
  tenantId?: string,
  actorRole?: Role,
) {
  const role = data.role ?? 'agent';
  if (!ROLES.includes(role)) throw new Error('There is no such role');
  if (actorRole && levelOf(role) > levelOf(actorRole)) throw new Error('Cannot invite a user with a role higher than your own');
  const email = sameAddress(data.email);
  const [existing] = await db.select({ status: users.status }).from(users)
    .where(and(eq(users.workspaceId, workspaceId), sql`lower(${users.email}) = ${email}`));
  if (existing) throw new Error(`${email} already exists in this team${existing.status === 'disabled' ? ', shut out: let them in again' : ''}`);
  await checkSeat(workspaceId, tenantId, role);

  const [created] = await db.insert(users)
    .values({ workspaceId, tenantId: tenantId ?? null, email, name: data.name.trim().slice(0, 80), role, status: 'invited' }).returning();
  return created;
}

/** Gives somebody without an address one, to sign in with. Returns what is wrong with it. */
export async function addressOf(user: UserRow, typed: string): Promise<string | null> {
  const email = sameAddress(typed);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'This is no e-mail address.';
  const [taken] = await db.select({ name: users.name }).from(users).where(and(eq(users.workspaceId, user.workspaceId), sql`lower(${users.email}) = ${email}`));
  if (taken) return `This is the address of ${taken.name}.`;
  await db.update(users).set({ email, updatedAt: new Date() }).where(and(eq(users.id, user.id), isNull(users.email)));
  return null;
}

export async function removeUser(userId: string, workspaceId: string, actor: { id: string; role: Role }) {
  if (userId === actor.id) throw new Error('Cannot remove yourself');
  const target = await getUser(userId, workspaceId);
  if (!target) throw new Error('User not found');
  if (!mayManage(actor, target)) throw new Error('This teammate may do more than you');
  return write(target, { status: 'disabled', linkHash: null, linkUntil: null });
}

// ---- Self-service ----

export async function updateProfile(userId: string, data: { name: string }): Promise<Member> {
  const [updated] = await db.update(users).set({ name: data.name, updatedAt: new Date() }).where(eq(users.id, userId)).returning();
  if (!updated) throw new Error('User not found');
  forgetAccount(userId);
  return sanitizeUser(updated);
}

/** Ends every session of this account: who sits at a forgotten screen is out. */
export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new Error('User not found');
  if (!user.passwordHash) throw new Error('This account has no password: it signs in with Google or single sign-on.');
  if (!(await verifyPassword(currentPassword, user.passwordHash))) throw new Error('Current password is incorrect');
  if (newPassword.length < 8) throw new Error('New password must be at least 8 characters');

  const passwordHash = await hashPassword(newPassword);
  await db.update(users)
    .set({ passwordHash, sessionVersion: sql`${users.sessionVersion} + 1`, linkHash: null, linkUntil: null, updatedAt: new Date() })
    .where(eq(users.id, userId));
  forgetAccount(userId);
}
