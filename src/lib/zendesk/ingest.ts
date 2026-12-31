/**
 * What the connectors fetched, into Postgres. Tickets and everybody around them go the way of every import
 * (lib/import/write-db.ts); here is only what no export file has: groups, views, rules and the like.
 */

import { existsSync } from 'fs';
import { join } from 'path';
import { sql } from 'drizzle-orm';
import { db } from '@/db';
import { readLines } from '@/lib/desk/file-store';
import { newId } from '@/lib/desk/plan';
import { Builder } from '@/lib/import/builder';
import { ownTicketId, settleOwn } from '@/lib/import/products/own';
import type { Rec } from '@/lib/import/products/shape';
import { Report } from '@/lib/import/report';
import { hash } from '@/lib/import/text';
import { insertRows, updateRows, writeModel, type Tx } from '@/lib/import/write-db';
import type {
  AuditEvent, Brand, CSATRating, Customer, CustomField, Group, KBArticle, Message, Organization, Rule, SLAPolicy, Ticket, TicketForm, TimeEntry, View,
} from './types';

type ProviderName = 'zendesk' | 'kayako' | 'kayako-classic' | 'helpcrunch' | 'freshdesk' | 'groove' | 'intercom' | 'helpscout' | 'zoho-desk' | 'hubspot';

export interface IngestOptions {
  dir: string;
  tenant: string;
  workspace: string;
  provider?: ProviderName;
}

export interface IngestData {
  tickets: Ticket[];
  messages: Message[];
  customers: Customer[];
  organizations: Organization[];
  kbArticles: KBArticle[];
  rules: Rule[];
  groups: Group[];
  customFields: CustomField[];
  views: View[];
  slaPolicies: SLAPolicy[];
  ticketForms: TicketForm[];
  brands: Brand[];
  auditEvents: AuditEvent[];
  csatRatings: CSATRating[];
  timeEntries: TimeEntry[];
}

const FILES: Record<keyof IngestData, string> = {
  tickets: 'tickets', messages: 'messages', customers: 'customers', organizations: 'organizations', kbArticles: 'kb_articles', rules: 'rules', groups: 'groups', customFields: 'custom_fields',
  views: 'views', slaPolicies: 'sla_policies', ticketForms: 'ticket_forms', brands: 'brands', auditEvents: 'audit_events', csatRatings: 'csat_ratings', timeEntries: 'time_entries',
};

/** The workspace of that name and its connection to the helpdesk; made when they are missing. */
export async function ensureZendeskContext({ tenant, workspace, provider = 'zendesk' }: { tenant: string; workspace: string; provider?: ProviderName }): Promise<{ workspaceId: string; integrationId: string }> {
  const one = async (query: ReturnType<typeof sql>): Promise<string> => (await db.execute<{ id: string }>(query)).rows[0].id;
  const tenantId = await one(sql`insert into tenants (name) values (${tenant}) on conflict (name) do update set name = excluded.name returning id`);
  const workspaceId = await one(sql`insert into workspaces (tenant_id, name) values (${tenantId}, ${workspace}) on conflict (tenant_id, name) do update set name = excluded.name returning id`);
  const integrationId = await one(sql`insert into integrations (workspace_id, provider) values (${workspaceId}, ${provider}) on conflict (workspace_id, provider) do update set status = 'active' returning id`);
  return { workspaceId, integrationId };
}

export async function ingestZendeskExportDir({ dir, ...where }: IngestOptions): Promise<void> {
  if (!existsSync(join(dir, 'manifest.json'))) throw new Error(`Missing manifest.json in ${dir}`);
  const data = Object.fromEntries(Object.entries(FILES).map(([key, file]) => [key, readLines(join(dir, `${file}.jsonl`))])) as unknown as IngestData;
  await ingestZendeskData({ ...where, data });
}

export async function ingestZendeskData({ data, ...where }: { tenant: string; workspace: string; data: IngestData; provider?: ProviderName }): Promise<void> {
  const { workspaceId, integrationId } = await ensureZendeskContext(where);
  const build = new Builder(new Report());
  const own = { tickets: data.tickets, messages: data.messages, customers: data.customers, team: [], organizations: data.organizations, articles: data.kbArticles };
  settleOwn(own as unknown as Parameters<typeof settleOwn>[0], build, where.provider ?? 'zendesk');
  const { model } = build.finish();
  await db.transaction(async (tx) => {
    const { ids } = await writeModel(tx, workspaceId, model, { from: where.provider ?? 'Zendesk' });
    const ticketOf = new Map(data.tickets.map((t) => [t.id, { id: ids.get(ownTicketId(t as unknown as Rec)), prefix: ownTicketId(t as unknown as Rec).slice(0, -(t.externalId ?? t.id).length - 1) }]));
    await writeExtras(tx, { workspaceId, integrationId, data, ids, ticketOf });
  });
}

interface Around {
  workspaceId: string;
  integrationId: string;
  data: IngestData;
  ids: Map<string, string>;
  ticketOf: Map<string, { id?: string; prefix: string }>;
}

async function writeExtras(tx: Tx, { workspaceId, integrationId, data, ids, ticketOf }: Around): Promise<void> {
  const now = new Date().toISOString();
  /** Inserts what is new, updates what changed. Gives back which row each external id is. */
  const put = async <T extends { externalId: string }>(type: string, table: string, records: T[], row: (r: T) => Rec | null, unique?: 'name'): Promise<Map<string, string>> => {
    const rows = new Map<string, string>();
    if (!records.length) return rows;
    const known = new Map((await tx.execute<{ external: string; id: string; checksum: string | null }>(sql`select external_id as external, internal_id as id, checksum from external_objects
      where integration_id = ${integrationId} and object_type = ${type} and external_id in (select value from json_array_elements_text(${JSON.stringify(records.map((r) => r.externalId))}::json))`)).rows.map((k) => [k.external, k]));
    const named = new Map(unique ? (await tx.execute<{ name: string; id: string }>(sql`select name, id from ${sql.raw(table)} where workspace_id = ${workspaceId}`)).rows.map((n) => [n.name, n.id]) : []);
    const [added, changed, links] = [[] as Rec[], [] as Rec[], [] as Rec[]];
    for (const r of new Map(records.map((x) => [x.externalId, x])).values()) {
      const values = row(r);
      if (!values) continue;
      const checksum = hash(JSON.stringify(values));
      const before = known.get(r.externalId);
      const here = before?.id ?? (unique ? named.get(String(values.name)) : undefined);
      const id = here ?? newId();
      rows.set(r.externalId, id);
      if (before?.checksum === checksum) continue;
      if (here) changed.push({ id, ...values });
      else added.push({ id, workspace_id: workspaceId, created_at: now, ...values });
      if (unique) named.set(String(values.name), id);
      links.push({ id: newId(), integration_id: integrationId, workspace_id: workspaceId, object_type: type, external_id: r.externalId, internal_id: id, checksum, last_seen_at: now });
    }
    await insertRows(tx, table, added);
    await updateRows(tx, table, changed);
    await insertRows(tx, 'external_objects', links, 'on conflict (integration_id, object_type, external_id) do update set internal_id = excluded.internal_id, checksum = excluded.checksum, last_seen_at = excluded.last_seen_at');
    return rows;
  };

  const groups = await put('group', 'groups', data.groups, (g) => ({ name: g.name }));
  const brands = await put('brand', 'brands', data.brands, (b) => ({ name: b.name, raw: b.raw ?? null }), 'name');
  const forms = await put('ticket_form', 'ticket_forms', data.ticketForms, (f) => ({ name: f.name, active: f.active ?? true, position: f.position ?? null, field_ids: f.fieldIds ?? [], raw: f.raw ?? null }), 'name');
  await put('custom_field', 'custom_fields', data.customFields, (f) => ({ object_type: f.objectType, name: f.name, field_type: f.fieldType, options: f.options ?? null, required: f.required ?? false }));
  await put('view', 'views', data.views, (v) => ({ name: v.name, query: v.query ?? {}, active: v.active ?? true }));
  await put('sla_policy', 'sla_policies', data.slaPolicies, (p) => ({ name: p.name, enabled: p.enabled, targets: p.targets ?? null, schedules: p.schedules ?? null }));
  await put('rule', 'rules', data.rules, (r) => ({ name: r.title, type: r.type, enabled: r.active, conditions: r.conditions ?? null, actions: r.actions ?? null, source: r.source }));

  const about = data.tickets.filter((t) => ticketOf.get(t.id)?.id && (t.groupId || t.brandId || t.ticketFormId || t.customFields))
    .map((t) => ({ id: ticketOf.get(t.id)!.id, group_id: (t.groupId && groups.get(t.groupId)) || null, brand_id: (t.brandId && brands.get(t.brandId)) || null, ticket_form_id: (t.ticketFormId && forms.get(t.ticketFormId)) || null, custom_fields: t.customFields ?? null }));
  await updateRows(tx, 'tickets', about);

  const person = (ticketId: string, who?: string): { user: string | null; any: string | null } => {
    // Freshdesk, Intercom and Help Scout count agents apart.
    const keys = who ? [who, `agent-${who}`, `admin-${who}`].map((w) => `${ticketOf.get(ticketId)?.prefix}-user-${w}`) : [];
    const user = keys.map((k) => ids.get(`user ${k}`)).find(Boolean) ?? null;
    return { user, any: user ?? keys.map((k) => ids.get(k)).find(Boolean) ?? null };
  };
  const ofTicket = <T extends { ticketId: string }>(row: (r: T, ticket: string) => Rec) => (r: T): Rec | null => { const id = ticketOf.get(r.ticketId)?.id; return id ? row(r, id) : null; };
  await put('audit_event', 'audit_events', data.auditEvents, ofTicket((a, ticket) => (
    { actor_type: a.authorId ? 'user' : 'system', actor_id: person(a.ticketId, a.authorId).any, action: a.eventType, object_type: 'ticket', object_id: ticket, created_at: a.createdAt, diff: a.raw ?? null })));
  await put('csat_rating', 'csat_ratings', data.csatRatings, ofTicket((r, ticket) => ({ ticket_id: ticket, rating: r.rating, comment: r.comment ?? null, created_at: r.createdAt })));
  await put('time_entry', 'time_entries', data.timeEntries, ofTicket((e, ticket) => ({ ticket_id: ticket, user_id: person(e.ticketId, e.agentId).user, minutes: e.minutes, note: e.note ?? null, created_at: e.createdAt })));
}

export async function recordZendeskWebhookEvent({ payload, externalId, ...where }: { tenant: string; workspace: string; payload: unknown; externalId?: string }): Promise<void> {
  const { workspaceId, integrationId } = await ensureZendeskContext(where);
  await db.execute(sql`insert into raw_records (integration_id, workspace_id, object_type, external_id, payload) values (${integrationId}, ${workspaceId}, 'webhook_event', ${externalId ?? null}, ${JSON.stringify(payload)}::jsonb)
    on conflict (integration_id, object_type, external_id) do update set payload = excluded.payload, received_at = now()`);
}
