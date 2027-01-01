/** The desk in Postgres: one workspace of a hosted or self-run installation. */

import { and, asc, eq, gte, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { AppDb } from '@/db';
import * as schema from '@/db/schema';
import { calledNow, isNoName } from './customers';
import { DEFAULT_POLICY } from './file-store';
import { snippetOf } from './fold';
import { FILES, isNews, liveClaim, newId, planReceived, unpack } from './plan';
import { searchableSql } from './searchable-sql';
import type { Rule } from '../automation/engine';
import { HOUSE_RULES, PRIORITIES } from './types';
import type {
  ActResult, Activity, Actor, Article, Brought, Change, Changes, Claim, Delivery, DeskEvent, DeskMessage, DeskRow, DeskStore, DeskThread, Edits, Handoff,
  NewTicket, Outgoing, Policy, Priority, Proposal, Requester, Source, Status, Teammate,
} from './types';

type Tx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
type Db = AppDb | Tx;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (value: string | Date): string => (value instanceof Date ? value : new Date(value)).toISOString();

interface RowRecord extends Record<string, unknown> {
  id: string; subject: string; status: Status; priority: Priority; source: string | null; number: number | null; external: string | null;
  created_at: string; updated_at: string; imported_at: string | null; agent_assignee: string | null; claim: Claim | null; handoff: Handoff | null; outgoing: Outgoing | null;
  user_id: string | null; user_name: string | null; user_email: string | null;
  customer_id: string | null; customer_name: string | null; customer_email: string | null; phone: string | null; company: string | null; plan: string | null;
  tags: string[] | null; channel: string | null; messages: number;
  last_body: string | null; last_at: string | null; last_author: string | null; last_via: Delivery['via'] | null; waiting_since: string | null;
  proposal_id: string | null; confidence: number | null; proposal_detail: ProposalDetail | null;
}

/** What `ai_resolutions` has no column for. */
interface ProposalDetail {
  actor?: Actor;
  reasons?: string[];
  sources?: Source[];
  doubt?: string;
  edits?: Edits;
  decidedBy?: Actor;
  replaced?: boolean;
  why?: string;
}

const DEFAULT_AGENT: Actor = { kind: 'agent', name: 'AI agent' };

function toRow(r: RowRecord, now: Date): DeskRow {
  const createdAt = iso(r.created_at);
  return {
    id: r.id,
    number: r.number !== null ? String(r.number) : r.external ?? r.id.slice(0, 8),
    ...(r.external && r.number !== null && r.external !== String(r.number) ? { externalId: r.external } : {}),
    subject: r.subject,
    status: r.status,
    priority: r.priority,
    assignee: r.agent_assignee
      ? { kind: 'agent', name: r.agent_assignee }
      : r.user_id ? { kind: 'person', id: r.user_id, name: r.user_name || r.user_email || 'Teammate' } : null,
    requester: {
      ...(r.customer_id ? { id: r.customer_id } : {}),
      name: r.customer_name?.trim() || r.customer_email || 'Unknown',
      ...(r.customer_email ? { email: r.customer_email } : {}),
      ...(r.phone ? { phone: r.phone } : {}),
      ...(r.company ? { company: r.company } : {}),
      ...(r.plan ? { plan: r.plan } : {}),
    },
    tags: r.tags ?? [],
    source: r.external ? r.source : null,
    channel: r.channel ?? 'email',
    createdAt,
    updatedAt: iso(r.updated_at),
    ...(r.imported_at ? { importedAt: iso(r.imported_at) } : {}),
    lastAt: r.last_at ? iso(r.last_at) : createdAt,
    lastFrom: r.last_author ? (r.last_author === 'customer' ? 'customer' : 'us') : null,
    ...(r.last_via === 'here' && r.last_author !== 'customer' ? { unsent: true as const } : {}),
    waitingSince: r.waiting_since ? iso(r.waiting_since) : null,
    snippet: snippetOf(r.last_body ?? ''),
    messages: Number(r.messages),
    proposal: r.proposal_id ? { id: r.proposal_id, confidence: r.confidence ?? 0, actor: r.proposal_detail?.actor ?? DEFAULT_AGENT } : null,
    claim: liveClaim(r.claim, now),
    handoff: r.handoff,
    outgoing: r.outgoing,
  };
}

interface Author {
  authorType: string; authorId: string | null; authorName: string | null;
  userName: string | null; userEmail: string | null; customerName: string | null; customerEmail: string | null;
}

function authorOf(m: Author, requester = 'Customer'): Actor {
  switch (m.authorType) {
    case 'customer': return { kind: 'customer', name: m.customerName || m.customerEmail || m.authorName || requester, ...(m.authorId ? { id: m.authorId } : {}) };
    case 'bot': return { kind: 'agent', name: m.authorName ?? DEFAULT_AGENT.name };
    case 'system': return m.authorName ? { kind: 'rule', name: m.authorName } : { kind: 'system', name: 'System' };
    default: return { kind: 'person', name: m.userName || m.userEmail || m.authorName || 'Teammate', ...(m.authorId ? { id: m.authorId } : {}) };
  }
}

function toProposal(r: typeof schema.aiResolutions.$inferSelect): Proposal {
  const detail = (r.actionsTaken ?? {}) as ProposalDetail;
  return {
    id: r.id, ticketId: r.ticketId, at: iso(r.createdAt), actor: detail.actor ?? DEFAULT_AGENT, body: r.suggestedReply,
    reasons: detail.reasons ?? (r.reasoning ? [r.reasoning] : []),
    sources: detail.sources ?? r.kbArticlesUsed.map((a) => ({ id: a, title: a })),
    confidence: r.confidence,
    ...(detail.doubt ? { doubt: detail.doubt } : {}),
    ...(detail.edits ? { edits: detail.edits } : {}),
    state: r.status === 'pending' ? 'waiting' : r.status === 'rejected' ? (detail.replaced ? 'replaced' : 'rejected') : 'sent',
    ...(detail.decidedBy ? { decidedBy: detail.decidedBy } : r.reviewedBy ? { decidedBy: { kind: 'person', name: r.reviewedBy } } : {}),
    ...(r.reviewedAt ? { decidedAt: iso(r.reviewedAt) } : {}),
    ...(r.finalReply && r.finalReply !== r.suggestedReply ? { sentBody: r.finalReply } : {}),
    ...(detail.why ? { rejectedBecause: detail.why } : {}),
  };
}

const toEvent = (e: typeof schema.deskEvents.$inferSelect): DeskEvent =>
  ({ id: e.id, ticketId: e.ticketId, at: iso(e.at), type: e.type, actor: e.actor, ...(e.detail as object) }) as DeskEvent;

const DECIDED = ['pending', 'approved', 'edited', 'auto_resolved', 'rejected'] as const;

class UnknownPerson extends Error {}

export class DbStore implements DeskStore {
  readonly kind = 'database' as const;

  constructor(private readonly db: AppDb, private readonly workspaceId: string) {}

  private async select(db: Db, where = sql``, limit = 20_000): Promise<DeskRow[]> {
    const result = await db.execute<RowRecord>(sql`
      select t.id, t.subject, t.status, t.priority, t.source, t.number, t.created_at, t.updated_at, t.agent_assignee, t.claim, t.handoff, t.outgoing,
        eo.external_id as external, eo.imported_at,
        u.id as user_id, u.name as user_name, u.email as user_email,
        c.id as customer_id, c.name as customer_name, coalesce(c.email, t.customer_email) as customer_email, c.phone, c.plan, o.name as company,
        tg.tags, cv.channel_type as channel, coalesce(mc.n, 0)::int as messages,
        lm.body as last_body, lm.created_at as last_at, lm.author_type as last_author, lm.via as last_via,
        case when lm.author_type is null then t.created_at when lm.author_type = 'customer' then greatest(
          (select min(m.created_at) from messages m where m.conversation_id = cv.id and m.visibility = 'public' and m.author_type = 'customer'
            and m.created_at > coalesce((select max(o.created_at) from messages o
              where o.conversation_id = cv.id and o.visibility = 'public' and o.author_type not in ('customer', 'system')), '-infinity')),
          (select max(e.at) from desk_events e where e.ticket_id = t.id and e.type = 'status' and e.actor->>'kind' = 'system'
            and e.detail->>'to' = 'open' and e.detail->>'from' in ('solved', 'closed'))) end as waiting_since,
        p.id as proposal_id, p.confidence, p.actions_taken as proposal_detail
      from tickets t
      left join users u on u.id = t.assignee_id
      left join customers c on c.id = t.requester_id
      left join organizations o on o.id = c.org_id
      left join (select e.internal_id, min(e.external_id) as external_id, min(j.started_at) as imported_at from external_objects e left join import_jobs j on j.id = e.import_job_id
                 where e.workspace_id = ${this.workspaceId} and e.object_type = 'ticket' group by e.internal_id) eo on eo.internal_id = t.id
      left join lateral (select array_agg(g.name order by g.name) as tags from ticket_tags tt join tags g on g.id = tt.tag_id where tt.ticket_id = t.id) tg on true
      left join lateral (select id, channel_type from conversations where ticket_id = t.id and kind = 'primary' order by started_at limit 1) cv on true
      left join lateral (select count(*) as n from messages m where m.conversation_id = cv.id) mc on true
      left join lateral (select left(m.body, 400) as body, m.created_at, m.author_type, m.delivery->>'via' as via from messages m
                 where m.conversation_id = cv.id and m.visibility = 'public' and m.author_type <> 'system' order by m.created_at desc limit 1) lm on true
      left join lateral (select r.id, r.confidence, r.actions_taken from ai_resolutions r
                 where r.ticket_id = t.id::text and r.status = 'pending' order by r.created_at desc limit 1) p on true
      where t.workspace_id = ${this.workspaceId} and t.merged_into_ticket_id is null ${where}
      order by t.updated_at desc limit ${limit}`);
    const now = new Date();
    return result.rows.map((r) => toRow(r, now));
  }

  async rows(): Promise<DeskRow[]> {
    return this.select(this.db);
  }

  async search(words: string[]): Promise<DeskRow[]> {
    if (!words.length) return [];
    const likes = words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
    const each = (say: (like: string, i: number) => SQL, between: SQL): SQL => sql.join(likes.map(say), between);
    // Every mail is made searchable once, however many words there are. And first only which tickets: asked for the
    // newest 200 at once, Postgres goes through them one by one and takes ten times as long where few are found.
    const { rows } = await this.db.execute<{ id: string }>(sql`
      with mails as materialized (
        select conversation_id, array[${each((like) => sql`bool_or(text like ${like})`, sql`, `)}] as says
        from (select m.conversation_id, ${searchableSql(sql`m.body`)} as text from messages m where m.workspace_id = ${this.workspaceId}) m
        group by conversation_id having ${each((like) => sql`bool_or(text like ${like})`, sql` or `)}),
      about as materialized (
        select t.id, t.updated_at, concat_ws(E'\\n', t.subject, t.number, eo.names, c.name, coalesce(c.email, t.customer_email), o.name, tg.names) as text
        from tickets t
          left join customers c on c.id = t.requester_id
          left join organizations o on o.id = c.org_id
          left join (select internal_id, string_agg(external_id, E'\\n') as names from external_objects where workspace_id = ${this.workspaceId} and object_type = 'ticket' group by internal_id) eo on eo.internal_id = t.id
          left join (select tt.ticket_id, string_agg(g.name, E'\\n') as names from ticket_tags tt join tags g on g.id = tt.tag_id where g.workspace_id = ${this.workspaceId} group by tt.ticket_id) tg on tg.ticket_id = t.id
        where t.workspace_id = ${this.workspaceId} and t.merged_into_ticket_id is null),
      found as materialized (
        select distinct a.id, a.updated_at from (select id, updated_at, ${searchableSql(sql`text`)} as text from about) a
          left join conversations cv on cv.ticket_id = a.id and cv.kind = 'primary'
          left join mails on mails.conversation_id = cv.id
        where ${each((like, i) => sql`(a.text like ${like} or mails.says[${sql.raw(String(i + 1))}])`, sql` and `)})
      select id from found order by updated_at desc limit 200`);
    return rows.length ? this.select(this.db, sql`and t.id in ${rows.map((r) => r.id)}`, 200) : [];
  }

  private async resolve(db: Db, ref: string): Promise<string | null> {
    const key = ref.trim().replace(/^#/, '');
    if (UUID.test(key)) return key;
    const found = await db.execute<{ id: string }>(sql`
      select t.id from tickets t where t.workspace_id = ${this.workspaceId} and (
        t.id in (select internal_id from external_objects where workspace_id = ${this.workspaceId} and object_type = 'ticket' and external_id = ${key})
        or t.number::text = ${key} or left(t.id::text, 8) = ${key})
      limit 1`);
    return found.rows[0]?.id ?? null;
  }

  private async read(db: Db, id: string): Promise<DeskThread | null> {
    const [ticket] = await this.select(db, sql`and t.id = ${id}`, 1);
    if (!ticket) return null;
    // One after the other: a transaction has only one connection.
    const messages = await db.select({
      id: schema.messages.id, at: schema.messages.createdAt, authorType: schema.messages.authorType, authorId: schema.messages.authorId,
      authorName: schema.messages.authorName, approvedBy: schema.messages.approvedBy, delivery: schema.messages.delivery, body: schema.messages.body, visibility: schema.messages.visibility,
      mail: schema.messages.mail,
      attachments: sql<DeskMessage['attachments'] | null>`(select json_agg(json_strip_nulls(json_build_object('name', a.filename, 'url', a.storage_key, 'size', nullif(a.size, 0), 'type', a.content_type)) order by a.created_at)
        from attachments a where a.message_id = ${schema.messages.id})`,
      userName: schema.users.name, userEmail: schema.users.email, customerName: schema.customers.name, customerEmail: schema.customers.email,
    }).from(schema.messages)
      .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
      .leftJoin(schema.users, eq(schema.users.id, schema.messages.authorId))
      .leftJoin(schema.customers, eq(schema.customers.id, schema.messages.authorId))
      .where(and(eq(schema.conversations.ticketId, id), eq(schema.conversations.kind, 'primary')))
      .orderBy(asc(schema.messages.createdAt));
    const events = await db.select().from(schema.deskEvents).where(eq(schema.deskEvents.ticketId, id)).orderBy(asc(schema.deskEvents.seq));
    const proposals = await db.select().from(schema.aiResolutions)
      .where(and(eq(schema.aiResolutions.ticketId, id), eq(schema.aiResolutions.workspaceId, this.workspaceId),
        inArray(schema.aiResolutions.status, [...DECIDED])));
    const others = ticket.requester.id
      ? await this.select(db, sql`and t.requester_id = ${ticket.requester.id} and t.id <> ${id}`, 20)
      : [];

    return {
      ticket,
      messages: messages.map((m): DeskMessage => {
        const from = authorOf(m, ticket.requester.name);
        return {
          id: m.id, ticketId: id, at: iso(m.at), from, body: m.body,
          kind: from.kind === 'system' ? 'system' : m.visibility === 'internal' ? 'note' : 'reply',
          ...(m.approvedBy ? { approvedBy: m.approvedBy } : {}),
          ...(m.delivery ? { delivery: m.delivery as Delivery } : {}),
          ...(m.attachments ? { attachments: m.attachments } : {}),
          ...(m.mail ? { mail: m.mail as DeskMessage['mail'] } : {}),
        };
      }),
      events: events.map(toEvent),
      proposals: proposals.map(toProposal).sort((a, b) => (a.at < b.at ? 1 : -1)),
      others: others.map(({ id: other, number, subject, status, createdAt }) => ({ id: other, number, subject, status, createdAt }))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    };
  }

  async thread(ref: string): Promise<DeskThread | null> {
    const id = await this.resolve(this.db, ref);
    return id ? this.read(this.db, id) : null;
  }

  async transact(ref: string, plan: (thread: DeskThread) => Change | ActResult): Promise<ActResult | { change: Change; thread: DeskThread }> {
    const id = await this.resolve(this.db, ref);
    const missing: ActResult = { ok: false, code: 'not_found', error: `There is no ticket ${ref}.` };
    if (!id) return missing;
    try {
      return await this.db.transaction(async (tx) => {
        await tx.execute(sql`select 1 from tickets where id = ${id} and workspace_id = ${this.workspaceId} for update`);
        const before = await this.read(tx, id);
        if (!before) return missing;
        const planned = plan(before);
        if ('ok' in planned) return planned;
        await this.save(tx, before, planned);
        return { change: planned, thread: (await this.read(tx, id))! };
      });
    } catch (err) {
      if (err instanceof UnknownPerson) return { ok: false, code: 'invalid', error: `Nobody here is called ${err.message}.` };
      throw err;
    }
  }

  private async save(tx: Tx, before: DeskThread, change: Change): Promise<void> {
    const { ticketId, patch } = change;
    const at = new Date(change.at);
    const set: Partial<typeof schema.tickets.$inferInsert> = {};
    if (isNews(change)) set.updatedAt = at;
    if (patch?.status) {
      set.status = patch.status;
      set.closedAt = patch.status === 'closed' ? at : null;
    }
    if (patch?.priority) set.priority = patch.priority;
    if (patch?.assignee !== undefined) {
      set.agentAssignee = patch.assignee?.kind === 'agent' ? patch.assignee.name : null;
      set.assigneeId = patch.assignee?.kind === 'person' ? await this.userId(tx, patch.assignee) : null;
      if (patch.assignee?.kind === 'person' && !set.assigneeId) throw new UnknownPerson(patch.assignee.name);
    }
    if (patch?.claim !== undefined) set.claim = patch.claim;
    if (patch?.handoff !== undefined) set.handoff = patch.handoff;
    if (patch?.outgoing !== undefined) set.outgoing = patch.outgoing;
    if (Object.keys(set).length) await tx.update(schema.tickets).set(set).where(eq(schema.tickets.id, ticketId));
    if (patch?.customerName && before.ticket.requester.id) await tx.update(schema.customers).set({ name: patch.customerName }).where(eq(schema.customers.id, before.ticket.requester.id));
    if (patch?.tags) await this.setTags(tx, ticketId, before.ticket.tags, patch.tags);
    if (change.message) await this.addMessage(tx, change.message);
    if (change.delivered) await tx.update(schema.messages).set({ delivery: change.delivered.delivery }).where(eq(schema.messages.id, change.delivered.messageId));

    for (const p of change.proposals ?? []) {
      const detail: ProposalDetail = {
        actor: p.actor, reasons: p.reasons, sources: p.sources, doubt: p.doubt, edits: p.edits, decidedBy: p.decidedBy,
        replaced: p.state === 'replaced' || undefined, why: p.rejectedBecause,
      };
      const values = {
        suggestedReply: p.body,
        confidence: p.confidence,
        reasoning: p.reasons.join('\n'),
        kbArticlesUsed: p.sources.map((s) => s.id),
        actionsTaken: detail,
        status: p.state === 'waiting' ? 'pending' as const : p.state === 'sent' ? (p.sentBody ? 'edited' as const : 'approved' as const) : 'rejected' as const,
        finalReply: p.state === 'sent' ? p.sentBody ?? p.body : null,
        reviewedBy: p.decidedBy?.name ?? null,
        reviewedAt: p.decidedAt ?? null,
      };
      await tx.insert(schema.aiResolutions)
        .values({ id: p.id, workspaceId: this.workspaceId, ticketId, createdAt: new Date(p.at), provider: p.actor.name, ...values })
        .onConflictDoUpdate({ target: schema.aiResolutions.id, set: values });
    }
    await this.addEvents(tx, change.events);
  }

  private async addEvents(tx: Tx, events: DeskEvent[]): Promise<void> {
    if (!events.length) return;
    await tx.insert(schema.deskEvents).values(events.map(({ id, ticketId, type, actor, at, ...detail }) =>
      ({ id, ticketId, type, actor, detail, at: new Date(at), workspaceId: this.workspaceId })));
  }

  private async userId(db: Db, actor: Actor): Promise<string | null> {
    if (actor.id && UUID.test(actor.id)) return actor.id;
    const users = await db.select({ id: schema.users.id }).from(schema.users)
      .where(and(eq(schema.users.workspaceId, this.workspaceId), eq(schema.users.name, actor.name))).limit(1);
    return users[0]?.id ?? null;
  }

  private async addMessage(tx: Tx, message: DeskMessage, channel: typeof schema.conversations.$inferInsert['channelType'] = 'email'): Promise<void> {
    const at = new Date(message.at);
    const [known] = await tx.select({ id: schema.conversations.id }).from(schema.conversations)
      .where(and(eq(schema.conversations.ticketId, message.ticketId), eq(schema.conversations.kind, 'primary')))
      .orderBy(asc(schema.conversations.startedAt)).limit(1);
    const conversationId = known?.id ?? (await tx.insert(schema.conversations)
      .values({ ticketId: message.ticketId, workspaceId: this.workspaceId, channelType: channel, startedAt: at, lastActivityAt: at })
      .returning({ id: schema.conversations.id }))[0].id;
    if (known) await tx.update(schema.conversations).set({ lastActivityAt: at }).where(eq(schema.conversations.id, conversationId));
    const { from } = message;
    const authorId = from.kind === 'person' ? await this.userId(tx, from) : from.id && UUID.test(from.id) ? from.id : null;
    await tx.insert(schema.messages).values({
      id: message.id, conversationId, workspaceId: this.workspaceId, body: message.body, createdAt: at,
      authorType: from.kind === 'customer' ? 'customer' : from.kind === 'person' ? 'user' : from.kind === 'agent' ? 'bot' : 'system',
      authorId,
      // Without an account here the name is all there is: an agent, or somebody who wrote by mail.
      authorName: from.kind !== 'system' && !authorId ? from.name : null,
      mail: message.mail ?? null,
      approvedBy: message.approvedBy ?? null,
      delivery: message.delivery ?? null,
      visibility: message.kind === 'reply' ? 'public' : 'internal',
    });
    if (message.attachments?.length) {
      await tx.insert(schema.attachments).values(message.attachments.map((a, i) => ({
        ...(a.url?.startsWith(FILES) ? { id: a.url.slice(FILES.length) } : {}), messageId: message.id, workspaceId: this.workspaceId,
        filename: a.name, size: a.size ?? 0, contentType: a.type ?? null, storageKey: a.url ?? null, createdAt: new Date(at.getTime() + i),
      })));
    }
  }

  async keep(files: Array<{ id: string; bytes: Buffer }>): Promise<void> {
    const t = schema.fileContents;
    for (const { id, bytes } of files) await this.db.insert(t).values({ id, workspaceId: this.workspaceId, bytes }).onConflictDoNothing();
  }

  async file(id: string): Promise<{ name: string; type: string; bytes: Buffer } | null> {
    if (!UUID.test(id)) return null;
    const { attachments: a, fileContents: f } = schema;
    const [found] = await this.db.select({ name: a.filename, type: a.contentType, bytes: f.bytes }).from(a)
      .innerJoin(f, and(eq(f.id, a.id), eq(f.workspaceId, this.workspaceId))).where(and(eq(a.id, id), eq(a.workspaceId, this.workspaceId))).limit(1);
    return found ? { ...found, type: found.type ?? 'application/octet-stream' } : null;
  }

  private async setTags(tx: Tx, ticketId: string, before: string[], after: string[]): Promise<void> {
    const removed = before.filter((t) => !after.includes(t));
    const added = after.filter((t) => !before.includes(t));
    if (removed.length) {
      await tx.execute(sql`delete from ticket_tags using tags where tags.id = ticket_tags.tag_id and ticket_tags.ticket_id = ${ticketId}
        and tags.name in (${sql.join(removed.map((t) => sql`${t}`), sql`, `)})`);
    }
    for (const name of added) {
      const [tag] = await tx.select({ id: schema.tags.id }).from(schema.tags)
        .where(and(eq(schema.tags.workspaceId, this.workspaceId), eq(schema.tags.name, name))).limit(1);
      const tagId = tag?.id ?? (await tx.insert(schema.tags).values({ workspaceId: this.workspaceId, name }).returning({ id: schema.tags.id }))[0].id;
      await tx.insert(schema.ticketTags).values({ ticketId, tagId, workspaceId: this.workspaceId }).onConflictDoNothing();
    }
  }

  async create(input: NewTicket, actor: Actor, at: Date): Promise<DeskThread> {
    const { brought } = input;
    const { more, bytes } = unpack(brought);
    await this.keep(bytes);
    return this.db.transaction(async (tx) => {
      // One at a time per workspace, so that no number is given twice.
      await tx.execute(sql`select 1 from workspaces where id = ${this.workspaceId} for update`);
      const before = brought && await this.read(tx, brought.id);
      if (before) return before;
      const c = schema.customers;
      const { id: knownId } = input.requester;
      const phone = input.requester.phone?.trim() || null;
      const given = input.requester.email?.trim().toLowerCase() || null;
      const who = knownId && UUID.test(knownId) ? eq(c.id, knownId) : given ? sql`lower(${c.email}) = ${given}` : null;
      const [known] = who ? await tx.select({ id: c.id, name: c.name, email: c.email, phone: c.phone }).from(c).where(and(eq(c.workspaceId, this.workspaceId), who)).limit(1) : [];
      const email = known?.email ?? given;
      const name = calledNow(known?.name, input.requester.name) ?? email ?? 'Unknown';
      const customerId = known?.id ?? (await tx.insert(c).values({ workspaceId: this.workspaceId, name, email, phone }).returning({ id: c.id }))[0].id;
      const learnt = { ...(phone && !known?.phone ? { phone } : {}), ...(isNoName(known?.name) && !isNoName(name) ? { name } : {}) };
      if (known && Object.keys(learnt).length) await tx.update(c).set(learnt).where(eq(c.id, known.id));
      const numbered = await tx.execute<{ next: number }>(sql`
        select greatest(1000, coalesce((select max(number) from tickets where workspace_id = ${this.workspaceId}), 0),
          coalesce((select max(external_id::bigint) from external_objects where workspace_id = ${this.workspaceId} and object_type = 'ticket' and external_id ~ '^[0-9]{1,9}$'), 0))::int + 1 as next`);
      const id = brought?.id ?? newId();
      const channel = schema.channelTypeEnum.enumValues.find((c) => c === (input.channel === 'form' ? 'web' : input.channel)) ?? 'web';
      await tx.insert(schema.tickets).values({
        id, workspaceId: this.workspaceId, requesterId: customerId, customerEmail: email, subject: input.subject.trim(), description: input.body.trim(),
        priority: input.priority ?? 'normal', status: 'open', source: null, number: numbered.rows[0].next, createdAt: at, updatedAt: at,
        agentAssignee: input.assignee?.kind === 'agent' ? input.assignee.name : null,
        assigneeId: input.assignee?.kind === 'person' ? await this.userId(tx, input.assignee) : null,
      });
      const message: DeskMessage = { id: brought?.id ?? newId(), ticketId: id, at: at.toISOString(), kind: 'reply', body: input.body.trim(), from: { kind: 'customer', name, id: customerId }, ...more };
      await this.addMessage(tx, message, channel);
      if (input.tags?.length) await this.setTags(tx, id, [], input.tags);
      await this.addEvents(tx, [{ id: newId(), ticketId: id, at: at.toISOString(), actor, type: 'created', messageId: message.id }]);
      return (await this.read(tx, id))!;
    });
  }

  async receive(ref: string, body: string, at: Date, brought?: Brought): Promise<DeskThread | null> {
    await this.keep(unpack(brought).bytes);
    const done = await this.transact(ref, (thread) => planReceived(thread, body, at, brought));
    return 'thread' in done ? done.thread : done.ok ? this.thread(ref) : null;
  }

  async mergedInto(ticketId: string): Promise<string | null> {
    const t = schema.tickets;
    const [found] = await this.db.select({ into: t.mergedIntoTicketId }).from(t).where(and(eq(t.workspaceId, this.workspaceId), eq(t.id, ticketId)));
    return found?.into ?? null;
  }

  async people(): Promise<Teammate[]> {
    const [users, agents] = await Promise.all([
      this.db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, status: schema.users.status }).from(schema.users)
        .where(and(eq(schema.users.workspaceId, this.workspaceId), inArray(schema.users.status, ['active', 'invited']))),
      this.db.execute<{ name: string }>(sql`select distinct agent_assignee as name from tickets where workspace_id = ${this.workspaceId} and agent_assignee is not null
        union select distinct actor->>'name' from desk_events where workspace_id = ${this.workspaceId} and actor->>'kind' = 'agent' limit 50`),
    ]);
    return [
      ...users.map((u): Teammate => ({ kind: 'person', id: u.id, name: u.name || u.email || 'Teammate', ...(u.status === 'invited' ? { invited: true } : {}) })),
      ...agents.rows.map((a): Actor => ({ kind: 'agent', name: a.name })),
    ];
  }

  async articles(): Promise<Article[]> {
    return (await this.library()).filter((a) => a.visibility !== 'draft');
  }

  async library(): Promise<Article[]> {
    const t = schema.kbArticles;
    const rows = await this.db.select({ id: t.id, title: t.title, body: t.body, path: t.categoryPath, visibility: t.visibility, status: t.status, updatedAt: t.updatedAt })
      .from(t).where(eq(t.workspaceId, this.workspaceId));
    return rows.map((a): Article => ({
      id: a.id, title: a.title, body: a.body, category: a.path?.join(' / ') ?? '', updatedAt: iso(a.updatedAt),
      visibility: a.status === 'draft' || a.visibility === 'draft' ? 'draft' : a.visibility === 'internal' || a.path?.[0] === HOUSE_RULES ? 'internal' : 'public',
    }));
  }

  async saveArticle(a: Article): Promise<void> {
    const t = schema.kbArticles;
    const values = {
      title: a.title, body: a.body, categoryPath: a.category ? a.category.split(' / ') : [], updatedAt: new Date(),
      visibility: a.visibility ?? 'public', status: a.visibility === 'draft' ? 'draft' : 'published',
    };
    await this.db.insert(t).values({ id: a.id, workspaceId: this.workspaceId, source: null, ...values })
      .onConflictDoUpdate({ target: t.id, set: values, setWhere: eq(t.workspaceId, this.workspaceId) });
  }

  async removeArticle(id: string): Promise<void> {
    if (!UUID.test(id)) return;
    await this.db.delete(schema.kbArticles).where(and(eq(schema.kbArticles.id, id), eq(schema.kbArticles.workspaceId, this.workspaceId)));
  }

  async customers(): Promise<Requester[]> {
    const t = schema.customers;
    const rows = await this.db.select({ id: t.id, name: t.name, email: t.email, phone: t.phone, plan: t.plan, company: schema.organizations.name })
      .from(t).leftJoin(schema.organizations, eq(schema.organizations.id, t.orgId)).where(eq(t.workspaceId, this.workspaceId));
    return rows.map((c): Requester => ({
      id: c.id, name: c.name.trim() || c.email || 'Unknown',
      ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}), ...(c.company ? { company: c.company } : {}), ...(c.plan ? { plan: c.plan } : {}),
    }));
  }

  async rules(): Promise<Rule[]> {
    const t = schema.rules;
    const rows = await this.db.select().from(t).where(eq(t.workspaceId, this.workspaceId)).orderBy(asc(t.executionOrder), asc(t.createdAt));
    return rows.map((r): Rule => ({
      id: r.id, type: r.type, name: r.name, enabled: r.enabled, workspaceId: r.workspaceId,
      conditions: (r.conditions ?? {}) as Rule['conditions'], actions: (r.actions ?? []) as Rule['actions'],
    }));
  }

  async saveRule(r: Rule): Promise<void> {
    const t = schema.rules;
    const values = { name: r.name, type: r.type, enabled: r.enabled, conditions: r.conditions, actions: r.actions, updatedAt: new Date() };
    await this.db.insert(t).values({ id: r.id, workspaceId: this.workspaceId, source: null, ...values })
      .onConflictDoUpdate({ target: t.id, set: values, setWhere: eq(t.workspaceId, this.workspaceId) });
  }

  async removeRule(id: string): Promise<void> {
    if (!UUID.test(id)) return;
    await this.db.delete(schema.rules).where(and(eq(schema.rules.id, id), eq(schema.rules.workspaceId, this.workspaceId)));
  }

  async activity(since: Date): Promise<Activity> {
    const { messages: m, conversations: c, tickets: t, users, customers, aiResolutions: p, deskEvents: e } = schema;
    const [messages, events, proposals] = await Promise.all([
      this.db.select({
        ticketId: c.ticketId, at: m.createdAt, visibility: m.visibility, approvedBy: m.approvedBy, authorType: m.authorType, authorId: m.authorId, authorName: m.authorName,
        userName: users.name, userEmail: users.email, customerName: customers.name, customerEmail: customers.email,
      }).from(m)
        .innerJoin(c, eq(c.id, m.conversationId)).innerJoin(t, eq(t.id, c.ticketId))
        .leftJoin(users, eq(users.id, m.authorId)).leftJoin(customers, eq(customers.id, m.authorId))
        .where(and(eq(t.workspaceId, this.workspaceId), eq(c.kind, 'primary'), inArray(t.id,
          this.db.select({ id: c.ticketId }).from(c).innerJoin(m, eq(m.conversationId, c.id)).where(gte(m.createdAt, since)))))
        .orderBy(asc(m.createdAt)),
      this.db.select().from(e).where(and(eq(e.workspaceId, this.workspaceId), gte(e.at, since))).orderBy(asc(e.seq)),
      this.db.select().from(p).where(and(eq(p.workspaceId, this.workspaceId), inArray(p.status, [...DECIDED]),
        or(gte(p.createdAt, since), gte(p.reviewedAt, since.toISOString())))),
    ]);
    return {
      messages: messages.map((r) => {
        const from = authorOf(r);
        return {
          ticketId: r.ticketId, at: iso(r.at), from, kind: from.kind === 'system' ? 'system' : r.visibility === 'internal' ? 'note' : 'reply',
          ...(r.approvedBy ? { approvedBy: r.approvedBy } : {}),
        };
      }),
      events: events.map(toEvent),
      proposals: proposals.map(toProposal),
    };
  }

  async policy(): Promise<Policy> {
    const [[config], targets] = await Promise.all([
      this.db.select({ mode: schema.aiAgentConfigs.mode, threshold: schema.aiAgentConfigs.confidenceThreshold })
        .from(schema.aiAgentConfigs).where(eq(schema.aiAgentConfigs.workspaceId, this.workspaceId)).limit(1),
      this.db.select({ priority: schema.slaPolicies.priority, minutes: schema.slaPolicies.responseTime }).from(schema.slaPolicies)
        .where(and(eq(schema.slaPolicies.workspaceId, this.workspaceId), eq(schema.slaPolicies.enabled, true))),
    ]);
    const replyWithin = { ...DEFAULT_POLICY.replyWithin };
    for (const { priority, minutes } of targets) if (priority && minutes) replyWithin[priority] = minutes;
    return { ...(config ? { mode: config.mode === 'auto' ? 'send' : 'propose', minConfidence: config.threshold } : DEFAULT_POLICY), replyWithin };
  }

  async setPolicy({ mode, minConfidence, replyWithin }: Policy): Promise<void> {
    const values = { mode: mode === 'send' ? 'auto' as const : 'approve' as const, confidenceThreshold: minConfidence };
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.aiAgentConfigs).values({ workspaceId: this.workspaceId, ...values })
        .onConflictDoUpdate({ target: schema.aiAgentConfigs.workspaceId, set: values });
      if (!replyWithin) return;
      const t = schema.slaPolicies;
      for (const priority of PRIORITIES) {
        const target = { responseTime: replyWithin[priority], targets: { firstResponse: replyWithin[priority] }, updatedAt: new Date() };
        const known = await tx.update(t).set(target).where(and(eq(t.workspaceId, this.workspaceId), eq(t.priority, priority))).returning({ id: t.id });
        if (!known.length) await tx.insert(t).values({ workspaceId: this.workspaceId, name: priority, priority, schedules: { conditions: { priority: [priority] } }, ...target });
      }
    });
  }

  /** Follows both the desk's own events and tickets that other parts (sync, portal) touched. */
  async changes(cursor: string | null): Promise<Changes> {
    const head = (await this.db.execute<{ seq: string; touched: string | null; total: string }>(sql`
      select (select coalesce(max(seq), 0) from desk_events where workspace_id = ${this.workspaceId}) as seq,
        (select max(updated_at) from tickets where workspace_id = ${this.workspaceId}) as touched,
        (select count(*) from tickets where workspace_id = ${this.workspaceId}) as total`)).rows[0];
    const touched = head.touched ? new Date(head.touched).getTime() : 0;
    const here = `${head.seq}:${touched}:${head.total}`;
    if (!cursor) return { cursor: here, rows: [] };
    if (cursor === here) return { cursor: here, rows: [] };
    const [seq, since, total] = cursor.split(':').map(Number);
    if (![seq, since, total].every(Number.isFinite) || Math.abs(Number(head.total) - total) > 200) return { cursor: here, rows: [], reset: true };
    const rows = await this.select(this.db, sql`and (t.updated_at > ${new Date(since)} or t.id in
      (select ticket_id from desk_events where workspace_id = ${this.workspaceId} and seq > ${seq}))`, 501);
    // An import brings old tickets, taking it out makes some disappear: neither shows in `updated_at`.
    const more = Number(head.total) - total;
    if (rows.length > 500 || more < 0 || more > rows.length) return { cursor: here, rows: [], reset: true };
    const merged = await this.db.execute<{ id: string }>(sql`
      select id from tickets where workspace_id = ${this.workspaceId} and merged_into_ticket_id is not null and updated_at > ${new Date(since)}`);
    return { cursor: here, rows, ...(merged.rows.length ? { gone: merged.rows.map((r) => r.id) } : {}) };
  }
}
