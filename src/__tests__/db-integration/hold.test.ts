/**
 * An answer that is held for a moment, in Postgres: the same as in files (src/lib/desk/__tests__/hold.test.ts).
 * Requires a running Postgres with DATABASE_URL set.
 * Run: pnpm test:db
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@/db/schema';
import { DbStore } from '@/lib/desk/db-store';
import { Desk } from '@/lib/desk/desk';
import { newId } from '@/lib/desk/plan';
import type { Action, Actor } from '@/lib/desk/types';

const { DATABASE_URL } = process.env;
const claude: Actor = { kind: 'agent', name: 'Claude' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!DATABASE_URL)('an answer that is held for a moment, in Postgres', () => {
  const pool = new Pool({ connectionString: DATABASE_URL });
  const db = drizzle(pool, { schema });
  let workspaceId: string;
  let me: Actor;
  const program = (): Desk => new Desk(new DbStore(db, workspaceId), { me, sample: true });

  beforeAll(async () => {
    const name = `hold-test-${newId()}`;
    const [tenant] = await db.insert(schema.tenants).values({ name }).returning();
    const [workspace] = await db.insert(schema.workspaces).values({ tenantId: tenant.id, name }).returning();
    workspaceId = workspace.id;
    const [user] = await db.insert(schema.users).values({ workspaceId, tenantId: tenant.id, email: `mina-${workspaceId}@example.com`, name: 'Mina', role: 'agent' }).returning();
    me = { kind: 'person', id: user.id, name: 'Mina' };
  });
  afterAll(() => pool.end());

  async function approval(seconds: number): Promise<{ id: string; approve: Extract<Action, { type: 'approve' }>; answers: () => Promise<string[]> }> {
    const { ticket: { id } } = await program().create({ subject: 'Export stops', body: 'It stops.', requester: { email: `jo-${newId()}@example.com` } });
    await program().act(id, { type: 'propose', body: 'Use Export all.', reasons: [], confidence: 0.9, edits: { status: 'solved' } }, claude);
    return {
      id, approve: { type: 'approve', hold: { id: newId(), seconds } },
      answers: async () => (await program().store.thread(id))!.messages.filter((m) => m.from.kind !== 'customer').map((m) => m.body),
    };
  }

  it('goes out once when ten ask for it in the moment when it is due', async () => {
    const { id, approve, answers } = await approval(1);
    const { cursor } = await program().changes(null);
    expect(await program().act(id, approve)).toMatchObject({ ok: true, did: 'hold', ticket: { outgoing: { sets: { status: 'solved' } } } });
    expect((await program().changes(cursor)).rows).toMatchObject([{ id, outgoing: { id: approve.hold!.id } }]);
    expect(await answers()).toEqual([]);
    await sleep(Date.parse((await program().store.thread(id))!.ticket.outgoing!.goesAt) - Date.now());
    await Promise.all(Array.from({ length: 10 }, () => program().act(id, approve)));
    expect(await answers()).toEqual(['Use Export all.']);
    expect(await program().act(id, approve)).toMatchObject({ ok: true, did: 'approve', message: { id: approve.hold!.id, delivery: { via: 'here', ok: true } } });
    const { rows } = await pool.query('select 1 from tickets where workspace_id = $1 and outgoing is not null', [workspaceId]);
    expect(rows).toEqual([]);
  });

  it('can be taken back', async () => {
    const { id, approve, answers } = await approval(1);
    await program().act(id, approve);
    expect(await program().act(id, { type: 'withdraw', id: approve.hold!.id })).toMatchObject({ ok: true, ticket: { outgoing: null, status: 'open' } });
    await sleep(1_200);
    expect(await program().act(id, approve)).toMatchObject({ ok: false, code: 'conflict' });
    expect(await answers()).toEqual([]);
  });
});
