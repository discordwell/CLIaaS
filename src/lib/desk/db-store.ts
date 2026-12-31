/** The desk in Postgres: one workspace of a hosted or self-run installation. */

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDb } from '@/db';
import * as schema from '@/db/schema';
import { DEFAULT_POLICY } from './file-store';
import { snippetOf } from './fold';
import { liveClaim, newId, planReceived } from './plan';
import type {
  ActResult, Actor, Article, Change, Changes, Claim, DeskEvent, DeskMessage, DeskRow, DeskStore, DeskThread, Edits, Handoff,
  NewTicket, Policy, Priority, Proposal, Source, Status,
} from './types';

type Tx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
type Db = AppDb | Tx;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const iso = (value: string | Date): string => (value instanceof Date ? value : new Date(value)).toISOString();

interface RowRecord extends Record<string, unknown> {
  id: string; subject: string; status: Status; priority: Priority; source: string | null; number: number | null; external: string | null;
  created_at: string; updated_at: string; agent_assignee: string | null; claim: Claim | null; handoff: Handoff | null;
  user_id: string | null; user_name: string | null; user_email: string | null;
  customer_id: string | null; customer_name: string | null; customer_email: string | null; company: string | null; plan: string | null;
  tags: string[] | null; channel: string | null; messages: number;
  last_body: string | null; last_at: string | null; last_author: string | null; waiting_since: string | null;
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
      name: r.customer_name || r.customer_email || 'Unknown',
      ...(r.customer_email ? { email: r.customer_email } : {}),
      ...(r.company ? { company: r.company } : {}),
      ...(r.plan ? { plan: r.plan } : {}),
    },
    tags: r.tags ?? [],
    source: r.external ? r.source : null,
    channel: r.channel ?? 'email',
    createdAt,
    updatedAt: iso(r.updated_at),
    lastAt: r.last_at ? iso(r.last_at) : createdAt,
    lastFrom: r.last_author ? (r.last_author === 'customer' ? 'customer' : 'us') : null,
    waitingSince: r.waiting_since ? iso(r.waiting_since) : null,
    snippet: snippetOf(r.last_body ?? ''),
    messages: Number(r.messages),
    proposal: r.proposal_id ? { id: r.proposal_id, confidence: r.confidence ?? 0, actor: r.proposal_detail?.actor ?? DEFAULT_AGENT } : null,
    claim: liveClaim(r.claim, now),
    handoff: r.handoff,
  };
}

class UnknownPerson extends Error {}

export class DbStore implements DeskStore {
  readonly kind = 'database' as const;

  constructor(private readonly db: AppDb, private readonly workspaceId: string) {}

  private async select(db: Db, where = sql``, limit = 20_000): Promise<DeskRow[]> {
    const result = await db.execute<RowRecord>(sql`
      select t.id, t.subject, t.status, t.priority, t.source, t.number, t.created_at, t.updated_at, t.agent_assignee, t.claim, t.handoff,
        eo.external_id as external,
        u.id as user_id, u.name as user_name, u.email as user_email,
        c.id as customer_id, c.name as customer_name, coalesce(c.email, t.customer_email) as customer_email, c.plan, o.name as company,
        tg.tags, cv.channel_type as channel, coalesce(mc.n, 0)::int as messages,
        lm.body as last_body, lm.created_at as last_at, lm.author_type as last_author,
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
      left join (select internal_id, min(external_id) as external_id from external_objects
                 where workspace_id = ${this.workspaceId} and object_type = 'ticket' group by internal_id) eo on eo.internal_id = t.id
      left join lateral (select array_agg(g.name order by g.name) as tags from ticket_tags tt join tags g on g.id = tt.tag_id where tt.ticket_id = t.id) tg on true
      left join lateral (select id, channel_type from conversations where ticket_id = t.id and kind = 'primary' order by started_at limit 1) cv on true
      left join lateral (select count(*) as n from messages m where m.conversation_id = cv.id) mc on true
      left join lateral (select left(m.body, 400) as body, m.created_at, m.author_type from messages m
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
    const [messages, events, proposals, others] = await Promise.all([
      db.select({
        id: schema.messages.id, at: schema.messages.createdAt, authorType: schema.messages.authorType, authorId: schema.messages.authorId,
        authorName: schema.messages.authorName, approvedBy: schema.messages.approvedBy, body: schema.messages.body, visibility: schema.messages.visibility,
        attachments: sql<DeskMessage['attachments'] | null>`(select json_agg(json_strip_nulls(json_build_object('name', a.filename, 'url', a.storage_key, 'size', nullif(a.size, 0), 'type', a.content_type)) order by a.created_at)
          from attachments a where a.message_id = ${schema.messages.id})`,
        userName: schema.users.name, userEmail: schema.users.email, customerName: schema.customers.name, customerEmail: schema.customers.email,
      }).from(schema.messages)
        .innerJoin(schema.conversations, eq(schema.conversations.id, schema.messages.conversationId))
        .leftJoin(schema.users, eq(schema.users.id, schema.messages.authorId))
        .leftJoin(schema.customers, eq(schema.customers.id, schema.messages.authorId))
        .where(and(eq(schema.conversations.ticketId, id), eq(schema.conversations.kind, 'primary')))
        .orderBy(asc(schema.messages.createdAt)),
      db.select().from(schema.deskEvents).where(eq(schema.deskEvents.ticketId, id)).orderBy(asc(schema.deskEvents.seq)),
      db.select().from(schema.aiResolutions)
        .where(and(eq(schema.aiResolutions.ticketId, id), eq(schema.aiResolutions.workspaceId, this.workspaceId),
          inArray(schema.aiResolutions.status, ['pending', 'approved', 'edited', 'auto_resolved', 'rejected']))),
      ticket.requester.id
        ? this.select(db, sql`and t.requester_id = ${ticket.requester.id} and t.id <> ${id}`, 20)
        : Promise.resolve([]),
    ]);

    return {
      ticket,
      messages: messages.map((m): DeskMessage => {
        const from: Actor =
          m.authorType === 'customer' ? { kind: 'customer', name: m.customerName || m.customerEmail || ticket.requester.name, ...(m.authorId ? { id: m.authorId } : {}) }
            : m.authorType === 'bot' ? { kind: 'agent', name: m.authorName ?? DEFAULT_AGENT.name }
              : m.authorType === 'system' ? { kind: 'system', name: 'System' }
                : { kind: 'person', name: m.userName || m.userEmail || 'Teammate', ...(m.authorId ? { id: m.authorId } : {}) };
        return {
          id: m.id, ticketId: id, at: iso(m.at), from, body: m.body,
          kind: m.authorType === 'system' ? 'system' : m.visibility === 'internal' ? 'note' : 'reply',
          ...(m.approvedBy ? { approvedBy: m.approvedBy } : {}),
          ...(m.attachments ? { attachments: m.attachments } : {}),
        };
      }),
      events: events.map((e) => ({ id: e.id, ticketId: id, at: iso(e.at), type: e.type, actor: e.actor, ...(e.detail as object) }) as DeskEvent),
      proposals: proposals.map((r): Proposal => {
        const detail = (r.actionsTaken ?? {}) as ProposalDetail;
        return {
          id: r.id, ticketId: id, at: iso(r.createdAt), actor: detail.actor ?? DEFAULT_AGENT, body: r.suggestedReply,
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
      }).sort((a, b) => (a.at < b.at ? 1 : -1)),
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
    if (change.message || change.events.some((e) => e.type !== 'claim' && e.type !== 'release')) set.updatedAt = at;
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
    if (Object.keys(set).length) await tx.update(schema.tickets).set(set).where(eq(schema.tickets.id, ticketId));
    if (patch?.tags) await this.setTags(tx, ticketId, before.ticket.tags, patch.tags);
    if (change.message) await this.addMessage(tx, change.message);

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
    await tx.insert(schema.messages).values({
      id: message.id, conversationId, workspaceId: this.workspaceId, body: message.body, createdAt: at,
      authorType: from.kind === 'customer' ? 'customer' : from.kind === 'person' ? 'user' : from.kind === 'agent' ? 'bot' : 'system',
      authorId: from.kind === 'person' ? await this.userId(tx, from) : from.id && UUID.test(from.id) ? from.id : null,
      authorName: from.kind === 'agent' ? from.name : null,
      approvedBy: message.approvedBy ?? null,
      visibility: message.kind === 'note' ? 'internal' : 'public',
    });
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
    return this.db.transaction(async (tx) => {
      // One at a time per workspace, so that no number is given twice.
      await tx.execute(sql`select 1 from workspaces where id = ${this.workspaceId} for update`);
      const email = input.requester.email?.trim().toLowerCase() || null;
      const [known] = email
        ? await tx.select({ id: schema.customers.id, name: schema.customers.name }).from(schema.customers)
          .where(and(eq(schema.customers.workspaceId, this.workspaceId), sql`lower(${schema.customers.email}) = ${email}`)).limit(1)
        : [];
      const name = input.requester.name?.trim() || known?.name || email || 'Unknown';
      const customerId = known?.id ?? (await tx.insert(schema.customers)
        .values({ workspaceId: this.workspaceId, name, email }).returning({ id: schema.customers.id }))[0].id;
      const numbered = await tx.execute<{ next: number }>(sql`
        select greatest(1000, coalesce((select max(number) from tickets where workspace_id = ${this.workspaceId}), 0),
          coalesce((select max(external_id::bigint) from external_objects where workspace_id = ${this.workspaceId} and object_type = 'ticket' and external_id ~ '^[0-9]{1,9}$'), 0))::int + 1 as next`);
      const id = newId();
      const channel = schema.channelTypeEnum.enumValues.find((c) => c === (input.channel === 'form' ? 'web' : input.channel)) ?? 'web';
      await tx.insert(schema.tickets).values({
        id, workspaceId: this.workspaceId, requesterId: customerId, customerEmail: email, subject: input.subject.trim(), description: input.body.trim(),
        priority: input.priority ?? 'normal', status: 'open', source: null, number: numbered.rows[0].next, createdAt: at, updatedAt: at,
        agentAssignee: input.assignee?.kind === 'agent' ? input.assignee.name : null,
        assigneeId: input.assignee?.kind === 'person' ? await this.userId(tx, input.assignee) : null,
      });
      const message: DeskMessage = { id: newId(), ticketId: id, at: at.toISOString(), kind: 'reply', body: input.body.trim(), from: { kind: 'customer', name, id: customerId } };
      await this.addMessage(tx, message, channel);
      if (input.tags?.length) await this.setTags(tx, id, [], input.tags);
      await this.addEvents(tx, [{ id: newId(), ticketId: id, at: at.toISOString(), actor, type: 'created', messageId: message.id }]);
      return (await this.read(tx, id))!;
    });
  }

  async receive(ref: string, body: string, at: Date): Promise<DeskThread | null> {
    const done = await this.transact(ref, (thread) => planReceived(thread, body, at));
    return 'thread' in done ? done.thread : null;
  }

  async people(): Promise<Actor[]> {
    const [users, agents] = await Promise.all([
      this.db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users)
        .where(and(eq(schema.users.workspaceId, this.workspaceId), eq(schema.users.status, 'active'))),
      this.db.execute<{ name: string }>(sql`select distinct agent_assignee as name from tickets where workspace_id = ${this.workspaceId} and agent_assignee is not null
        union select distinct actor->>'name' from desk_events where workspace_id = ${this.workspaceId} and actor->>'kind' = 'agent' limit 50`),
    ]);
    return [
      ...users.map((u): Actor => ({ kind: 'person', id: u.id, name: u.name || u.email || 'Teammate' })),
      ...agents.rows.map((a): Actor => ({ kind: 'agent', name: a.name })),
    ];
  }

  async articles(): Promise<Article[]> {
    const rows = await this.db.select({ id: schema.kbArticles.id, title: schema.kbArticles.title, body: schema.kbArticles.body, path: schema.kbArticles.categoryPath, visibility: schema.kbArticles.visibility })
      .from(schema.kbArticles).where(eq(schema.kbArticles.workspaceId, this.workspaceId));
    return rows.filter((a) => a.visibility !== 'draft').map((a) => ({ id: a.id, title: a.title, body: a.body, category: a.path?.join(' / ') ?? '' }));
  }

  async policy(): Promise<Policy> {
    const [config] = await this.db.select({ mode: schema.aiAgentConfigs.mode, threshold: schema.aiAgentConfigs.confidenceThreshold })
      .from(schema.aiAgentConfigs).where(eq(schema.aiAgentConfigs.workspaceId, this.workspaceId)).limit(1);
    return config ? { mode: config.mode === 'auto' ? 'send' : 'propose', minConfidence: config.threshold } : DEFAULT_POLICY;
  }

  async setPolicy(policy: Policy): Promise<void> {
    const values = { mode: policy.mode === 'send' ? 'auto' as const : 'approve' as const, confidenceThreshold: policy.minConfidence };
    await this.db.insert(schema.aiAgentConfigs).values({ workspaceId: this.workspaceId, ...values })
      .onConflictDoUpdate({ target: schema.aiAgentConfigs.workspaceId, set: values });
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
