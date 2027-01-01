/**
 * Accounts on an installation that serves several companies. Each of these was a
 * way in, a way up, or a way out that did not work. Needs Postgres: DATABASE_URL.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray } from 'drizzle-orm';
import * as schema from '@/db/schema';
import { getDb, getPool } from '@/db';
import { Visitor } from '@/__tests__/request-scope';
import * as forgot from '@/app/api/auth/forgot/route';
import * as link from '@/app/api/auth/link/route';
import * as me from '@/app/api/auth/me/route';
import * as password from '@/app/api/auth/me/password/route';
import * as signin from '@/app/api/auth/signin/route';
import * as signup from '@/app/api/auth/signup/route';
import * as invite from '@/app/api/users/invite/route';
import * as user from '@/app/api/users/[id]/route';
import * as userLink from '@/app/api/users/[id]/link/route';
import * as users from '@/app/api/users/route';
import * as keys from '@/app/api/api-keys/route';
import * as desk from '@/app/api/desk/route';
import * as ticketList from '@/app/api/desk/tickets/route';
import * as ticket from '@/app/api/desk/tickets/[ref]/route';
import * as resend from '@/app/api/desk/tickets/[ref]/resend/route';
import * as mailbox from '@/app/api/email/mailbox/route';
import * as workspace from '@/app/api/workspace/route';
import { route } from '@/lib/desk/deliver';
import type { DeskRow } from '@/lib/desk/types';

vi.mock('next/headers', async () => (await import('@/__tests__/request-scope')).nextHeaders);
const mails: Array<{ to: string; text?: string }> = [];
let mail: string | null = null;
vi.mock('@/lib/email/status', () => ({ mailStatus: () => ({ out: mail, from: 'desk@x.example' }) }));
vi.mock('@/lib/email/sender', () => ({ sendEmail: async (m: { to: string }) => { mails.push(m); return { success: true }; } }));

(process.env.DATABASE_URL ? describe : describe.skip)('accounts', () => {
  const db = getDb()!;
  const at = `${crypto.randomUUID().slice(0, 8)}.example`;
  const PASSWORD = 'lantern-oil-9';
  const spaces: string[] = [];

  /** Somebody signs up with a company of their own. */
  async function company(name: string, email: string) {
    const owner = new Visitor();
    const made = await owner.call(signup.POST, { body: { name: 'Mara', email, password: PASSWORD, workspaceName: name } });
    if (made.status === 200) spaces.push(made.json.workspaceId);
    return { owner, ...made };
  }
  async function member(owner: Visitor, role: string, email: string) {
    const invited = await owner.call(invite.POST, { body: { name: role, email, role } });
    const who = new Visitor();
    await who.call(link.POST, { body: { link: invited.json.link, password: PASSWORD, name: role } });
    return { who, id: (invited.json.user as { id: string }).id, status: invited.status, error: invited.json.error };
  }
  const enter = (email: string, word = PASSWORD) => { const who = new Visitor(); return who.call(signin.POST, { body: { email, password: word } }).then((r) => ({ who, ...r })); };
  const seen = async (who: Visitor) => (await who.call(me.GET, { method: 'GET' })).json.user as { role: string; workspaceId: string } | null;

  let a: Visitor;
  let b: Visitor;
  beforeAll(async () => {
    a = (await company('Tidewater Lamps', `Mara@a.${at}`)).owner;
    b = (await company('Birch & Bolt', `owner@b.${at}`)).owner;
  });
  afterAll(async () => {
    for (const t of [schema.deskEvents, schema.messages, schema.conversations, schema.tickets, schema.customers, schema.mailboxes, schema.apiKeys, schema.aiAgentConfigs, schema.users]) await db.delete(t).where(inArray(t.workspaceId, spaces));
    const tenants = (await db.select({ id: schema.workspaces.tenantId }).from(schema.workspaces).where(inArray(schema.workspaces.id, spaces))).map((w) => w.id);
    await db.delete(schema.workspaces).where(inArray(schema.workspaces.id, spaces));
    await db.delete(schema.tenants).where(inArray(schema.tenants.id, tenants));
    await getPool()?.end();
  });

  it('are found however the address is written: phones write the first letter large', async () => {
    for (const email of [`mara@a.${at}`, `MARA@A.${at.toUpperCase()}`, ` Mara@a.${at} `]) expect((await enter(email)).status).toBe(200);
    expect((await company('Second', `MARA@a.${at}`)).status).toBe(409);
    await member(a, 'agent', `Kim@a.${at}`);
    expect((await member(a, 'agent', `kim@A.${at}`).catch(() => ({ status: 409 }))).status).toBe(409);
  });

  it('keep two companies of the same name apart', async () => {
    const [one, two] = [await company('Harbour Bikes', `x@c.${at}`), await company('Harbour Bikes', `y@d.${at}`)];
    const rows = await db.select({ name: schema.workspaces.name, slug: schema.workspaces.slug }).from(schema.workspaces).where(inArray(schema.workspaces.id, [one.json.workspaceId, two.json.workspaceId]));
    expect(rows.map((r) => r.name)).toEqual(['Harbour Bikes', 'Harbour Bikes']);
    expect(new Set(rows.map((r) => r.slug)).size).toBe(2);
  });

  // PATCH wrote its whole body into the row. With it an admin of B moved a teammate, whose password they knew, into A.
  it('cannot be moved to another company or given a password by an admin\'s request', async () => {
    const mole = await member(b, 'agent', `mole@b.${at}`);
    const [{ workspaceId: home }] = await db.select({ workspaceId: schema.users.workspaceId }).from(schema.users).where(eq(schema.users.id, mole.id));
    const done = await b.call(user.PATCH, { method: 'PATCH', params: { id: mole.id }, body: { role: 'admin', workspaceId: spaces[0], tenantId: spaces[0], passwordHash: 'x', email: `new@a.${at}`, sessionVersion: 7 } });
    expect(done.status).toBe(200);
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, mole.id));
    expect(row).toMatchObject({ workspaceId: home, email: `mole@b.${at}`, role: 'admin', sessionVersion: 1 });
    expect(row.passwordHash).not.toBe('x');
  });

  it('belong to one company: the admin of another sees and changes none', async () => {
    const kim = await member(a, 'agent', `ours@a.${at}`);
    expect((await b.call(user.PATCH, { method: 'PATCH', params: { id: kim.id }, body: { role: 'viewer' } })).status).toBe(404);
    expect((await b.call(user.DELETE, { method: 'DELETE', params: { id: kim.id } })).status).toBe(404);
    expect((await b.call(userLink.POST, { params: { id: kim.id } })).status).toBe(404);
    expect((await b.call(users.GET, { method: 'GET' })).text).not.toContain(`@a.${at}`);
  });

  it('lose a right at once, also in a session from before', async () => {
    const { who, id } = await member(a, 'admin', `admin@a.${at}`);
    expect((await who.call(keys.POST, { body: { name: 'One' } })).status).toBe(201);
    await a.call(user.PATCH, { method: 'PATCH', params: { id }, body: { role: 'agent' } });
    expect((await who.call(keys.POST, { body: { name: 'Two' } })).status).toBe(403);
    await a.call(user.PATCH, { method: 'PATCH', params: { id }, body: { role: 'viewer' } });
    expect((await seen(who))?.role).toBe('viewer');
    await a.call(user.DELETE, { method: 'DELETE', params: { id } });
    expect(await seen(who)).toBeNull();
    expect((await who.call(desk.GET, { method: 'GET' })).status).toBe(401);
    expect((await enter(`admin@a.${at}`)).status).toBe(403);
    await a.call(user.PATCH, { method: 'PATCH', params: { id }, body: { status: 'active' } });
    expect((await enter(`admin@a.${at}`)).status).toBe(200);
  });

  it('end every other session when the password changes', async () => {
    const { who: desktop } = await member(a, 'agent', `two@a.${at}`);
    const phone = (await enter(`two@a.${at}`)).who;
    expect((await desktop.call(password.POST, { body: { currentPassword: PASSWORD, newPassword: 'another-one-1' } })).status).toBe(200);
    expect(await seen(phone)).toBeNull();
    expect(await seen(desktop)).not.toBeNull();
    expect((await enter(`two@a.${at}`)).status).toBe(401);
  });

  it('open by a link once, and only the newest link', async () => {
    const { who, id } = await member(a, 'agent', `lost@a.${at}`);
    const first = (await a.call(userLink.POST, { params: { id } })).json.link;
    const second = (await a.call(userLink.POST, { params: { id } })).json.link;
    const use = (l: string) => new Visitor().call(link.POST, { body: { link: l, password: 'found-again-2' } });
    expect((await use(first)).status).toBe(410);
    expect((await use(second)).status).toBe(200);
    expect((await use(second)).status).toBe(410);
    expect(await seen(who)).toBeNull();
    expect((await enter(`lost@a.${at}`, 'found-again-2')).status).toBe(200);
    const late = (await a.call(userLink.POST, { params: { id } })).json.link;
    await db.update(schema.users).set({ linkUntil: new Date(Date.now() - 1000) }).where(eq(schema.users.id, id));
    expect((await use(late)).status).toBe(410);
  });

  it('of the owner are out of an admin\'s reach', async () => {
    const { who: admin } = await member(a, 'admin', `second@a.${at}`);
    const [owner] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, `mara@a.${at}`));
    expect((await admin.call(userLink.POST, { params: { id: owner.id } })).status).toBe(403);
    expect((await admin.call(user.PATCH, { method: 'PATCH', params: { id: owner.id }, body: { status: 'disabled' } })).status).toBe(400);
    expect((await admin.call(user.DELETE, { method: 'DELETE', params: { id: owner.id } })).status).toBe(400);
    expect((await admin.call(invite.POST, { body: { name: 'x', email: `boss@a.${at}`, role: 'owner' } })).status).toBe(400);
  });

  it('of an owner who forgot the password are opened by another owner, and the last owner stays', async () => {
    const { owner, json } = await company('Pin Mill', `first@c.${at}`);
    const first = (json.user as { id: string }).id;
    const change = (who: Visitor, id: string, body: unknown) => who.call(user.PATCH, { method: 'PATCH', params: { id }, body });
    const invited = await owner.call(invite.POST, { body: { name: 'Not yet', email: `later@c.${at}`, role: 'agent' } });
    expect((await change(owner, (invited.json.user as { id: string }).id, { role: 'owner' })).status).toBe(400);
    const admin = await member(owner, 'admin', `admin@c.${at}`);
    expect((await change(admin.who, admin.id, { role: 'owner' })).status).toBe(400);
    const second = await member(owner, 'agent', `second@c.${at}`);
    expect((await change(admin.who, second.id, { role: 'owner' })).status).toBe(400);
    expect((await change(owner, second.id, { role: 'owner' })).status).toBe(200);

    const made = await second.who.call(userLink.POST, { params: { id: first } });
    expect(made.status).toBe(200);
    const back = new Visitor();
    expect((await back.call(link.POST, { body: { link: made.json.link, password: 'a-new-word-7' } })).status).toBe(200);

    // Both at once: one of them stays owner.
    const both = await Promise.all([change(back, second.id, { role: 'admin' }), change(second.who, first, { role: 'admin' })]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    const owners = await db.select({ id: schema.users.id }).from(schema.users).where(and(eq(schema.users.workspaceId, json.workspaceId), eq(schema.users.role, 'owner')));
    expect(owners).toHaveLength(1);
  });

  it('that are shut out write on nothing any more', async () => {
    const { owner } = await company('Kite & Co', `kim@d.${at}`);
    const { who, id } = await member(owner, 'agent', `jo@d.${at}`);
    const { ticket: { id: ref } } = (await owner.call(ticketList.POST, { body: { subject: 'Kite', body: 'Torn', requester: { name: 'Una', email: `una@guest.${at}` } } })).json as unknown as { ticket: DeskRow };
    const claimed = async () => ((await owner.call(ticket.GET, { method: 'GET', params: { ref } })).json as unknown as { ticket: DeskRow }).ticket.claim?.actor.id;
    await who.call(ticket.POST, { params: { ref }, body: { type: 'claim' } });
    expect(await claimed()).toBe(id);
    await owner.call(user.DELETE, { method: 'DELETE', params: { id } });
    expect(await claimed()).toBeUndefined();
  });

  it('tell nobody their hashes', async () => {
    const { text } = await a.call(users.GET, { method: 'GET' });
    expect(text).toContain(`mara@a.${at}`);
    expect(text).not.toMatch(/hash|linkUntil|sessionVersion/i);
  });

  it('of one address in two companies are told apart by the password', async () => {
    const email = `both@e.${at}`;
    await company('Both', email);
    const invited = await b.call(invite.POST, { body: { name: 'Both', email, role: 'agent' } });
    await new Visitor().call(link.POST, { body: { link: invited.json.link, password: 'the-other-desk', name: 'Both' } });
    const [home, work] = [await enter(email), await enter(email, 'the-other-desk')];
    expect((await seen(home.who))?.role).toBe('owner');
    expect((await seen(work.who))?.role).toBe('agent');
  });

  it('give a key that makes no keys, and nobody more rights than an agent has', async () => {
    const made = await a.call(keys.POST, { body: { name: 'Claude Code', scopes: ['*'] } });
    const program = new Visitor({}, { authorization: `Bearer ${made.json.rawKey}` });
    expect((await program.call(desk.GET, { method: 'GET' })).status).toBe(200);
    for (const [route, call] of [
      [keys.POST, { body: { name: 'Another' } }], [keys.GET, { method: 'GET' }], [users.GET, { method: 'GET' }], [invite.POST, { body: { name: 'x', email: `x@a.${at}` } }],
    ] as const) expect((await program.call(route, call)).status).toBe(403);
  });

  it('without the rights of an admin have nothing to do with the mailbox, and a key does not send a mail again', async () => {
    const { who: agent } = await member(a, 'agent', `post@a.${at}`);
    const made = await a.call(keys.POST, { body: { name: 'Claude Code' } });
    const program = new Visitor({}, { authorization: `Bearer ${made.json.rawKey}` });
    for (const who of [agent, program]) for (const [route, method] of [[mailbox.GET, 'GET'], [mailbox.POST, 'POST'], [mailbox.PATCH, 'PATCH'], [mailbox.DELETE, 'DELETE']] as const) {
      expect((await who.call(route, { method, body: {} })).status).toBe(403);
    }
    expect((await program.call(resend.POST, { params: { ref: '1' }, body: { messageId: crypto.randomUUID() } })).status).toBe(403);
    expect((await agent.call(resend.POST, { params: { ref: '1' }, body: { messageId: crypto.randomUUID() } })).status).toBe(404);
  });

  // The keys of a connected helpdesk stand in the environment. B imported tickets with the numbers of A's helpdesk, and B's answers went there.
  it('of a second company do not reach the helpdesk that is connected to the first', async () => {
    vi.stubEnv('ZENDESK_SUBDOMAIN', 'x').stubEnv('ZENDESK_EMAIL', 'x@x.example').stubEnv('ZENDESK_TOKEN', 'x');
    const ticket = { source: 'zendesk', number: '1', requester: { name: 'x' } } as unknown as DeskRow;
    const way = async (workspaceId: string) => (await route(ticket, { sample: false, workspaceId })).via;
    expect([await way(spaces[0]), await way(spaces[1])]).toEqual(['here', 'here']); // several desks, and nobody said whose it is
    const [{ slug }] = await db.select({ slug: schema.workspaces.slug }).from(schema.workspaces).where(eq(schema.workspaces.id, spaces[0]));
    vi.stubEnv('CLIAAS_WORKSPACE', slug!);
    expect([await way(spaces[0]), await way(spaces[1])]).toEqual(['helpdesk', 'here']);
    // Taking the other's short name as one's own name does not help.
    await b.call(workspace.PATCH, { method: 'PATCH', body: { name: slug } });
    expect([await way(spaces[0]), await way(spaces[1])]).toEqual(['helpdesk', 'here']);
    vi.unstubAllEnvs();
  });

  it('with a forgotten password get a mail that leads to the address the admins use, whatever the request claims', async () => {
    const ask = (email: string) => new Visitor().call(forgot.POST, { body: { email }, headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } });
    expect((await ask(`mara@a.${at}`)).status).toBe(503);
    mail = 'SMTP';
    const [known, unknown] = [await ask(`MARA@a.${at}`), await ask(`nobody@a.${at}`)];
    expect([known.status, known.text]).toEqual([unknown.status, unknown.text]);
    await vi.waitFor(() => expect(mails).toHaveLength(1));
    mail = null;
    expect(mails[0].to).toBe(`mara@a.${at}`);
    expect(mails[0].text).toContain('http://desk.local/sign-in/new?link=');
    expect(mails[0].text).not.toContain('evil');
  });
});
