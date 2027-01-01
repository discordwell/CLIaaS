/**
 * Nobody gets into an existing desk by typing an address of its domain. Before,
 * one request with `anything@company` and a password of one's own choice made
 * a stranger an agent of that company, with all its tickets.
 * Needs Postgres: DATABASE_URL.
 */

import { afterAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { AccountExistsError, signUp } from '@/lib/auth/create-account';

(process.env.DATABASE_URL ? describe : describe.skip)('sign-up makes a desk of one\'s own', () => {
  const db = getDb()!;
  const domain = `firm-${crypto.randomUUID().slice(0, 8)}.example`;
  const made: Array<{ workspaceId: string; tenantId: string }> = [];
  const enter = async (email: string, workspaceName?: string) => {
    const account = await signUp({ email, name: email, passwordHash: 'x', workspaceName });
    made.push(account);
    return account;
  };

  afterAll(async () => {
    const spaces = made.map((m) => m.workspaceId);
    for (const table of [schema.organizations, schema.users]) await db.delete(table).where(inArray(table.workspaceId, spaces));
    await db.delete(schema.workspaces).where(inArray(schema.workspaces.id, spaces));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, made.map((m) => m.tenantId)));
    await getPool()?.end();
  });

  it('keeps a stranger with an address of the same domain out', async () => {
    const owner = await enter(`owner@${domain}`);
    const stranger = await enter(`anything@${domain}`);
    expect(stranger.workspaceId).not.toBe(owner.workspaceId);
    expect(stranger.tenantId).not.toBe(owner.tenantId);
  });

  it('keeps people of a customer\'s company out of the desk that serves them', async () => {
    const desk = await enter(`desk@vendor-${domain}`);
    await db.insert(schema.organizations).values({ workspaceId: desk.workspaceId, name: 'A customer', domains: [`customer-${domain}`] });
    expect((await enter(`buyer@customer-${domain}`)).workspaceId).not.toBe(desk.workspaceId);
  });

  it('takes an address once, and asks for a name when the address gives none', async () => {
    await expect(signUp({ email: `owner@${domain}`, name: 'x', passwordHash: 'x' })).rejects.toThrow(AccountExistsError);
    await expect(signUp({ email: 'somebody@gmail.com', name: 'x', passwordHash: 'x' })).rejects.toThrow(/name is required/);
  });
});
