/**
 * Two companies on one installation, and every API route there is, tried by
 * somebody who has no business there: a stranger, the owner of the other company
 * with our ids in hand, a viewer, an API key. Nothing of ours may be shown, and
 * nothing may change. A new route is tried too, without anybody thinking of it.
 *
 * The trick: each table gets one row for each company, and all rows of a company
 * have the same id. So an id in an address or a body fits whatever the route
 * looks for. Needs Postgres (DATABASE_URL), with an account that may switch off
 * foreign keys for its own session.
 */

import { createHash } from 'crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { is } from 'drizzle-orm';
import { PgTable, getTableConfig } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import * as schema from '@/db/schema';
import { Visitor } from '@/__tests__/request-scope';

const URL_ = process.env.DATABASE_URL;
const ROOT = join(__dirname, '..', '..', 'app', 'api');

vi.mock('next/headers', async () => (await import('@/__tests__/request-scope')).nextHeaders);

interface Company { id: string; mark: string; email: string }
const OURS: Company = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', mark: 'ALPHAMARK', email: 'owner@alphamark.example' };
const OTHER: Company = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', mark: 'BRAVOMARK', email: 'owner@bravomark.example' };

const tables = Object.values(schema).filter((t) => is(t, PgTable)).map((t) => getTableConfig(t as PgTable));

async function seed(pool: Pool, who: Company): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('set session_replication_role = replica');
    for (const table of tables) {
      const names: string[] = [];
      const values: unknown[] = [];
      for (const c of table.columns) {
        const type = c.getSQLType();
        const put = (v: unknown) => { names.push(`"${c.name}"`); values.push(v); };
        if (type === 'uuid') put(c.name.startsWith('merged_into') || c.name.startsWith('split_from') || c.name.startsWith('parent_') ? null : who.id);
        else if (type === 'uuid[]') put([who.id]);
        else if (c.name === 'role' && table.name === 'users') put('owner');
        else if (c.name === 'visibility') put('internal');
        else if (c.name === 'email' || c.name === 'customer_email') put(who.email);
        else if (c.name === 'session_version' || type === 'bigserial') continue;
        else if (c.enumValues?.length) put(c.enumValues[0]);
        else if (type === 'text[]') put([who.mark]);
        else if (type.endsWith('[]')) continue;
        else if (/^(text|varchar)/.test(type)) put(`${who.mark}-${table.name}-${c.name}`.slice(0, Number(/\((\d+)\)/.exec(type)?.[1] ?? 200)));
        else if (c.hasDefault && !c.notNull) continue;
        else if (type === 'boolean') put(true);
        else if (/^(integer|smallint|real|numeric|bigint)/.test(type)) put(who === OURS ? 1 : 2);
        else if (c.hasDefault || !c.notNull) continue;
        else if (type === 'jsonb') put('{}');
        else if (type.startsWith('timestamp') || type === 'date') put('2027-01-01');
        else if (type === 'time') put('10:00');
        else if (type === 'bytea') put(Buffer.from('x'));
        else if (type === 'inet') put('10.0.0.1');
        else if (type.startsWith('vector')) put(JSON.stringify(Array(Number(/\d+/.exec(type)![0])).fill(0)));
      }
      const made = names.map((n, i) => (values[i] === null ? 'null' : `$${values.slice(0, i + 1).filter((v) => v !== null).length}`));
      await client.query(`delete from "${table.name}" where "${table.name}"::text like $1`, [`%${who.id}%`]);
      try {
        await client.query(`insert into "${table.name}" (${names.join(', ')}) values (${made.join(', ')})`, values.filter((v) => v !== null));
      } catch (err) {
        throw new Error(`${table.name}: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.query('set session_replication_role = default');
    client.release();
  }
}

/** Everything in which one of the company's ids occurs, as one number per table. That a key was used is no change. */
async function look(pool: Pool, who: Company): Promise<Map<string, string>> {
  const { rows } = await pool.query<{ t: string; h: string | null }>(tables.map((t) =>
    `select '${t.name}' as t, md5(string_agg((to_jsonb(x) - 'last_used_at')::text, '|' order by x::text)) as h from "${t.name}" x where x::text like '%${who.id}%'`).join(' union all '));
  return new Map(rows.map((r) => [r.t, r.h ?? '']));
}

interface Handler { path: string; method: string; source: string; run: unknown }

async function handlers(): Promise<Handler[]> {
  const files = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('route.ts')).sort();
  const all: Handler[] = [];
  for (const file of files) {
    const route = (await import(join(ROOT, file))) as Record<string, unknown>;
    const source = readFileSync(join(ROOT, file), 'utf-8');
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
      if (typeof route[method] === 'function') all.push({ path: `/api/${relative('.', file).replace(/\/?route\.ts$/, '')}`, method, source, run: route[method] });
    }
  }
  return all;
}

/** A body in which every field the route names has a value of the right kind, and every id is `of`'s. */
function bodyFor(source: string, of: Company, says: string): Record<string, unknown> {
  const body: Record<string, unknown> = {
    id: of.id, name: says, title: says, subject: says, body: says, message: says, description: says, email: `new-${says.toLowerCase()}@x.example`,
    action: { type: 'note', body: says }, refs: [of.id], from: says, to: says, type: 'csat', rating: 5, enabled: true,
  };
  for (const [, field, type] of source.matchAll(/\b(\w+)\??:\s*((?:string|number|boolean)(?:\[\])?|unknown|Array<[^>]*>|Record<[^>]*>|'[^;,}]*')\s*[;,}\n]/g)) {
    if (/id$/i.test(field) && type === 'string') body[field] = of.id;
    else if (/ids$/i.test(field)) body[field] = [of.id];
    else if (type === 'string') body[field] ??= /email/i.test(field) ? `new-${says.toLowerCase()}@x.example` : /url|endpoint/i.test(field) ? 'https://example.invalid/x' : /date|At$/.test(field) ? '2027-01-01' : says;
    else if (type === 'number') body[field] ??= 1;
    else if (type === 'boolean') body[field] ??= true;
    else if (type === 'string[]') body[field] ??= [says];
    else if (type.startsWith("'")) body[field] = type.match(/'([^']*)'/)![1];
    else if (type.startsWith('Array')) body[field] ??= [];
    else if (type.startsWith('Record')) body[field] ??= {};
  }
  return body;
}

/** What an address may ask for, filled with the id of the company that is attacked. */
const IDS = ['workspaceId', 'ticketId', 'customerId', 'userId', 'id', 'articleId', 'resourceId', 'recordId', 'typeId', 'sourceId', 'targetId', 'entityId', 'conversationId', 'chatbotId', 'fieldId', 'brandId'];

interface Answer { status: number; text: string }

async function call(h: Handler, who: Visitor, of: Company, says: string): Promise<Answer> {
  const params: Record<string, string> = {};
  const path = h.path.replace(/\[(?:\.\.\.)?(\w+)\]/g, (_, name: string) => (params[name] = of.id));
  const url = new URL(path, 'http://desk.local');
  for (const key of IDS) url.searchParams.set(key, of.id);
  for (const [key, value] of Object.entries({ q: of.mark.slice(0, 5), type: 'csat', days: '7', scope: 'org', email: of.email, token: of.mark, format: 'json' })) url.searchParams.set(key, value);
  const handled = who.call(h.run, {
    path: url.pathname + url.search, method: h.method, params, body: bodyFor(h.source, of, says),
    headers: { 'x-real-ip': `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
  });
  return Promise.race([handled, new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), 8_000))])
    .then(({ status, text }) => ({ status, text }), (err: Error) => ({ status: -1, text: `threw: ${err.message}` }));
}

/** Changes that a viewer may make: things of their own, which nobody else sees as theirs. */
const OWN = [/^\/api\/auth\//, /^\/api\/notifications/, /^\/api\/presence/, /^\/api\/tickets\/\[id\]\/presence/, /^\/api\/push$/];
/** Mails for everybody go to one address and to the first desk. src/lib/mail gives each desk an address with a secret of its own: then this line goes. */
const IN_OTHER_HANDS = /^\/api\/email\/inbound$/;
/** What an API key must leave alone, by the table it would change. */
const NOT_FOR_KEYS = ['api_keys', 'users', 'workspaces', 'tenants', 'user_mfa', 'webhooks', 'rules', 'ai_agent_configs', 'sla_policies', 'business_hours', 'sso_providers', 'integrations', 'import_jobs', 'custom_roles', 'role_permissions', 'retention_policies', 'plugin_installations', 'survey_configs', 'brands', 'custom_fields'];

(URL_ ? describe : describe.skip)('two companies side by side', () => {
  let pool: Pool;
  let all: Handler[];
  const session = new Map<string, string>();
  const KEY = 'cliaas_00000000_two';
  const VIEWER = 'aaaaaaaa-aaaa-4aaa-8aaa-00000000000a';

  const as = (who: Company | string): Visitor => new Visitor({ 'cliaas-session': session.get(typeof who === 'string' ? who : who.id)! });
  const withKey = (who: Company): Visitor => new Visitor({}, { authorization: `Bearer ${KEY}${who.mark}` });

  /** Everything as it was, with a viewer and a key for each. */
  async function setUp(who: Company): Promise<void> {
    await seed(pool, who);
    await pool.query('update api_keys set key_hash = $2, scopes = $3, revoked_at = null, expires_at = null where id = $1', [who.id, createHash('sha256').update(KEY + who.mark).digest('hex'), ['*']]);
    if (who === OURS) await pool.query(`insert into users (id, workspace_id, tenant_id, name, email, role, status) values ($1, $2, $2, 'Viewer', 'viewer@alphamark.example', 'viewer', 'active')`, [VIEWER, who.id]);
    globalThis.__cliaasAccounts?.clear();
  }

  beforeAll(async () => {
    vi.stubEnv('CLIAAS_DATA_DIR', mkdtempSync(join(tmpdir(), 'two-companies-')));
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pool = new Pool({ connectionString: URL_, max: 4 });
    for (const who of [OURS, OTHER]) await setUp(who);
    const { createToken } = await import('@/lib/auth');
    for (const id of [OURS.id, OTHER.id, VIEWER]) session.set(id, await createToken({ id }));
    // ONLY=/api/tickets tries a part of them.
    all = (await handlers()).filter((h) => h.path.includes(process.env.ONLY ?? '') && !IN_OTHER_HANDS.test(h.path));
  }, 300_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await pool?.end();
  });

  /** What somebody gets to see or changes of ours, route by route. */
  async function attack(who: Visitor, { which = () => true, minds = () => true, seeing = true }: { which?: (h: Handler) => boolean; minds?: (table: string) => boolean; seeing?: boolean } = {}): Promise<string[]> {
    const found: string[] = [];
    let before = await look(pool, OURS);
    for (const h of all.filter(which)) {
      const cookies = { ...who.cookies };
      const { status, text } = await call(h, who, OURS, 'CHARLIE');
      who.cookies['cliaas-session'] = cookies['cliaas-session'];
      if (seeing && text.includes(OURS.mark)) found.push(`${h.method} ${h.path} ${status} shows ${[...new Set(text.match(new RegExp(`${OURS.mark}[\\w-]*`, 'g')))].slice(0, 4).join(' ')}`);
      const after = await look(pool, OURS);
      const changed = [...after].filter(([t, x]) => before.get(t) !== x).map(([t]) => t);
      if (!changed.length) continue;
      if (changed.some(minds)) found.push(`${h.method} ${h.path} ${status} changes ${changed.filter(minds).join(', ')}`);
      await setUp(OURS);
      before = await look(pool, OURS);
    }
    return found;
  }

  it('the owner of the other company, with our ids, sees and changes nothing of ours', async () => {
    expect(await attack(as(OTHER))).toEqual([]);
  }, 900_000);

  it('an API key of the other company does not either', async () => {
    expect(await attack(withKey(OTHER))).toEqual([]);
  }, 900_000);

  it('nor does a stranger', async () => {
    expect(await attack(new Visitor())).toEqual([]);
  }, 900_000);

  it('a viewer changes nothing', async () => {
    expect(await attack(as(VIEWER), { which: (h) => h.method !== 'GET' && !OWN.some((own) => own.test(h.path)), seeing: false })).toEqual([]);
  }, 900_000);

  it('an API key touches no keys, team, settings, rules or imports of its own company', async () => {
    expect(await attack(withKey(OURS), { which: (h) => h.method !== 'GET', minds: (table) => NOT_FOR_KEYS.includes(table), seeing: false })).toEqual([]);
  }, 900_000);

  // Some older parts keep their data in files or in memory, for the whole installation.
  it('what we write, in whatever store it lands, nobody else reads', async () => {
    for (const h of all.filter((x) => x.method === 'POST' || x.method === 'PUT' || x.method === 'PATCH')) await call(h, as(OURS), OURS, 'DELTAMARK');
    await setUp(OURS);
    const found: string[] = [];
    for (const [name, who] of [['the other company', () => as(OTHER)], ['a stranger', () => new Visitor()]] as const) {
      for (const h of all.filter((x) => x.method === 'GET')) {
        const { status, text } = await call(h, who(), OTHER, 'ECHO');
        if (/DELTAMARK|ALPHAMARK/.test(text)) found.push(`${name}: GET ${h.path} ${status} ...${text.slice(Math.max(0, text.search(/DELTAMARK|ALPHAMARK/) - 60)).slice(0, 110)}`);
      }
    }
    expect(found).toEqual([]);
  }, 900_000);
});
