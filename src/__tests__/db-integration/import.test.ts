/** An import into Postgres, and the sample company. Run: pnpm test:db */

import { randomUUID } from 'crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { getDb, getPool } from '@/db';
import { DbStore } from '@/lib/desk/db-store';
import { Desk } from '@/lib/desk/desk';
import { importAgain, importLife } from '@/lib/import/__tests__/life';
import { databaseImporter } from '@/lib/import/write-db';
import { seedWorkspaceWithSampleData } from '@/lib/onboarding/seed-sample-data';
import { ensureZendeskContext } from '@/lib/zendesk/ingest';

const told = vi.hoisted(() => vi.fn());
vi.mock('@/lib/events/dispatcher', () => ({ dispatch: told }));

describe.skipIf(!process.env.DATABASE_URL)('import into Postgres', () => {
  afterAll(async () => { await getPool()?.end(); });

  const desk = async () => {
    const { workspaceId } = await ensureZendeskContext({ tenant: `import-${randomUUID()}`, workspace: 'w' });
    return { workspaceId, db: getDb()!, desk: new Desk(new DbStore(getDb()!, workspaceId), { me: { kind: 'person', name: 'You' }, sample: true, announce: true }) };
  };

  it('comes in once, takes news, keeps work done here and goes out again', async () => {
    const { workspaceId, db, desk: mine } = await desk();
    await importLife(databaseImporter(db, workspaceId), mine);
  }, 60_000);

  it('keeps what was decided, tells nobody, and knows people again', async () => {
    const { workspaceId, db, desk: mine } = await desk();
    await importAgain(databaseImporter(db, workspaceId), mine, told);
    // Whoever worked on a ticket that stays is still in the team; invited, so that an admin can pass them their link.
    const { rows } = await db.execute<{ name: string; status: string }>(sql`select name, status from users where workspace_id = ${workspaceId}`);
    expect(rows).toEqual([{ name: 'Omar Desk', status: 'invited' }]);
  }, 60_000);

  it('brings nothing at all when one record cannot be written', async () => {
    const { workspaceId, db, desk: mine } = await desk();
    const at = '2026-03-02T09:15:00.000Z';
    const ticket = { id: 'zd-1', externalId: '1', source: 'zendesk', subject: 'A', createdAt: at, updatedAt: at };
    const model = { tickets: [ticket, { ...ticket, id: 'zd-2', externalId: '2', createdAt: 'never' }], messages: [], customers: [], team: [], organizations: [], articles: [] };
    await expect(databaseImporter(db, workspaceId).write(model, { from: 'Zendesk', by: 'Test', files: [], problems: [] })).rejects.toThrow();
    expect(await mine.rows()).toEqual([]);
  });

  it('puts the sample company in with its waiting drafts, once, and takes it out without a trace', async () => {
    const { workspaceId, db, desk: mine } = await desk();
    const { tickets } = await seedWorkspaceWithSampleData({ workspaceId });
    const rows = await mine.rows();
    expect(rows).toHaveLength(tickets);
    expect(rows.filter((r) => r.proposal).length).toBeGreaterThan(3);
    expect(rows.every((r) => Date.parse(r.updatedAt) <= Date.now() + 86_400_000)).toBe(true);
    expect(await seedWorkspaceWithSampleData({ workspaceId })).toEqual({ tickets: 0 });

    const importer = databaseImporter(db, workspaceId);
    expect(await importer.undo((await importer.list())[0].name)).toMatchObject({ ok: true });
    for (const table of ['tickets', 'messages', 'customers', 'users', 'organizations', 'tags', 'kb_articles', 'desk_events', 'ai_resolutions', 'external_objects', 'raw_records', 'import_jobs']) {
      const { rows: [{ n }] } = await db.execute<{ n: string }>(sql`select count(*) as n from ${sql.raw(table)} where workspace_id = ${workspaceId}`);
      expect([table, Number(n)]).toEqual([table, 0]);
    }
  }, 60_000);
});
