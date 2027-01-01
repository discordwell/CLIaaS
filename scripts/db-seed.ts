/**
 * Puts the sample company into the workspace "demo", and somebody who can sign in there.
 * Each run makes a new password: the old one is written down nowhere.
 *
 * Usage: pnpm db:seed (reads DATABASE_URL from .env.local or .env)
 */

import '../cli/env';
import { randomBytes } from 'crypto';
import { eq } from 'drizzle-orm';
import { getDb, getPool } from '../src/db';
import { users, workspaces } from '../src/db/schema';
import { seedWorkspaceWithSampleData } from '../src/lib/onboarding/seed-sample-data';
import { hashPassword } from '../src/lib/password';
import { ensureZendeskContext } from '../src/lib/zendesk/ingest';

const WHO = { name: 'Robin Vos', email: 'robin@spokeday.example' };

async function main() {
  const db = process.env.DATABASE_URL ? getDb() : null;
  if (!db) throw new Error('DATABASE_URL is not set. pnpm db:setup starts a database and sets it.');
  const { workspaceId } = await ensureZendeskContext({ tenant: 'demo', workspace: 'demo' });
  await seedWorkspaceWithSampleData({ workspaceId });
  const [{ tenantId }] = await db.select({ tenantId: workspaces.tenantId }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const password = randomBytes(9).toString('base64url');
  const account = { ...WHO, role: 'owner' as const, status: 'active' as const, passwordHash: await hashPassword(password) };
  await db.insert(users).values({ tenantId, workspaceId, ...account }).onConflictDoUpdate({ target: [users.workspaceId, users.email], set: account });
  console.log(`
The desk is ready: Spokeday, an invented company with 46 tickets.

  pnpm dev       then http://localhost:3000/sign-in
                   E-mail    ${WHO.email}
                   Password  ${password}
                 It is shown only now. pnpm db:seed makes a new one.
  claude         in this folder: allow the server "cliaas", then type /clear-queue
  pnpm cliaas    the same desk in the terminal, as ${WHO.name}
`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
}).finally(() => getPool()?.end());
