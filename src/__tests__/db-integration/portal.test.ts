/**
 * The customer pages of two companies side by side. Before, a visitor saw the
 * articles of the oldest desk in the database, and what they wrote landed there.
 * Needs Postgres: DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHmac } from 'crypto';
import { NextRequest } from 'next/server';
import { eq, inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { Visitor } from '@/__tests__/request-scope';
import * as articles from '@/app/api/portal/kb/route';
import * as feedback from '@/app/api/portal/kb/[id]/feedback/route';
import * as news from '@/app/api/desk/news/route';
import * as stats from '@/app/api/desk/stats/route';
import * as file from '@/app/api/portal/t/[key]/files/[id]/route';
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
    for (const t of [schema.deskEvents, schema.attachments, schema.fileContents, schema.messages, schema.conversations, schema.routingLog, schema.kbArticleFeedback, schema.tickets, schema.customers, schema.kbArticles, schema.users]) await db.delete(t).where(inArray(t.workspaceId, ids));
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

  it('keep files for whoever has the key of that ticket, and for the team', async () => {
    const [, b] = desks;
    const path = `/api/portal/tickets?desk=${b.slug}`;
    const email = `una-${run}@shop.example`;
    await customer.call(tickets.POST, { path, body: { name: email, email, subject: 'Shade', text: 'Cracked' }, headers: { 'x-real-ip': `files-${run}` } });
    const post = async (route: (r: NextRequest, c: { params: Promise<{ key: string }> }) => Promise<Response>, url: string, fields: Record<string, string>, files: File[], key = '') => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      for (const f of files) form.append('files', f);
      const res = await route(new NextRequest(`http://desk.local${url}`, { method: 'POST', body: form, headers: { 'x-real-ip': `files-${run}` } }), { params: Promise.resolve({ key }) });
      return { status: res.status, json: await res.json() };
    };
    const made = await post(tickets.POST as never, path, { name: 'Una', email, subject: 'Shade again', text: 'See the picture' }, [new File(['<script>1</script>'], '../shade<1>.html', { type: 'text/html' }), new File(['png'], 'shade.png', { type: 'image/png' })]);
    expect(made.status).toBe(201);
    expect((await post(tickets.POST as never, path, { name: 'Una', email, subject: 'x', text: 'x' }, [new File([new Uint8Array(21 * 1024 * 1024)], 'huge.bin')])).status).toBe(413);

    const desk = await openWorkspace(b.id);
    const of = (await desk.rows()).filter((t) => t.requester.email === email);
    expect(of.map((t) => t.requester.name)).toEqual(['Una', 'Una']);
    const seen = await customer.call(byKey.GET, { method: 'GET', path: `/api/portal/t/x?desk=${b.slug}`, params: { key: made.json.key } });
    const [page, picture] = (seen.json.messages as Array<{ files: Array<{ id: string; name: string }> }>)[0].files;
    const open = (id: string, key: string) => customer.call(file.GET, { method: 'GET', path: `/api/portal/t/x/files/x?desk=${b.slug}`, params: { key, id } });
    expect((await open(page.id, made.json.key)).response.headers.get('content-disposition')).toMatch(/^attachment; filename="[^"<>/]+"/);
    expect((await open(picture.id, made.json.key)).response.headers.get('content-type')).toBe('image/png');
    const other = await customer.call(tickets.POST, { path, body: { name: 'Eve', email: `eve-${run}@shop.example`, subject: 'x', text: 'x' }, headers: { 'x-real-ip': `files-${run}` } });
    expect((await open(picture.id, other.json.key)).status).toBe(404);

    // A note and its files are for the team alone.
    const { id } = of.find((t) => t.subject === 'Shade again')!;
    const inNote = crypto.randomUUID();
    await desk.answered(id, 'For us', { id: inNote, at: new Date(), from: { kind: 'person', id: b.userId, name: b.name }, files: [{ name: 'cost.txt', type: 'text/plain', size: 2, bytes: Buffer.from('40') }] }, false);
    const note = (await desk.store.thread(id))!.messages.find((m) => m.id === inNote)!;
    expect((await open(note.attachments![0].url!.split('/').pop()!, made.json.key)).status).toBe(404);

    // What was sent with a rating was kept where nobody looked.
    const rate = (body: object) => customer.call(byKey.POST, { path: `/api/portal/t/x?desk=${b.slug}`, params: { key: made.json.key }, body });
    await rate({ rating: 2 });
    await rate({ rating: 2, comment: 'It took too long' });
    await rate({ rating: 2 });
    expect((await desk.store.thread(id))!.events.filter((e) => e.type === 'rated').map((e) => [e.to, e.why])).toEqual([['2', undefined], ['2', 'It took too long']]);
    const reports = await b.owner.call(stats.GET, { method: 'GET', path: '/api/desk/stats?days=7' });
    expect((reports.json.ratings as { said: unknown[] }).said).toMatchObject([{ who: 'Una', rating: 2, comment: 'It took too long' }]);
    const told = await b.owner.call(news.GET, { method: 'GET' });
    expect(told.json.news).toMatchObject([{ what: 'rated', who: 'Una', why: 'It took too long' }]);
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
