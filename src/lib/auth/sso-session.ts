import { createToken } from '../auth';
import { forgetAccount, sameAddress } from './account';
import { getProviderAsync } from './sso-config';

// ---- SSO-to-JWT Bridge ----

export type SsoLoginResult =
  | { ok: true; token: string }
  | { ok: false; error: string };

/**
 * Bridge SSO authentication results into the existing JWT session system.
 * Finds or creates a user record and issues a session JWT token.
 *
 * JIT (Just-In-Time) provisioning behaviour:
 *  - If the SSO provider has jitEnabled !== false (default true), unknown
 *    users are auto-created with the provider's defaultRole (or 'agent').
 *  - If jitEnabled is explicitly false, unknown users are rejected.
 */
export async function handleSsoLogin(user: {
  email: string;
  name: string;
  providerId: string;
}): Promise<SsoLoginResult> {
  // Look up the SSO provider for JIT configuration
  const provider = await getProviderAsync(user.providerId);

  if (!process.env.DATABASE_URL) return { ok: false, error: 'There are no accounts here: they come with a database (DATABASE_URL).' };

  // An identity provider speaks for the workspace that set it up, and for no other:
  // its word about an address must not open somebody else's account.
  if (!provider?.workspaceId) {
    return { ok: false, error: 'This sign-in provider belongs to no workspace. Please contact your administrator.' };
  }

  // With database — find or create user
  const { db } = await import('@/db');
  const schema = await import('@/db/schema');
  const { and, eq, sql } = await import('drizzle-orm');

  // Look up existing user by email in the provider's workspace
  const rows = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      role: schema.users.role,
      status: schema.users.status,
      workspaceId: schema.users.workspaceId,
      tenantId: schema.workspaces.tenantId,
    })
    .from(schema.users)
    .innerJoin(
      schema.workspaces,
      eq(schema.workspaces.id, schema.users.workspaceId)
    )
    .where(and(sql`lower(${schema.users.email}) = ${sameAddress(user.email)}`, eq(schema.users.workspaceId, provider.workspaceId)))
    .limit(1);

  if (rows.length > 0) {
    const existing = rows[0];
    if (existing.status !== 'active' && existing.status !== 'invited') return { ok: false, error: 'This account is switched off. Please contact your administrator.' };
    if (existing.status === 'invited') {
      await db.update(schema.users).set({ status: 'active', linkHash: null, linkUntil: null }).where(eq(schema.users.id, existing.id));
      forgetAccount(existing.id);
    }
    return { ok: true, token: await createToken(existing) };
  }

  // ---- No existing user — JIT provisioning ----

  // Check if JIT is disabled for this provider
  if (provider.jitEnabled === false) {
    return {
      ok: false,
      error: 'Your account does not exist and automatic provisioning is disabled for this SSO provider. Please contact your administrator.',
    };
  }

  const [ws] = await db
    .select({ id: schema.workspaces.id, tenantId: schema.workspaces.tenantId })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, provider.workspaceId))
    .limit(1);
  if (!ws) return { ok: false, error: 'SSO provider workspace not found' };

  // An admin sets this, and an admin makes no owners.
  const role = (['admin', 'agent', 'light_agent', 'collaborator', 'viewer'] as const).find((r) => r === provider.defaultRole) ?? 'agent';

  const [newUser] = await db
    .insert(schema.users)
    .values({
      email: sameAddress(user.email),
      name: user.name || user.email.split('@')[0],
      role,
      status: 'active',
      workspaceId: ws.id,
    })
    .returning();

  return { ok: true, token: await createToken(newUser) };
}
