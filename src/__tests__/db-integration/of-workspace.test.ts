/** What the narrowed database handle does, query by query. Needs Postgres: DATABASE_URL. */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { ofWorkspace } from '@/db/of-workspace';

(process.env.DATABASE_URL ? describe : describe.skip)('the database as one workspace may see it', () => {
  const whole = getDb()!;
  const ours = crypto.randomUUID();
  const theirs = crypto.randomUUID();
  const { tags, tickets, conversations, messages, tenants, workspaces } = schema;
  let tenantId: string;
  const ticket: Record<string, string> = {};

  beforeAll(async () => {
    [{ id: tenantId }] = await whole.insert(tenants).values({ name: `t-${ours}` }).returning({ id: tenants.id });
    for (const id of [ours, theirs]) {
      await whole.insert(workspaces).values({ id, tenantId, name: id });
      await whole.insert(tags).values({ workspaceId: id, name: 'late' });
      [{ id: ticket[id] }] = await whole.insert(tickets).values({ workspaceId: id, subject: id, status: 'open', priority: 'normal' }).returning({ id: tickets.id });
    }
  });
  afterAll(async () => {
    const both = [ours, theirs];
    const talks = (await whole.select({ id: conversations.id }).from(conversations).where(inArray(conversations.ticketId, Object.values(ticket)))).map((c) => c.id);
    if (talks.length) await whole.delete(messages).where(inArray(messages.conversationId, talks));
    await whole.delete(conversations).where(inArray(conversations.ticketId, Object.values(ticket)));
    for (const t of [tickets, tags]) await whole.delete(t).where(inArray(t.workspaceId, both));
    await whole.delete(workspaces).where(inArray(workspaces.id, both));
    await whole.delete(tenants).where(eq(tenants.id, tenantId));
    await getPool()?.end();
  });

  it('reads, changes and deletes only what belongs to it, also when nobody asks for a workspace', async () => {
    const db = ofWorkspace(whole, ours);
    expect((await db.select().from(tags).where(eq(tags.name, 'late'))).map((t) => t.workspaceId)).toEqual([ours]);
    await db.update(tags).set({ name: 'later' });
    await db.update(tickets).set({ subject: 'x' }).where(eq(tickets.id, ticket[theirs]));
    await db.delete(tickets).where(eq(tickets.id, ticket[theirs]));
    await db.transaction(async (tx) => { await tx.delete(tickets).where(eq(tickets.id, ticket[theirs])); });
    expect(await whole.select({ name: tags.name }).from(tags).where(eq(tags.workspaceId, theirs))).toEqual([{ name: 'late' }]);
    expect(await whole.select({ s: tickets.subject }).from(tickets).where(eq(tickets.id, ticket[theirs]))).toEqual([{ s: theirs }]);
  });

  it('moves nothing into or out of another workspace', async () => {
    const db = ofWorkspace(whole, ours);
    await db.update(tags).set({ workspaceId: theirs } as never);
    const [made] = await db.insert(tags).values({ workspaceId: theirs, name: 'new' }).returning();
    expect(made.workspaceId).toBe(ours);
    expect(await whole.select().from(tags).where(eq(tags.workspaceId, theirs))).toHaveLength(1);
    const [known] = await whole.select().from(tags).where(eq(tags.workspaceId, theirs));
    await db.insert(tags).values({ id: known.id, workspaceId: ours, name: 'taken' }).onConflictDoUpdate({ target: tags.id, set: { name: 'taken' } });
    expect((await whole.select().from(tags).where(eq(tags.id, known.id)))[0]).toMatchObject({ name: 'late', workspaceId: theirs });
  });

  it('hangs nothing on a row of another workspace', async () => {
    const db = ofWorkspace(whole, ours);
    await expect(db.insert(conversations).values({ ticketId: ticket[theirs], channelType: 'web', startedAt: new Date(), lastActivityAt: new Date() })).rejects.toThrow();
    await db.insert(conversations).values({ ticketId: ticket[ours], channelType: 'web', startedAt: new Date(), lastActivityAt: new Date() });
  });

  it('finds older rows that do not say whose they are by what they hang on', async () => {
    for (const id of [ours, theirs]) {
      const [talk] = await whole.insert(conversations).values({ ticketId: ticket[id], channelType: 'web', startedAt: new Date(), lastActivityAt: new Date() }).returning();
      await whole.insert(messages).values({ conversationId: talk.id, authorType: 'customer', body: `old ${id}`, visibility: 'public' });
    }
    expect((await ofWorkspace(whole, ours).select({ body: messages.body }).from(messages)).map((m) => m.body)).toEqual([`old ${ours}`]);
  });
});
