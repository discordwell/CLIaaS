/** The desk everybody works at: rules (plan.ts) + storage + what leaves the house (deliver.ts). */

import { deliverReply, mirror, route, type Way } from './deliver';
import { searchWords } from './searchable';
import { isDue, newId, planChange, planHeldBack } from './plan';
import { runRules, type RuleMoment } from './rules';
import { countStats, type Stats } from './stats';
import type {
  Action, ActResult, Actor, Article, Changes, Delivery, DeskMessage, DeskRow, DeskStore, DeskThread, Edits, NewTicket, Outgoing, Policy, Status, Teammate,
} from './types';

/** An answer still here so long after its time: the program that should have sent it is gone. */
const LEFT_BEHIND_MS = 2_000;

export interface DeskOptions extends Way {
  /** Who acts when nobody else is named. */
  me: Actor;
  /** Tell webhooks, automation rules and the rest of the program. Off for sample desks. */
  announce?: boolean;
}

export class Desk {
  constructor(readonly store: DeskStore, readonly options: DeskOptions) {}

  get me(): Actor {
    return this.options.me;
  }

  get sample(): boolean {
    return this.options.sample;
  }

  async rows(): Promise<DeskRow[]> {
    const rows = await this.store.rows();
    return (await this.sendLeftBehind(rows)) ? this.store.rows() : rows;
  }

  async thread(ref: string): Promise<DeskThread | null> {
    let thread = await this.store.thread(ref);
    if (thread && await this.sendLeftBehind([thread.ticket])) thread = await this.store.thread(ref);
    return thread && { ...thread, sends: await route(thread.ticket, this.options) };
  }

  /** What another program took on and did not get to do. Whoever looks at the desk does it. */
  private async sendLeftBehind(rows: DeskRow[]): Promise<boolean> {
    const left = rows.filter((t) => t.outgoing && isDue(t.outgoing, Date.now() - LEFT_BEHIND_MS));
    for (const t of left) {
      try {
        await this.send(t.id, t.outgoing!);
      } catch (err) {
        // The desk can be read all the same, and the next one who looks tries again.
        console.error('[desk] an answer could not be sent yet', err);
      }
    }
    return left.length > 0;
  }

  private sending: Promise<unknown> = Promise.resolve();

  /** One after the other: forty approved drafts are not forty mails at the same moment. */
  private sendLater(ticketId: string, out: Outgoing): void {
    setTimeout(() => {
      this.sending = this.sending.then(() => this.send(ticketId, out)).catch((err) => console.error('[desk] an answer could not be sent yet', err));
    }, Math.max(0, Date.parse(out.goesAt) - Date.now()) + 5);
  }

  private send(ticketId: string, { id, action, actor }: Outgoing): Promise<ActResult> {
    return this.act(ticketId, { ...action, hold: { id, seconds: 0 } }, actor);
  }

  /** Where an answer would go, known before it is stored: if the program is stopped in between, the message says so. */
  private async way(ref: string): Promise<Delivery | undefined> {
    const ticket = this.sample ? undefined : (await this.store.thread(ref))?.ticket;
    if (!this.sample && !ticket) return undefined;
    const to: Pick<Delivery, 'via' | 'to'> = ticket ? await route(ticket, this.options) : { via: 'here' };
    return to.via === 'here' ? { ...to, ok: true } : to;
  }

  search(query: string): Promise<DeskRow[]> {
    return this.store.search(searchWords(query).slice(0, 8));
  }

  articles(): Promise<Article[]> {
    return this.store.articles();
  }

  policy(): Promise<Policy> {
    return this.store.policy();
  }

  setPolicy(policy: Policy): Promise<void> {
    return this.store.setPolicy(policy);
  }

  changes(cursor: string | null): Promise<Changes> {
    return this.store.changes(cursor);
  }

  /** How the desk did in the last days, counted in the calendar of whoever asks. */
  async stats(days: number, timeZone: string, now = new Date()): Promise<Stats> {
    const [rows, policy, activity] = await Promise.all([
      this.rows(), this.policy(), this.store.activity(new Date(now.getTime() - (days + 1) * 86_400_000)),
    ]);
    return countStats({ rows, activity, days, timeZone, now, replyWithin: policy.replyWithin });
  }

  /** Teammates and agents, the one asking first. */
  async people(): Promise<Teammate[]> {
    const seen = new Set<string>();
    return [this.me, ...(await this.store.people())].filter((p) => {
      const key = `${p.kind}:${p.name}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  async create(input: NewTicket, actor: Actor = this.me): Promise<DeskThread> {
    const thread = await this.store.create(input, actor, new Date());
    await this.tell('ticket.created', thread.ticket, { description: input.body });
    const changed = await this.applyRules(thread.ticket.id, 'create', input.body);
    return changed ? (await this.store.thread(changed.id)) ?? thread : thread;
  }

  async receive(ref: string, body: string): Promise<DeskThread | null> {
    const thread = await this.store.receive(ref, body, new Date());
    if (!thread) return null;
    await this.tell('message.created', thread.ticket, { body, authorType: 'customer' });
    const changed = await this.applyRules(thread.ticket.id, 'reply', body);
    return changed ? (await this.store.thread(changed.id)) ?? thread : thread;
  }

  async act(ref: string, action: Action, actor: Actor = this.me): Promise<ActResult> {
    const answers = action.type === 'reply' || action.type === 'approve';
    const [policy, way] = await Promise.all([this.store.policy(), answers ? this.way(ref) : undefined]);
    const done = await this.store.transact(ref, (thread) => {
      const planned = planChange(thread, action, actor, policy, new Date());
      if (way && 'message' in planned && planned.message?.kind === 'reply') planned.message.delivery ??= way;
      return planned;
    });
    if (!('change' in done)) {
      if (!done.ok && answers && action.hold) {
        const { id } = action.hold;
        await this.store.transact(ref, (thread) => planHeldBack(thread, id, done.error, new Date()));
      }
      return done;
    }

    const { change, thread } = done;
    const { ticket } = thread;
    // An agent's reply becomes a proposal when a person has to look first.
    const proposal = change.proposals?.find((p) => p.state === 'waiting');
    const result: Extract<ActResult, { ok: true }> = {
      ok: true, did: proposal ? 'propose' : change.patch?.outgoing ? 'hold' : action.type, ticket, events: change.events,
      ...(change.message ? { message: change.message } : {}),
      ...(proposal ? { proposal } : {}),
    };

    if (change.patch?.outgoing) this.sendLater(ticket.id, change.patch.outgoing);

    const moved = change.events.filter((e) => e.type === 'status' || e.type === 'priority' || e.type === 'tags' || e.type === 'assign');
    const edits: Edits = {
      ...(change.patch?.status ? { status: ticket.status as Status } : {}),
      ...(change.patch?.priority ? { priority: ticket.priority } : {}),
      ...(change.patch?.tags ? { addTags: ticket.tags } : {}),
    };
    let failed: string | null = null;
    const sent = change.message?.delivery;
    if (change.message && sent) {
      result.delivery = sent.ok ? sent : await deliverReply(ticket, change.message.body, change.message.from.name, this.options);
      failed = result.delivery.ok ? null : result.delivery.error ?? 'It did not go out.';
    } else if (change.message?.kind === 'note') {
      failed = await mirror(ticket, { note: change.message.body }, this.options);
    }
    if (moved.length) failed = (await mirror(ticket, { edits }, this.options)) ?? failed;
    const outcome = result.delivery === sent ? undefined : result.delivery;
    if (failed || outcome) {
      const why = failed;
      await this.store.transact(ticket.id, ({ ticket: t }) => ({
        id: newId(), ticketId: t.id, at: new Date().toISOString(),
        events: why ? [{ id: newId(), ticketId: t.id, at: new Date().toISOString(), actor: { kind: 'system', name: 'CLIaaS' }, type: 'delivery_failed', why }] : [],
        ...(outcome ? { delivered: { messageId: change.message!.id, delivery: outcome } } : {}),
      }));
    }

    if (change.message) {
      await this.tell('message.created', ticket, {
        messageId: change.message.id, body: change.message.body, isNote: change.message.kind === 'note',
        visibility: change.message.kind === 'note' ? 'internal' : 'public', authorType: actor.kind === 'agent' || change.message.from.kind === 'agent' ? 'bot' : 'user',
      });
    }
    if (change.message?.kind === 'note') await this.tellNamed(change.message, actor);
    if (moved.length) {
      const was = (type: string) => change.events.find((e) => e.type === type)?.from ?? undefined;
      await this.tell('ticket.updated', ticket, { previousStatus: was('status'), previousPriority: was('priority'), previousAssignee: was('assign') });
      // Rules do not set off rules: two of them could go on for ever.
      if (actor.kind !== 'rule') {
        const changed = await this.applyRules(ticket.id, 'update', change.message?.body ?? '', { status: was('status'), priority: was('priority'), assignee: was('assign') });
        if (changed) result.ticket = changed;
      }
      if (change.patch?.status === 'solved' || change.patch?.status === 'closed') await this.tell('ticket.resolved', ticket, {});
    }
    return result;
  }

  private async applyRules(ref: string, event: RuleMoment, text: string, was?: Parameters<typeof runRules>[4]): Promise<DeskRow | null> {
    try {
      return await runRules(this, ref, event, text, was);
    } catch (err) {
      // What set the rule off has happened and stays; the ticket is just not changed any further.
      console.error('[desk] a rule failed', err);
      return null;
    }
  }

  /** Teammates named in a note as `@Name` get a notification. */
  private async tellNamed(note: DeskMessage, author: Actor): Promise<void> {
    const { workspaceId } = this.options;
    if (!workspaceId || !note.body.includes('@')) return;
    const named = (await this.store.people()).filter((p) => p.kind === 'person' && p.id && p.id !== author.id && note.body.includes(`@${p.name}`));
    if (!named.length) return;
    const { notifyMentioned } = await import('../mentions');
    await notifyMentioned({ messageId: note.id, ticketId: note.ticketId, body: note.body, userIds: named.map((p) => p.id!), user: { name: author.name, email: '', workspaceId } });
  }

  /** What is stored stays stored when nobody can be told: an error here would be taken for "not done", and it would be done twice. */
  private async tell(event: 'ticket.created' | 'ticket.updated' | 'ticket.resolved' | 'message.created', ticket: DeskRow, more: Record<string, unknown>): Promise<void> {
    if (!this.options.announce) return;
    try {
      const { dispatch } = await import('../events/dispatcher');
      dispatch(event, {
        ticketId: ticket.id, id: ticket.id, externalId: ticket.number, subject: ticket.subject, status: ticket.status, priority: ticket.priority,
        requester: ticket.requester.email ?? ticket.requester.name, assignee: ticket.assignee?.name, tags: ticket.tags, source: ticket.source ?? 'cliaas',
        createdAt: ticket.createdAt, workspaceId: this.options.workspaceId, ...more,
      });
    } catch (err) {
      console.error('[desk] webhooks and the rest were not told', err);
    }
  }
}
