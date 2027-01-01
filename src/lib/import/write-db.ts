/**
 * An import into Postgres: one transaction, whole batches at a time, all or nothing.
 *
 * `external_objects` knows which row a record became and which import made it; `raw_records` keeps the record as it
 * came, to see later what is new in the next export. Rows are written directly: nothing here wakes a rule, a
 * webhook, a mail or an agent.
 */

import { sql } from 'drizzle-orm';
import type { AppDb } from '@/db';
import { channelTypeEnum, providerEnum } from '@/db/schema';
import { SAMPLE_COMPANY } from '../desk/sample-id';
import { newId } from '../desk/plan';
import type { DeskEvent, EventType } from '../desk/types';
import { articleMark, builtOn, closedQuietly, compare, IMPORT_ACTOR, importName, isImportName, messageMark, nothingKnown, sameTags, WORKED, type About, type Changed, type Importer, type Known, type WorkedField } from './merge';
import { countsOf, emptyModel, type Article, type Decisions, type ImportModel, type ImportRecord, type Person, type Ticket, type UndoResult } from './types';

export type Tx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
type Row = Record<string, unknown>;

const BATCH_ROWS = 2_000;
const BATCH_SIZE = 4_000_000;

function* batches(rows: Row[]): Generator<string> {
  let part: string[] = [];
  let size = 0;
  for (const row of rows) {
    const text = JSON.stringify(row);
    part.push(text);
    size += text.length;
    if (part.length < BATCH_ROWS && size < BATCH_SIZE) continue;
    yield `[${part.join(',')}]`;
    [part, size] = [[], 0];
  }
  if (part.length) yield `[${part.join(',')}]`;
}

const names = (columns: string[], before = '') => sql.raw(columns.map((c) => `${before}"${c}"`).join(', '));

/** Rows as JSON; Postgres turns them into the types of the table's own columns. */
export async function insertRows(tx: Tx, table: string, rows: Row[], conflict = ''): Promise<void> {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]);
  for (const batch of batches(rows)) {
    await tx.execute(sql`insert into ${sql.raw(table)} (${names(columns)}) select ${names(columns)} from json_populate_recordset(null::${sql.raw(table)}, ${batch}::json) ${sql.raw(conflict)}`);
  }
}

export async function updateRows(tx: Tx, table: string, rows: Row[]): Promise<void> {
  if (!rows.length) return;
  const columns = Object.keys(rows[0]).filter((c) => c !== 'id');
  for (const batch of batches(rows)) {
    await tx.execute(sql`update ${sql.raw(table)} t set ${sql.raw(columns.map((c) => `"${c}" = x."${c}"`).join(', '))} from json_populate_recordset(null::${sql.raw(table)}, ${batch}::json) x where t.id = x.id`);
  }
}

/** Runs a query once per batch of values, given as the JSON list `$list`. */
async function lookUp<T extends Row>(tx: Tx, values: unknown[], query: (list: string) => ReturnType<typeof sql>): Promise<T[]> {
  const found: T[] = [];
  for (let i = 0; i < values.length; i += 5_000) found.push(...((await tx.execute(query(JSON.stringify(values.slice(i, i + 5_000))))).rows as T[]));
  return found;
}
const inList = (list: string) => sql`(select value from json_array_elements_text(${list}::json))`;
const idList = (list: string) => sql`(select value::uuid from json_array_elements_text(${list}::json))`;

type Kind = 'organization' | 'customer' | 'user' | 'ticket' | 'message' | 'tag' | 'kb_article';
interface Mapping extends Row { type: Kind; external: string; integration: string; id: string; checksum: string | null }
/** Marks a mapping to somebody who was here before the import. */
const LINKED = 'linked';

/** What an import overwrote. */
interface Before {
  rows: Record<string, Row[]>;
  /** Tags of the changed tickets. */
  tags: Array<{ ticket_id: string; tag_id: string }>;
  tagged: string[];
  raw: Array<{ integration_id: string; object_type: string; external_id: string; payload: unknown }>;
  checksums: Array<{ integration_id: string; object_type: string; external_id: string; checksum: string | null }>;
}

export interface Written {
  added: number;
  updated: number;
  unchanged: number;
  /** What it really brought. */
  brought: ImportModel;
  /** Model id of every ticket and person to its row. */
  ids: Map<string, string>;
}

const lastChanges = (tickets: ReturnType<typeof sql>) => sql<{ ticket: string; type: EventType; at: string }>`select ticket_id as ticket, type, to_char(max(at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from desk_events
  where ticket_id in ${tickets} and actor->>'name' <> ${IMPORT_ACTOR.name} and type not in ('claim', 'release') group by 1, 2`;

/**
 * Writes the model. With a job it can be taken out again, and what somebody changed here stays as it is. A sync that
 * runs every few minutes needs none: there both sides hear of each other, and the later change counts.
 */
export async function writeModel(tx: Tx, workspaceId: string, model: ImportModel, options: { from: string; job?: string; decided?: Decisions['statuses'] }): Promise<Written & { before: Before }> {
  const { from, job = null } = options;
  const now = new Date().toISOString();
  // One import at a time, and no new ticket takes a number in between.
  await tx.execute(sql`select 1 from workspaces where id = ${workspaceId} for update`);

  const providerOf = (source: string | null): string => ((providerEnum.enumValues as readonly string[]).includes(source ?? '') ? source! : 'file');
  const integrations = new Map<string, string>();
  const everything = [...model.tickets, ...model.customers, ...model.team, ...model.organizations, ...model.articles];
  for (const provider of new Set(everything.map((r) => providerOf(r.source)))) {
    const { rows } = await tx.execute<{ id: string }>(sql`insert into integrations (workspace_id, provider, status) values (${workspaceId}, ${provider}, ${job ? 'planned' : 'active'})
      on conflict (workspace_id, provider) do update set updated_at = now() returning id`);
    integrations.set(provider, rows[0].id);
  }
  const integration = (source: string | null): string => integrations.get(providerOf(source))!;
  const all = [...integrations.values()];
  if (all.length) await tx.execute(sql`update external_objects set workspace_id = ${workspaceId} where workspace_id is null and integration_id in ${idList(JSON.stringify(all))}`);
  /** Ids of spreadsheets are only unique together with the spreadsheet. */
  const external = (r: { id: string; externalId: string; source: string | null }): string => (r.source && providerOf(r.source) !== 'file' ? r.externalId : r.id);
  const sourceOf = new Map(model.tickets.map((t) => [t.id, t.source]));

  // What is here already?
  const known = new Map<string, Mapping>();
  const keyOf = (integrationId: string, type: Kind, ext: string): string => `${integrationId} ${type} ${ext}`;
  const asCustomers = new Set(model.tickets.map((t) => t.requester));
  const customers = [...model.customers, ...model.team.filter((p) => asCustomers.has(p.id))];
  const sought: Array<[string, Kind, string]> = [
    ...model.organizations.map((o): [string, Kind, string] => [integration(o.source), 'organization', external(o)]),
    ...customers.map((p): [string, Kind, string] => [integration(p.source), 'customer', external(p)]),
    ...model.team.map((p): [string, Kind, string] => [integration(p.source), 'user', external(p)]),
    ...model.articles.map((a): [string, Kind, string] => [integration(a.source), 'kb_article', external(a)]),
    ...model.tickets.map((t): [string, Kind, string] => [integration(t.source), 'ticket', external(t)]),
    ...model.messages.map((m): [string, Kind, string] => [integration(sourceOf.get(m.ticketId) ?? null), 'message', m.id]),
  ];
  for (const m of await lookUp<Mapping>(tx, sought, (list) => sql`select e.integration_id as integration, e.object_type as type, e.external_id as external, e.internal_id as id, e.checksum
      from json_array_elements(${list}::json) s join external_objects e on e.integration_id = (s->>0)::uuid and e.object_type = s->>1 and e.external_id = s->>2`)) known.set(keyOf(m.integration, m.type, m.external), m);
  const find = (type: Kind, source: string | null, ext: string) => known.get(keyOf(integration(source), type, ext));

  const last = new Map<string, unknown>();
  for (const r of await lookUp<{ key: string; payload: unknown }>(tx, sought.filter(([, type]) => type !== 'message'), (list) => sql`select r.integration_id || ' ' || r.object_type || ' ' || r.external_id as key, r.payload
      from json_array_elements(${list}::json) s join raw_records r on r.integration_id = (s->>0)::uuid and r.object_type = s->>1 and r.external_id = s->>2`)) last.set(r.key, r.payload);

  const ids = new Map<string, string>();
  const mappings: Row[] = [];
  const raw: Row[] = [];
  const before: Before = { rows: {}, tags: [], tagged: [], raw: [], checksums: [] };
  const map = (type: Kind, source: string | null, ext: string, id: string, checksum: string | null = null): void => {
    mappings.push({ id: newId(), integration_id: integration(source), workspace_id: workspaceId, object_type: type, external_id: ext, internal_id: id, checksum, import_job_id: job, last_seen_at: now });
  };
  const keep = (type: Kind, source: string | null, ext: string, payload: unknown): void => {
    const integrationId = integration(source);
    const old = last.get(keyOf(integrationId, type, ext));
    if (old !== undefined) before.raw.push({ integration_id: integrationId, object_type: type, external_id: ext, payload: old });
    raw.push({ id: newId(), integration_id: integrationId, workspace_id: workspaceId, object_type: type, external_id: ext, payload, received_at: now });
  };
  /** News against the last import, field by field; null when there are none. */
  const news = <T extends object>(type: Kind, r: T & { id: string; externalId: string; source: string | null }): T | null => {
    const old = last.get(keyOf(integration(r.source), type, external(r))) as Row | undefined;
    if (old && Object.entries(r).every(([k, v]) => v === undefined || JSON.stringify(old[k]) === JSON.stringify(v))) return null;
    return { ...(old ?? {}), ...r };
  };
  const brought = emptyModel();

  // Organizations: one per name and workspace.
  const byName = new Map((await lookUp<{ id: string; name: string }>(tx, model.organizations.map((o) => o.name), (list) => sql`select id, name from organizations where workspace_id = ${workspaceId} and name in ${inList(list)}`)).map((o) => [o.name, o.id]));
  const newOrgs: Row[] = [];
  const movedOrgs: Row[] = [];
  for (const o of model.organizations) {
    const mapping = find('organization', o.source, external(o));
    if (mapping) {
      ids.set(o.id, mapping.id);
      if (!news('organization', o)) continue;
      if (last.has(keyOf(mapping.integration, 'organization', external(o))) && !byName.has(o.name)) movedOrgs.push({ id: mapping.id, name: o.name });
    } else {
      const here = byName.get(o.name);
      const id = here ?? newId();
      ids.set(o.id, id);
      byName.set(o.name, id);
      if (!here) newOrgs.push({ id, workspace_id: workspaceId, name: o.name, domains: o.domains ?? [], created_at: now, updated_at: now });
      map('organization', o.source, external(o), id, here ? LINKED : null);
    }
    keep('organization', o.source, external(o), o);
    brought.organizations.push(o);
  }
  await insertRows(tx, 'organizations', newOrgs);

  // People: known by the helpdesk's id, otherwise by mail address.
  const people = async (kind: 'customer' | 'user', list: Person[]): Promise<void> => {
    const table = kind === 'user' ? 'users' : 'customers';
    const mine = new Map<string, string>();
    const addresses = list.flatMap((p) => (p.email && !find(kind, p.source, external(p)) ? [p.email] : []));
    for (const p of await lookUp<{ id: string; email: string }>(tx, addresses, (l) => sql`select id, lower(email) as email from ${sql.raw(table)} where workspace_id = ${workspaceId} and lower(email) in ${inList(l)} order by created_at desc`)) mine.set(p.email, p.id);
    if (kind === 'user') {
      // A spreadsheet knows teammates by name only.
      const called = list.filter((p) => !p.email && p.externalId === p.name).map((p) => p.name);
      for (const p of await lookUp<{ id: string; name: string }>(tx, called, (l) => sql`select id, name from users where workspace_id = ${workspaceId} and name in ${inList(l)}`)) mine.set(p.name, p.id);
    }
    const added: Row[] = [];
    const changed: Array<{ id: string; p: Person }> = [];
    for (const p of list) {
      const mapping = find(kind, p.source, external(p));
      const slot = kind === 'user' ? `user ${p.id}` : p.id;
      if (mapping) {
        ids.set(slot, mapping.id);
        if (!news(kind, p)) continue;
        if (mapping.checksum !== LINKED) changed.push({ id: mapping.id, p });
      } else {
        const key = p.email ?? (kind === 'user' ? p.name : '');
        const here = key ? mine.get(key) : undefined;
        const id = here ?? newId();
        ids.set(slot, id);
        if (key) mine.set(key, id);
        if (!here) {
          const email = p.email && p.email.length <= 320 ? p.email : null;
          added.push(kind === 'user'
            // Invited: they have tickets from the first moment, and come in with the link an admin passes on (Settings > Team).
            ? { id, workspace_id: workspaceId, name: p.name, email, role: 'agent', status: 'invited', created_at: now, updated_at: now }
            : { id, workspace_id: workspaceId, external_ref: external(p), name: p.name, email, phone: p.phone ?? null, plan: p.plan ?? null, org_id: (p.orgId && ids.get(p.orgId)) ?? null, created_at: now, updated_at: now });
        }
        map(kind, p.source, external(p), id, here ? LINKED : null);
      }
      keep(kind, p.source, external(p), p);
      brought[kind === 'user' ? 'team' : 'customers'].push(p);
    }
    await insertRows(tx, table, added);
    const old = await lookUp<Row & { id: string }>(tx, changed.map((c) => c.id), (l) => (kind === 'user'
      ? sql`select id, name, email from users where id in ${idList(l)}` : sql`select id, name, email, phone, plan, org_id from customers where id in ${idList(l)}`));
    before.rows[table] = old;
    const was = new Map(old.map((o) => [o.id, o]));
    await updateRows(tx, table, changed.filter((c) => was.has(c.id)).map(({ id, p }) => {
      const o = was.get(id)!;
      return kind === 'user' ? { id, name: p.name, email: o.email ?? p.email ?? null }
        : { id, name: p.name, email: p.email ?? o.email, phone: p.phone ?? o.phone, plan: p.plan ?? o.plan, org_id: (p.orgId && ids.get(p.orgId)) ?? o.org_id };
    }));
  };
  await people('user', model.team);
  await people('customer', customers);
  before.rows.organizations = await lookUp(tx, movedOrgs.map((o) => o.id), (l) => sql`select id, name from organizations where id in ${idList(l)}`);
  await updateRows(tx, 'organizations', movedOrgs);

  const userId = (id?: string | null): string | null => (id ? ids.get(`user ${id}`) ?? null : null);
  const customerId = (id?: string | null): string | null => (id ? ids.get(id) ?? null : null);
  const person = new Map([...model.team, ...model.customers].map((p) => [p.id, p]));

  // Tickets.
  const newTickets: Row[] = [];
  const newTalks: Row[] = [];
  const talkOf = new Map<string, string>();
  const tagsOf: Array<[string, string[]]> = [];
  const number = (t: Ticket): number | null => (/^[1-9]\d{0,8}$/.test(t.number ?? t.externalId) ? Number(t.number ?? t.externalId) : null);
  const talk = (ticketId: string, t: Ticket): string => {
    const id = newId();
    const channel = (channelTypeEnum.enumValues as readonly string[]).includes(t.channel ?? '') ? t.channel : 'email';
    newTalks.push({ id, ticket_id: ticketId, workspace_id: workspaceId, channel_type: channel, kind: 'primary', started_at: t.createdAt, last_activity_at: t.updatedAt });
    return id;
  };
  const rowOf = new Map<string, string>();
  const here: Known = { ...nothingKnown(), people: sought.flatMap(([i, type, ext]) => (type === 'customer' || type === 'user' ? [last.get(keyOf(i, type, ext)) as Person] : [])).filter(Boolean) };
  for (const t of model.tickets) {
    const mapping = find('ticket', t.source, external(t));
    if (!mapping) continue;
    rowOf.set(t.id, mapping.id);
    ids.set(t.id, mapping.id);
    here.tickets.push((last.get(keyOf(mapping.integration, 'ticket', external(t))) as Ticket | undefined) ?? { id: t.id, externalId: t.externalId, source: t.source, createdAt: t.createdAt, updatedAt: '' });
  }
  const ticketOfRow = new Map([...rowOf].map(([id, row]) => [row, id]));
  for (const e of await lookUp<{ ticket: string; type: EventType; at: string }>(tx, [...rowOf.values()], (l) => lastChanges(idList(l)))) (here.worked[ticketOfRow.get(e.ticket)!] ??= {})[e.type] = e.at;
  for (const m of model.messages) {
    const mapping = find('message', sourceOf.get(m.ticketId) ?? null, m.id);
    if (mapping?.checksum) here.messages[m.id] = mapping.checksum;
  }
  const { added: fresh, changed } = compare(model, here, { decided: options.decided, later: !job });
  const events: Row[] = [];
  const say = (ticket: string, type: EventType, detail: Partial<DeskEvent>): void => {
    events.push({ id: newId(), workspace_id: workspaceId, ticket_id: ticket, type, actor: { ...IMPORT_ACTOR, ...(job ? { id: job } : {}) }, detail, at: now });
  };
  for (const t of fresh) {
    const id = newId();
    ids.set(t.id, id);
    const status = t.status ?? 'open';
    newTickets.push({
      id, workspace_id: workspaceId, requester_id: customerId(t.requester), assignee_id: userId(t.assignee), subject: t.subject || '(no subject)', status, priority: t.priority ?? 'normal',
      source: (providerEnum.enumValues as readonly string[]).includes(t.source ?? '') ? t.source : null, customer_email: (t.requester && person.get(t.requester)?.email?.slice(0, 320)) ?? null, number: number(t),
      created_at: t.createdAt, updated_at: t.updatedAt, closed_at: status === 'closed' ? t.updatedAt : null,
    });
    talkOf.set(t.id, talk(id, t));
    if (t.tags?.length) tagsOf.push([id, t.tags]);
    if (t.quiet) say(id, 'imported', { why: closedQuietly(t, from).why });
    map('ticket', t.source, external(t), id);
    keep('ticket', t.source, external(t), t);
    brought.tickets.push(t);
  }
  const added = newTickets.length;
  await insertRows(tx, 'tickets', newTickets);

  // Known tickets: only what is new there, and not over what somebody did here.
  const talks = new Map((await lookUp<{ ticket: string; id: string }>(tx, [...rowOf.values()], (l) => sql`select distinct on (ticket_id) ticket_id as ticket, id from conversations where kind = 'primary' and ticket_id in ${idList(l)} order by ticket_id, started_at`)).map((r) => [r.ticket, r.id]));
  const moved = changed.filter((c) => c.fields.length || c.kept.length || c.reopens).map((c): Changed & { id: string } => ({ ...c, id: rowOf.get(c.now.id)! }));
  const movedIds = moved.map((k) => k.id);
  const old = new Map((await lookUp<Row & { id: string }>(tx, movedIds, (l) => sql`select id, requester_id, assignee_id, agent_assignee, subject, status, priority, number, customer_email, to_json(updated_at) as updated_at, to_json(closed_at) as closed_at from tickets where id in ${idList(l)}`)).map((r) => [r.id, r]));
  const oldTags = await lookUp<{ ticket_id: string; tag_id: string; name: string }>(tx, movedIds, (l) => sql`select tt.ticket_id, tt.tag_id, g.name from ticket_tags tt join tags g on g.id = tt.tag_id where tt.ticket_id in ${idList(l)}`);
  const updates: Row[] = [];
  const retagged: string[] = [];
  for (const k of moved) {
    const was = old.get(k.id);
    if (!was) continue;
    const { merged } = k;
    const worked = here.worked[k.now.id] ?? {};
    const takes = (f: keyof Ticket): boolean => k.fields.includes(f);
    const wroteAgain = k.reopens && !takes('status') && was.status !== 'open';
    const status = takes('status') ? merged.status! : wroteAgain ? 'open' : was.status;
    updates.push({
      id: k.id, subject: takes('subject') ? merged.subject || was.subject : was.subject, status, priority: takes('priority') ? merged.priority : was.priority,
      requester_id: takes('requester') ? customerId(merged.requester) ?? was.requester_id : was.requester_id, assignee_id: takes('assignee') ? userId(merged.assignee) : was.assignee_id,
      agent_assignee: takes('assignee') ? null : was.agent_assignee, number: takes('number') || was.number === null ? number(merged) : was.number,
      updated_at: Date.parse(merged.updatedAt) > Date.parse(String(was.updated_at)) ? merged.updatedAt : was.updated_at, closed_at: status === was.status ? was.closed_at : status === 'closed' ? merged.updatedAt : null, customer_email: was.customer_email,
    });
    const nowTags = oldTags.filter((x) => x.ticket_id === k.id).map((x) => x.name);
    if (takes('tags') && !sameTags(nowTags, merged.tags)) { retagged.push(k.id); tagsOf.push([k.id, merged.tags ?? []]); }
    if (wroteAgain) say(k.id, 'status', { from: String(was.status), to: 'open', why: `Wrote again in ${from}.` });
    if (takes('status') && k.now.quiet) say(k.id, 'imported', { why: closedQuietly(k.now, from).why });
    for (const f of Object.keys(WORKED) as WorkedField[]) {
      if (!takes(f) || !worked[WORKED[f]]) continue;
      say(k.id, WORKED[f], { from: f === 'tags' ? nowTags.join(', ') : f === 'assignee' ? null : String(was[f]), to: f === 'tags' ? (merged.tags ?? []).join(', ') : f === 'assignee' ? (merged.assignee && person.get(merged.assignee)?.name) ?? null : String(merged[f]), why: `Newer in ${from}.` });
    }
    keep('ticket', k.now.source, external(k.now), merged);
    brought.tickets.push(k.now);
  }
  before.rows.tickets = [...old.values()];
  before.tagged = retagged;
  before.tags = oldTags.filter((t) => retagged.includes(t.ticket_id)).map(({ ticket_id, tag_id }) => ({ ticket_id, tag_id }));
  await updateRows(tx, 'tickets', updates);
  await insertRows(tx, 'desk_events', events);
  for (const t of model.tickets) { const row = rowOf.get(t.id); if (row) talkOf.set(t.id, talks.get(row) ?? talk(row, t)); }
  await insertRows(tx, 'conversations', newTalks);

  // Tags.
  if (retagged.length) await lookUp(tx, retagged, (l) => sql`delete from ticket_tags where ticket_id in ${idList(l)}`);
  const wanted = [...new Set(tagsOf.flatMap(([, tags]) => tags))];
  const tagIds = new Map((await lookUp<{ id: string; name: string }>(tx, wanted, (l) => sql`select id, name from tags where workspace_id = ${workspaceId} and name in ${inList(l)}`)).map((t) => [t.name, t.id]));
  const newTags = wanted.filter((t) => !tagIds.has(t)).map((name): Row & { id: string; name: string } => ({ id: newId(), workspace_id: workspaceId, name }));
  await insertRows(tx, 'tags', newTags);
  for (const t of newTags) { tagIds.set(t.name, t.id); if (job) map('tag', model.tickets[0].source, `${job} ${t.name}`, t.id); }
  await insertRows(tx, 'ticket_tags', tagsOf.flatMap(([ticket, tags]) => [...new Set(tags)].map((t) => ({ ticket_id: ticket, tag_id: tagIds.get(t)!, workspace_id: workspaceId }))), 'on conflict do nothing');

  // Messages. They never change by themselves, so a checksum is enough to see an edit.
  const requesterOf = new Map(model.tickets.map((t) => [t.id, t.requester]));
  const team = new Set(model.team.map((p) => p.id));
  const newMessages: Row[] = [];
  const editedMessages: Array<Row & { id: string }> = [];
  const links: Row[] = [];
  for (const m of model.messages) {
    const talkId = talkOf.get(m.ticketId);
    if (!talkId) continue;
    const source = sourceOf.get(m.ticketId) ?? null;
    const mapping = find('message', source, m.id);
    const checksum = messageMark(m);
    if (mapping?.checksum === checksum) continue;
    const agent = m.author.startsWith('agent:') ? m.author.slice(6) : null;
    const customer = m.author === requesterOf.get(m.ticketId) || !team.has(m.author);
    const row = {
      id: mapping?.id ?? newId(), conversation_id: talkId, workspace_id: workspaceId, body: m.body, created_at: m.createdAt, visibility: m.type === 'note' ? 'internal' : 'public',
      author_type: m.type === 'system' ? 'system' : agent ? 'bot' : customer ? 'customer' : 'user', author_id: agent ? null : customer ? customerId(m.author) : userId(m.author), author_name: agent,
    };
    if (mapping) {
      editedMessages.push(row);
      before.checksums.push({ integration_id: mapping.integration, object_type: 'message', external_id: m.id, checksum: mapping.checksum });
    } else {
      newMessages.push(row);
      for (const a of m.attachments ?? []) links.push({ id: newId(), message_id: row.id, workspace_id: workspaceId, filename: a.name, size: Math.min(a.size ?? 0, 2_147_483_647), content_type: a.type ?? null, storage_key: a.url ?? null, created_at: m.createdAt });
    }
    map('message', source, m.id, row.id, checksum);
    brought.messages.push(m);
  }
  before.rows.messages = await lookUp(tx, editedMessages.map((m) => m.id), (l) => sql`select id, conversation_id, workspace_id, body, created_at, visibility, author_type, author_id, author_name from messages where id in ${idList(l)}`);
  await updateRows(tx, 'messages', editedMessages);
  await insertRows(tx, 'messages', newMessages);
  await insertRows(tx, 'attachments', links);

  // Articles.
  const newArticles: Row[] = [];
  const movedArticles: Array<Row & { id: string }> = [];
  for (const a of model.articles) {
    const mapping = find('kb_article', a.source, external(a));
    if (mapping && !news('kb_article', a)) continue;
    const row = { id: mapping?.id ?? newId(), title: a.title, body: a.body, category_path: a.categoryPath ?? null, updated_at: now };
    if (mapping) movedArticles.push(row);
    else {
      newArticles.push({ ...row, workspace_id: workspaceId, source: (providerEnum.enumValues as readonly string[]).includes(a.source ?? '') ? a.source : null });
      map('kb_article', a.source, external(a), row.id);
    }
    keep('kb_article', a.source, external(a), a);
    brought.articles.push(a);
  }
  before.rows.kb_articles = await lookUp(tx, movedArticles.map((a) => a.id), (l) => sql`select id, title, body, category_path, updated_at from kb_articles where id in ${idList(l)}`);
  await updateRows(tx, 'kb_articles', movedArticles);
  await insertRows(tx, 'kb_articles', newArticles);

  await insertRows(tx, 'external_objects', mappings, `on conflict (integration_id, object_type, external_id) do update set internal_id = excluded.internal_id, workspace_id = excluded.workspace_id, checksum = excluded.checksum, last_seen_at = excluded.last_seen_at`);
  await insertRows(tx, 'raw_records', raw, 'on conflict (integration_id, object_type, external_id) do update set payload = excluded.payload, workspace_id = excluded.workspace_id, received_at = excluded.received_at');

  return { added, updated: changed.length, unchanged: model.tickets.length - added - changed.length, brought, ids, before };
}

/** Fresh statistics, so that the inbox is quick right after ten thousand tickets came in. */
const refresh = async (db: AppDb, tickets: number): Promise<void> => {
  if (tickets > 500) await db.execute(sql`analyze tickets, conversations, messages, ticket_tags, customers, external_objects`);
};

/**
 * Of an import that was taken out somebody can have stayed because a later one spoke of them. When that goes as well,
 * nobody needs them any more.
 */
async function leaveNobodyBehind(tx: Tx, workspaceId: string, job: string, stays: boolean): Promise<void> {
  const orphaned = (type: Kind) => sql`select e.internal_id from external_objects e where e.workspace_id = ${workspaceId} and e.object_type = ${type} and e.checksum is distinct from ${LINKED}
    and e.import_job_id is not null and not exists (select 1 from import_jobs j where j.id = e.import_job_id ${stays ? sql`` : sql`and j.id <> ${job}`})`;
  const alone = sql`not exists (select 1 from external_objects e join import_jobs j on j.id = e.import_job_id where e.internal_id = x.id and j.id <> ${job})`;
  await tx.execute(sql`delete from customers x where id in (${orphaned('customer')}) and ${alone} and not exists (select 1 from tickets t where t.requester_id = x.id) and not exists (select 1 from messages m where m.workspace_id = ${workspaceId} and m.author_id = x.id)`);
  await tx.execute(sql`delete from users x where id in (${orphaned('user')}) and ${alone} and status = 'invited' and not exists (select 1 from tickets t where t.assignee_id = x.id) and not exists (select 1 from messages m where m.workspace_id = ${workspaceId} and m.author_id = x.id)
    and not exists (select 1 from desk_events e where e.workspace_id = ${workspaceId} and e.actor->>'id' = x.id::text)`);
  await tx.execute(sql`delete from organizations x where id in (${orphaned('organization')}) and ${alone} and not exists (select 1 from customers c where c.org_id = x.id)`);
  await tx.execute(sql`delete from external_objects e where e.workspace_id = ${workspaceId} and e.import_job_id is not null and e.object_type in ('customer', 'user', 'organization')
    and not exists (select 1 from import_jobs j where j.id = e.import_job_id)
    and not exists (select 1 from customers c where c.id = e.internal_id) and not exists (select 1 from users u where u.id = e.internal_id) and not exists (select 1 from organizations o where o.id = e.internal_id)`);
}

export function databaseImporter(db: AppDb, workspaceId: string): Importer {
  const list = async (on: AppDb | Tx = db): Promise<Array<ImportRecord & { id: string }>> =>
    (await on.execute<{ id: string; report: ImportRecord }>(sql`select id, report from import_jobs where workspace_id = ${workspaceId} and name is not null order by name desc`)).rows.map((r) => ({ ...r.report, id: r.id }));

  return {
    async list() { return (await list()).map(({ id: _id, ...r }) => r); },

    async known(prefixes) {
      const begins = sql.join(prefixes.map((p) => sql`${`${p.replace(/[\\%_]/g, '\\$&')}-%`}`), sql`, `);
      const known = nothingKnown();
      if (!prefixes.length) return known;
      const [raw, mails, changes] = await Promise.all([
        db.execute<{ type: Kind; payload: unknown }>(sql`select distinct on (r.object_type, r.payload->>'id') r.object_type as type, r.payload from raw_records r
          join external_objects e on e.integration_id = r.integration_id and e.object_type = r.object_type and e.external_id = r.external_id
          where r.workspace_id = ${workspaceId} and r.object_type in ('ticket', 'customer', 'user', 'kb_article') and r.payload->>'id' like any(array[${begins}])`),
        db.execute<{ id: string; mark: string }>(sql`select external_id as id, checksum as mark from external_objects where workspace_id = ${workspaceId} and object_type = 'message' and checksum is not null and external_id like any(array[${begins}])`),
        db.execute<{ id: string; type: EventType; at: string }>(sql`select r.payload->>'id' as id, c.type, c.at from (${lastChanges(sql`(select id from tickets where workspace_id = ${workspaceId})`)}) c
          join external_objects e on e.workspace_id = ${workspaceId} and e.object_type = 'ticket' and e.internal_id = c.ticket
          join raw_records r on r.integration_id = e.integration_id and r.object_type = 'ticket' and r.external_id = e.external_id`),
      ]);
      for (const { type, payload } of raw.rows) {
        if (type === 'ticket') known.tickets.push(payload as Ticket);
        else if (type === 'kb_article') known.articles[(payload as Article).id] = articleMark(payload as Article);
        else known.people.push(payload as Person);
      }
      for (const m of mails.rows) known.messages[m.id] = m.mark;
      for (const c of changes.rows) (known.worked[c.id] ??= {})[c.type] = c.at;
      return known;
    },

    async write(model: ImportModel, about: About): Promise<ImportRecord> {
      const began = Date.now();
      const at = new Date();
      const done = await db.transaction(async (tx) => {
        const job = newId();
        const name = importName(about.from, at, (await list(tx))[0]?.name);
        const w = await writeModel(tx, workspaceId, model, { from: about.from, job, decided: about.decisions?.statuses });
        const record: ImportRecord = {
          name, from: about.from, at: at.toISOString(), by: about.by, files: about.files, added: w.added, updated: w.updated, unchanged: w.unchanged, counts: countsOf(w.brought), problems: about.problems, decisions: about.decisions, tookMs: Date.now() - began,
        };
        const b = w.brought;
        if (!b.tickets.length && !b.messages.length && !b.articles.length && !b.customers.length && !b.team.length) return { ...record, name: '' };
        const { rows } = await tx.execute<{ id: string }>(sql`select id from integrations where workspace_id = ${workspaceId} order by updated_at desc limit 1`);
        await tx.execute(sql`insert into import_jobs (id, integration_id, workspace_id, status, started_at, finished_at, name, report, undo)
          values (${job}, ${rows[0].id}, ${workspaceId}, 'success', ${at.toISOString()}, now(), ${name}, ${JSON.stringify(record)}::jsonb, ${JSON.stringify(w.before)}::jsonb)`);
        return record;
      });
      await refresh(db, done.added);
      return done;
    },

    async undo(name, keepWorked = false): Promise<UndoResult> {
      return db.transaction(async (tx): Promise<UndoResult> => {
        await tx.execute(sql`select 1 from workspaces where id = ${workspaceId} for update`);
        const all = await list(tx);
        const mine = isImportName(name) ? all.find((r) => r.name === name) : undefined;
        if (!mine) return { ok: false, code: 'not_found', error: `There is no import called ${name}.` };
        const [{ undo }] = (await tx.execute<{ undo: Before }>(sql`select undo from import_jobs where id = ${mine.id}`)).rows;

        await tx.execute(sql`create temp table gone on commit drop as select object_type, internal_id as id, checksum, external_id, integration_id from external_objects where import_job_id = ${mine.id}`);
        await tx.execute(sql`create temp table mine on commit drop as select id from gone where object_type = 'ticket' union select x.id from json_populate_recordset(null::tickets, ${JSON.stringify(undo.rows.tickets ?? [])}::json) x`);
        // A later import that changed one of these tickets or its mails holds their state of today as what was before it.
        const on = (await tx.execute<{ id: string }>(sql`select j.id from import_jobs j where j.workspace_id = ${workspaceId} and j.name > ${name} and (
          exists (select 1 from json_populate_recordset(null::tickets, (j.undo->'rows'->'tickets')::json) x join mine on mine.id = x.id)
          or exists (select 1 from external_objects e join messages m on m.id = e.internal_id join conversations c on c.id = m.conversation_id join mine on mine.id = c.ticket_id where e.import_job_id = j.id and e.object_type = 'message')) order by j.name desc limit 1`)).rows[0];
        if (on) return builtOn(all.find((r) => r.id === on.id)!);
        const worked = (await tx.execute<{ id: string; number: string }>(sql`
          select t.id, coalesce(t.number::text, (select min(external_id) from external_objects e where e.internal_id = t.id and e.object_type = 'ticket'), left(t.id::text, 8)) as number from tickets t join mine on mine.id = t.id where
            exists (select 1 from desk_events e where e.ticket_id = t.id and e.at > ${mine.at} and e.type not in ('claim', 'release') and e.actor->>'name' <> ${IMPORT_ACTOR.name})
            or exists (select 1 from ai_resolutions r where r.ticket_id = t.id::text and r.created_at > ${mine.at})
            or exists (select 1 from conversations c join messages m on m.conversation_id = c.id where c.ticket_id = t.id and m.created_at > ${mine.at} and not exists (select 1 from external_objects e where e.internal_id = m.id and e.object_type = 'message'))
          order by t.number`)).rows;
        if (mine.from === SAMPLE_COMPANY) worked.length = 0;
        if (worked.length && !keepWorked) {
          return { ok: false, code: 'worked_on', error: `${worked.length === 1 ? '1 ticket' : `${worked.length} tickets`} of this import ${worked.length === 1 ? 'has' : 'have'} been worked on.`, tickets: worked.map((w) => w.number) };
        }
        const stay = new Set(worked.map((w) => w.id));
        if (stay.size) {
          await tx.execute(sql`delete from gone g where g.object_type = 'ticket' and g.id in ${idList(JSON.stringify([...stay]))}`);
          await tx.execute(sql`delete from gone g using messages m, conversations c where g.object_type = 'message' and m.id = g.id and c.id = m.conversation_id and c.ticket_id in ${idList(JSON.stringify([...stay]))}`);
        }

        // First back to what was, then away with what came.
        const back = (table: string, rows: Row[] = []) => updateRows(tx, table, table === 'tickets' ? rows.filter((r) => !stay.has(String(r.id))) : rows);
        for (const table of ['organizations', 'customers', 'users', 'tickets', 'messages', 'kb_articles']) await back(table, undo.rows[table]);
        const untag = undo.tagged.filter((id) => !stay.has(id));
        if (untag.length) await tx.execute(sql`delete from ticket_tags where ticket_id in ${idList(JSON.stringify(untag))}`);
        await insertRows(tx, 'ticket_tags', undo.tags.filter((t) => !stay.has(t.ticket_id)).map((t) => ({ ...t, workspace_id: workspaceId })), 'on conflict do nothing');
        await insertRows(tx, 'raw_records', undo.raw.map((r) => ({ id: newId(), workspace_id: workspaceId, ...r })), 'on conflict (integration_id, object_type, external_id) do update set payload = excluded.payload');
        for (const batch of batches(undo.checksums)) {
          await tx.execute(sql`update external_objects e set checksum = x.checksum from json_populate_recordset(null::external_objects, ${batch}::json) x where e.integration_id = x.integration_id and e.object_type = x.object_type and e.external_id = x.external_id`);
        }
        await tx.execute(sql`delete from desk_events where workspace_id = ${workspaceId} and actor->>'id' = ${mine.id} and actor->>'name' = ${IMPORT_ACTOR.name} and ticket_id not in ${idList(JSON.stringify([...stay]))}`);

        await tx.execute(sql`analyze gone`);
        const of = (type: Kind) => sql`(select id from gone where object_type = ${type} and checksum is distinct from ${LINKED})`;
        // With a ticket goes everything on it, also what was here before the import counted as work (the history of the sample company).
        await tx.execute(sql`insert into gone (object_type, id) select 'message', m.id from messages m join conversations c on c.id = m.conversation_id where c.ticket_id in ${of('ticket')} and not exists (select 1 from gone g where g.id = m.id)`);
        await tx.execute(sql`insert into gone (object_type, id) select distinct 'tag', g.id from ticket_tags tt join tags g on g.id = tt.tag_id where tt.ticket_id in ${of('ticket')} and g.created_at >= ${mine.at} and not exists (select 1 from gone x where x.id = g.id)`);
        await tx.execute(sql`delete from ai_resolutions where ticket_id in (select id::text from ${of('ticket')} t)`);
        await tx.execute(sql`delete from attachments where message_id in ${of('message')}`);
        await tx.execute(sql`delete from messages where id in ${of('message')}`);
        await tx.execute(sql`delete from conversations where ticket_id in ${of('ticket')}`);
        await tx.execute(sql`delete from ticket_tags where ticket_id in ${of('ticket')}`);
        await tx.execute(sql`delete from tickets where id in ${of('ticket')}`);
        await tx.execute(sql`delete from kb_articles where id in ${of('kb_article')}`);
        await tx.execute(sql`delete from tags where id in ${of('tag')} and not exists (select 1 from ticket_tags tt where tt.tag_id = tags.id)`);
        // Whoever has something to do with a ticket that stays, stays as well.
        await tx.execute(sql`delete from customers c where id in ${of('customer')} and not exists (select 1 from tickets t where t.requester_id = c.id) and not exists (select 1 from messages m where m.workspace_id = ${workspaceId} and m.author_id = c.id)`);
        await tx.execute(sql`delete from users u where id in ${of('user')} and status = 'invited' and not exists (select 1 from tickets t where t.assignee_id = u.id) and not exists (select 1 from messages m where m.workspace_id = ${workspaceId} and m.author_id = u.id)
          and not exists (select 1 from desk_events e where e.workspace_id = ${workspaceId} and e.actor->>'id' = u.id::text)`);
        await tx.execute(sql`delete from organizations o where id in ${of('organization')} and not exists (select 1 from customers c where c.org_id = o.id)`);
        await leaveNobodyBehind(tx, workspaceId, mine.id, stay.size > 0);
        await tx.execute(sql`delete from raw_records r using gone g where r.integration_id = g.integration_id and r.object_type = g.object_type and r.external_id = g.external_id
          and (g.checksum = ${LINKED} or (not exists (select 1 from customers c where c.id = g.id) and not exists (select 1 from users u where u.id = g.id) and not exists (select 1 from organizations o where o.id = g.id)))`);
        await tx.execute(sql`delete from external_objects e using gone g where e.import_job_id = ${mine.id} and e.object_type = g.object_type and e.external_id = g.external_id and e.integration_id = g.integration_id
          and not (g.checksum is distinct from ${LINKED} and (exists (select 1 from customers c where c.id = g.id) or exists (select 1 from users u where u.id = g.id) or exists (select 1 from organizations o where o.id = g.id)))`);
        if (stay.size) await tx.execute(sql`update import_jobs set report = ${JSON.stringify({ ...mine, id: undefined, added: stay.size, updated: 0 })}::jsonb, undo = ${JSON.stringify({ rows: {}, tags: [], tagged: [], raw: [], checksums: [] })}::jsonb where id = ${mine.id}`);
        else await tx.execute(sql`delete from import_jobs where id = ${mine.id}`);
        return { ok: true, tickets: mine.added + mine.updated - worked.length, kept: worked.map((w) => w.number) };
      });
    },
  };
}
