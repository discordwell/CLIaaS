/**
 * Mails for one company never get to another one. Before, every mail that was posted to
 * the program landed on the desk of the first company, and anybody could post one.
 * Needs Postgres: DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { signUp } from '@/lib/auth/create-account';
import { POST } from '@/app/api/email/inbound/[key]/route';
import { openWorkspace } from '@/lib/desk/open';
import { openMail } from '@/lib/mail/store';

(process.env.DATABASE_URL ? describe : describe.skip)('mails of two companies', () => {
  const db = getDb()!;
  const run = crypto.randomUUID().slice(0, 8);
  const made: Array<{ workspaceId: string; tenantId: string }> = [];
  const firm = async (name: string) => {
    const account = await signUp({ email: `owner@${name}-${run}.example`, name, passwordHash: 'x', workspaceName: `${name} ${run}` });
    made.push(account);
    return { desk: await openWorkspace(account.workspaceId), key: (await (await openMail(account.workspaceId)).box()).key };
  };
  const post = (key: string, lines: string[], text = 'Hello') => POST(
    new Request(`http://desk.local/api/email/inbound/${key}`, { method: 'POST', headers: { 'content-type': 'message/rfc822' }, body: [...lines, '', text].join('\r\n') }) as never,
    { params: Promise.resolve({ key }) },
  );
  let a: Awaited<ReturnType<typeof firm>>;
  let b: Awaited<ReturnType<typeof firm>>;
  beforeAll(async () => { [a, b] = [await firm('first'), await firm('second')]; });

  afterAll(async () => {
    const spaces = made.map((m) => m.workspaceId);
    for (const table of [schema.mails, schema.mailboxes, schema.fileContents, schema.attachments, schema.messages, schema.conversations, schema.deskEvents, schema.tickets, schema.customers, schema.organizations, schema.users]) {
      await db.delete(table).where(inArray(table.workspaceId, spaces));
    }
    await db.delete(schema.workspaces).where(inArray(schema.workspaces.id, spaces));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, made.map((m) => m.tenantId)));
    await getPool()?.end();
  });

  it('takes nothing without the key of a desk', async () => {
    expect((await post('A'.repeat(32), ['From: ann@shop.internal', 'Subject: Nobody'])).status).toBe(404);
    expect([...await a.desk.rows(), ...await b.desk.rows()].filter((t) => t.subject === 'Nobody')).toEqual([]);
  });

  it('brings a mail to the desk of its key, whatever address stands in it', async () => {
    expect((await post(b.key, ['From: Ann <ann@shop.internal>', 'To: owner@first.example', 'Subject: For the second', 'Message-ID: <1@shop>'])).status).toBe(201);
    expect((await a.desk.rows()).length).toBe(0);
    expect((await b.desk.rows()).map((t) => t.subject)).toEqual(['For the second']);
  });

  it('makes a ticket at each desk of one mail to both', async () => {
    const mail = ['From: Zoe <zoe@shop.internal>', 'Subject: To both', `Message-ID: <both-${run}@shop>`];
    expect([(await post(a.key, mail)).status, (await post(b.key, mail)).status, (await post(a.key, mail)).status]).toEqual([201, 201, 200]);
  });

  it('does not let an answer into a ticket of the other company', async () => {
    const [theirs] = await a.desk.rows();
    const done = await post(b.key, ['From: eve@bad.internal', 'Subject: Re: To both', 'Message-ID: <eve@bad>', `In-Reply-To: <ticket-${theirs.id}.x@first.example>`], 'Let me in');
    expect(done.status).toBe(201);
    expect(JSON.stringify((await a.desk.thread(theirs.id))!.messages)).not.toContain('Let me in');
  });
});
