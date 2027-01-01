/** Searching in Postgres reads letters the way the browser and the file store do. Run: pnpm test:db */

import { randomUUID } from 'crypto';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getDb, getPool } from '@/db';
import { DbStore } from '@/lib/desk/db-store';
import { Desk } from '@/lib/desk/desk';
import { searchable } from '@/lib/desk/searchable';
import { searchableSql } from '@/lib/desk/searchable-sql';
import { ensureZendeskContext } from '@/lib/zendesk/ingest';

describe.skipIf(!process.env.DATABASE_URL)('search in Postgres', () => {
  afterAll(async () => { await getPool()?.end(); });

  it.each(['Siân O’Hara', 'ZOË WEIẞ', 'Łukasz Sørensen', 'İstanbul ﬁ ™', 'Ærøskøbing Þór', 'E–Mail — `x´', 'e\u0301te\u0301', 'ΟΔΟΣ', '領収書 が', 'مشكلة في الدفع', "can't", '１２ Ａ'])('%s', async (text) => {
    const { rows: [{ found }] } = await getDb()!.execute<{ found: string }>(sql`select ${searchableSql(sql`${text}::text`)} as found`);
    expect(found).toBe(searchable(text));
  });

  it('finds people and words however they are typed', async () => {
    const { workspaceId } = await ensureZendeskContext({ tenant: `search-${randomUUID()}`, workspace: 'w' });
    const desk = new Desk(new DbStore(getDb()!, workspaceId), { me: { kind: 'person', name: 'You' }, sample: true });
    await desk.create({ subject: 'Rückfrage 100%', body: 'I can’t find the Straße', requester: { name: 'Siân O’Hara', email: 'sian@x.example' }, tags: ['größe'] });
    for (const query of ["sian o'hara", 'ruckfrage', "can't strasse", 'grosse', '100%', 'SIAN@X']) expect(await desk.search(query), query).toHaveLength(1);
    for (const query of ['sean', '100_']) expect(await desk.search(query), query).toEqual([]);
  });
});
