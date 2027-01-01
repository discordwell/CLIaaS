/**
 * An identity provider vouches only for people of the workspace that set it up.
 * Before, the address alone decided: a tenant could let its own provider name
 * somebody of another company and got a session in that company's workspace.
 * Needs Postgres: DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { verifyToken } from '@/lib/auth';
import { createProviderAsync } from '@/lib/auth/sso-config';
import { handleSsoLogin } from '@/lib/auth/sso-session';
import { actingFor } from '@/lib/workspace-in-hand';

(process.env.DATABASE_URL ? describe : describe.skip)('SSO sign-in stays in its workspace', () => {
  const run = crypto.randomUUID().slice(0, 8);
  const victim = `victim-${run}@other.example`;
  const db = getDb()!;
  let mine: string, theirs: string, tenants: string[], provider: string;

  beforeAll(async () => {
    const [a, b] = await db.insert(schema.tenants).values([{ name: `mine-${run}` }, { name: `theirs-${run}` }]).returning();
    tenants = [a.id, b.id];
    const [w1, w2] = await db.insert(schema.workspaces).values([{ tenantId: a.id, name: `mine-${run}` }, { tenantId: b.id, name: `theirs-${run}` }]).returning();
    mine = w1.id;
    theirs = w2.id;
    await db.insert(schema.users).values({ workspaceId: theirs, email: victim, name: 'Victim', role: 'owner' });
    provider = await add({});
  });

  /** A provider that an admin of `mine` sets up. */
  const add = async (more: Partial<Parameters<typeof createProviderAsync>[0]>) =>
    (await actingFor(mine, () => createProviderAsync({ name: 'My own', protocol: 'saml', enabled: true, workspaceId: mine, certificate: 'x', ...more }))).id;

  afterAll(async () => {
    await db.delete(schema.users).where(inArray(schema.users.workspaceId, [mine, theirs]));
    await db.delete(schema.ssoProviders).where(eq(schema.ssoProviders.workspaceId, mine));
    await db.delete(schema.workspaces).where(inArray(schema.workspaces.id, [mine, theirs]));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, tenants));
    await getPool()?.end();
  });

  it('does not open the account of the same address elsewhere', async () => {
    const result = await handleSsoLogin({ email: victim, name: 'Mallory', providerId: provider });
    expect(result.ok).toBe(true);
    const session = result.ok ? await verifyToken(result.token) : null;
    expect(session?.workspaceId).toBe(mine);
    expect(session?.role).toBe('agent');
  });

  it('makes no owners, and nobody at all where new accounts are switched off', async () => {
    const enter = async (email: string, providerId: string) => { const r = await handleSsoLogin({ email, name: 'x', providerId }); return r.ok ? (await verifyToken(r.token))?.role : null; };
    expect(await enter(`a-${run}@mine.example`, await add({ defaultRole: 'owner' }))).toBe('agent');
    expect(await enter(`b-${run}@mine.example`, await add({ defaultRole: 'admin' }))).toBe('admin');
    const closed = await add({ jitEnabled: false });
    expect(await enter(`c-${run}@mine.example`, closed)).toBeNull();
    await db.insert(schema.users).values({ workspaceId: mine, email: `D-${run}@mine.example`, name: 'Invited', role: 'agent', status: 'invited' });
    expect(await enter(`d-${run}@mine.example`, closed)).toBe('agent');
  });

  it('refuses a provider that nobody set up', async () => {
    expect((await handleSsoLogin({ email: victim, name: 'x', providerId: crypto.randomUUID() })).ok).toBe(false);
  });
});
