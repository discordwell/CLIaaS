/**
 * The customer pages of two companies side by side. Before, a visitor saw the
 * articles of the oldest desk in the database, and what they wrote landed there.
 * Needs Postgres: DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'crypto';
import { eq, inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { Visitor } from '@/__tests__/request-scope';
import * as articles from '@/app/api/portal/kb/route';
import * as feedback from '@/app/api/portal/kb/[id]/feedback/route';
import * as byKey from '@/app/api/portal/t/[key]/route';
import * as tickets from '@/app/api/portal/tickets/route';
import * as workspace from '@/app/api/workspace/route';
import { openWorkspace } from '@/lib/desk/open';
import { signUp } from '@/lib/auth/create-account';
import { createToken } from '@/lib/auth';
import { brandAt } from '@/lib/help-brand';
import { sign } from '@/lib/portal/cookie';
import { portalDesk, slugOfDesk } from '@/lib/portal/desk';
import { actingFor } from '@/lib/workspace-in-hand';

vi.mock('next/headers', async () => (await import('@/__tests__/request-scope')).nextHeaders);

(process.env.DATABASE_URL ? describe : describe.skip)('the customer pages', () => {
  const db = getDb()!;
  const run = crypto.randomUUID().slice(0, 8);
  const desks: Array<{ id: string; tenantId: string; slug: string; owner: Visitor; userId: string; name: string }> = [];
  const customer = new Visitor();
  const write = (slug: string, more: Record<string, string> = {}) =>
    customer.call(tickets.POST, { path: `/api/portal/tickets?desk=${slug}`, body: { name: 'Ivo', email: `Ivo-${run}@shop.example`, subject: 'Brake', text: 'It <b>squeaks</b>', ...more }, headers: { 'x-real-ip': run } });

  beforeAll(async () => {
    for (const name of [`A ${run}`, `B ${run}`]) {
      const { user, workspaceId, tenantId } = await signUp({ email: `${name.replace(' ', '-')}@x.example`, name, workspaceName: name, passwordHash: 'x' });
      desks.push({ userId: user.id, name, id: workspaceId, tenantId, slug: await slugOfDesk(workspaceId), owner: new Visitor({ 'cliaas-session': await createToken(user) }) });
      const desk = await openWorkspace(workspaceId);
      for (const visibility of ['public', 'internal', 'draft'] as const) await desk.store.saveArticle({ id: crypto.randomUUID(), title: `${name} ${visibility}`, body: 'x', category: '', visibility });
      await desk.store.saveArticle({ id: crypto.randomUUID(), title: `${name} rules`, body: 'x', category: 'House rules', visibility: 'public' });
    }
  });
  afterAll(async () => {
    const ids = desks.map((d) => d.id);
    const of = await db.select({ id: schema.tickets.id }).from(schema.tickets).where(inArray(schema.tickets.workspaceId, ids));
    if (of.length) await db.delete(schema.csatRatings).where(inArray(schema.csatRatings.ticketId, of.map((t) => t.id)));
    for (const t of [schema.deskEvents, schema.messages, schema.conversations, schema.routingLog, schema.kbArticleFeedback, schema.tickets, schema.customers, schema.kbArticles, schema.users]) await db.delete(t).where(inArray(t.workspaceId, ids));
    await db.delete(schema.workspaces).where(inArray(schema.workspaces.id, ids));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, desks.map((d) => d.tenantId)));
    await getPool()?.end();
  });

  it('show the published articles of their own company, and without a name nobody\'s', async () => {
    const [a] = desks;
    const { json } = await customer.call(articles.GET, { method: 'GET', path: `/api/portal/kb?desk=${a.slug}` });
    expect((json.articles as Array<{ title: string }>).map((x) => x.title)).toEqual([`A ${run} public`]);
    for (const path of ['/api/portal/kb', '/api/portal/kb?desk=nobody-here']) expect((await customer.call(articles.GET, { method: 'GET', path })).status).toBe(404);
    expect(await portalDesk()).toBeNull();
  });

  it('take a message without an account, and lead back to it by a link that opens nothing else', async () => {
    const [a, b] = desks;
    const { status, json } = await write(b.slug);
    expect(status).toBe(201);
    expect((await (await openWorkspace(a.id)).rows())).toHaveLength(0);
    const [row] = await (await openWorkspace(b.id)).rows();
    expect(row).toMatchObject({ subject: 'Brake', requester: { name: 'Ivo', email: `ivo-${run}@shop.example` } });
    const desk = await openWorkspace(b.id);
    await desk.act(row.id, { type: 'note', body: 'He always complains' });
    await desk.act(row.id, { type: 'reply', body: 'Come by.' }, { kind: 'person', id: b.userId, name: b.name });

    const at = (slug: string, key: string = json.key) => ({ path: `/api/portal/t/x?desk=${slug}`, params: { key } });
    const seen = await customer.call(byKey.GET, { method: 'GET', ...at(b.slug) });
    expect((seen.json.messages as Array<{ body: string }>).map((m) => m.body)).toEqual(['It <b>squeaks</b>', 'Come by.']);
    expect(seen.text).not.toContain('complains');
    expect((await customer.call(byKey.GET, { method: 'GET', ...at(a.slug) })).status).toBe(404);
    expect((await customer.call(byKey.GET, { method: 'GET', ...at(b.slug, `${(json.key as string).split('.')[0]}.${'A'.repeat(32)}`) })).status).toBe(404);

    expect((await customer.call(byKey.POST, { ...at(b.slug), body: { rating: 4 } })).json.rating).toBe(4);
    await customer.call(byKey.POST, { ...at(b.slug), body: { message: 'Thanks' } });
    expect((await desk.rows())[0]).toMatchObject({ status: 'open', lastFrom: 'customer' });

    // The company takes another short name: links given out before still open.
    expect((await b.owner.call(workspace.PATCH, { method: 'PATCH', body: { slug: `new-${run}` } })).status).toBe(200);
    expect((await customer.call(byKey.GET, { method: 'GET', ...at(b.slug) })).status).toBe(200);
    expect((await customer.call(byKey.GET, { method: 'GET', ...at(`new-${run}`) })).status).toBe(200);
    expect((await a.owner.call(workspace.PATCH, { method: 'PATCH', body: { slug: b.slug } })).status).toBe(409);
  });

  it('of a brand are those of the company that has the brand, for strangers too', async () => {
    const subdomain = `brand-${run}`;
    const [brand] = await db.insert(schema.brands).values({ workspaceId: desks[1].id, name: 'Brand', subdomain }).returning();
    expect((await actingFor(desks[0].id, () => brandAt(subdomain)))?.workspaceId).toBe(desks[1].id);
    await db.delete(schema.brands).where(eq(schema.brands.id, brand.id));
  });

  it('know a customer only by a cookie this installation has signed', async () => {
    const email = `ivo-${run}@shop.example`;
    const list = (cookie: string) => new Visitor({ 'cliaas-portal-auth': cookie }).call(tickets.GET, { method: 'GET', path: `/api/portal/tickets?desk=${desks[1].slug}` });
    expect((await list(sign(email))).json.total).toBe(1);
    // The key was once a word that stands in the public source.
    const encoded = Buffer.from(email).toString('base64url');
    expect((await list(`${encoded}.${createHmac('sha256', 'dev-portal-secret').update(encoded).digest('hex').slice(0, 32)}`)).status).toBe(401);
  });

  it('do not take a flood, nor what a program fills in', async () => {
    const [a] = desks;
    expect((await write(a.slug, { website: 'http://x.example' })).json.key).toBeUndefined();
    const answers = [];
    for (let i = 0; i < 6; i++) answers.push((await write(a.slug)).status);
    expect(answers).toEqual([201, 201, 201, 201, 201, 429]);
    expect(await (await openWorkspace(a.id)).rows()).toHaveLength(5);
  });

  it('take votes on what customers can read', async () => {
    const library = await (await openWorkspace(desks[0].id)).store.library();
    const vote = (title: string) => { const { id } = library.find((x) => x.title === `A ${run} ${title}`)!; return customer.call(feedback.POST, { path: `/api/portal/kb/x/feedback?desk=${desks[0].slug}`, params: { id }, body: { helpful: true } }); };
    expect([(await vote('public')).status, (await vote('internal')).status, (await vote('draft')).status]).toEqual([200, 404, 404]);
  });
});
