/** The desk everybody works at: rules (plan.ts) + storage + what leaves the house (deliver.ts). */

import { deliverReply, mirror, route, type Way } from './deliver';
import { newId, planChange } from './plan';
import type {
  Action, ActResult, Actor, Article, Changes, DeskMessage, DeskRow, DeskStore, DeskThread, Edits, NewTicket, Policy, Status,
} from './types';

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

  rows(): Promise<DeskRow[]> {
    return this.store.rows();
  }

  async thread(ref: string): Promise<DeskThread | null> {
    const thread = await this.store.thread(ref);
    return thread && { ...thread, sends: await route(thread.ticket, this.options) };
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

  /** Teammates and agents, the one asking first. */
  async people(): Promise<Actor[]> {
    const seen = new Set<string>();
    return [this.me, ...(await this.store.people())].filter((p) => {
      const key = `${p.kind}:${p.name}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  async create(input: NewTicket, actor: Actor = this.me): Promise<DeskThread> {
    const thread = await this.store.create(input, actor, new Date());
    await this.tell('ticket.created', thread.ticket, { description: input.body });
    return thread;
  }

  async receive(ref: string, body: string): Promise<DeskThread | null> {
    const thread = await this.store.receive(ref, body, new Date());
    if (thread) await this.tell('message.created', thread.ticket, { body, authorType: 'customer' });
    return thread;
  }

  async act(ref: string, action: Action, actor: Actor = this.me): Promise<ActResult> {
    const policy = await this.store.policy();
    const done = await this.store.transact(ref, (thread) => planChange(thread, action, actor, policy, new Date()));
    if (!('change' in done)) return done;

    const { change, thread } = done;
    const { ticket } = thread;
    // An agent's reply becomes a proposal when a person has to look first.
    const proposal = change.proposals?.find((p) => p.state === 'waiting');
    const result: Extract<ActResult, { ok: true }> = {
      ok: true, did: proposal ? 'propose' : action.type, ticket, events: change.events,
      ...(change.message ? { message: change.message } : {}),
      ...(proposal ? { proposal } : {}),
    };

    const moved = change.events.filter((e) => e.type === 'status' || e.type === 'priority' || e.type === 'tags' || e.type === 'assign');
    const edits: Edits = {
      ...(change.patch?.status ? { status: ticket.status as Status } : {}),
      ...(change.patch?.priority ? { priority: ticket.priority } : {}),
      ...(change.patch?.tags ? { addTags: ticket.tags } : {}),
    };
    let failed: string | null = null;
    if (change.message?.kind === 'reply') {
      result.delivery = await deliverReply(ticket, change.message.body, change.message.from.name, this.options);
      failed = result.delivery.ok ? null : result.delivery.error ?? 'It did not go out.';
    } else if (change.message?.kind === 'note') {
      failed = await mirror(ticket, { note: change.message.body }, this.options);
    }
    if (moved.length) failed = (await mirror(ticket, { edits }, this.options)) ?? failed;
    if (failed) {
      const why = failed;
      await this.store.transact(ticket.id, ({ ticket: t }) => ({
        id: newId(), ticketId: t.id, at: new Date().toISOString(),
        events: [{ id: newId(), ticketId: t.id, at: new Date().toISOString(), actor: { kind: 'system', name: 'CLIaaS' }, type: 'delivery_failed', why }],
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
      if (change.patch?.status === 'solved' || change.patch?.status === 'closed') await this.tell('ticket.resolved', ticket, {});
    }
    return result;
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

  private async tell(event: 'ticket.created' | 'ticket.updated' | 'ticket.resolved' | 'message.created', ticket: DeskRow, more: Record<string, unknown>): Promise<void> {
    if (!this.options.announce) return;
    const { dispatch } = await import('../events/dispatcher');
    dispatch(event, {
      ticketId: ticket.id, id: ticket.id, externalId: ticket.number, subject: ticket.subject, status: ticket.status, priority: ticket.priority,
      requester: ticket.requester.email ?? ticket.requester.name, assignee: ticket.assignee?.name, tags: ticket.tags, source: ticket.source ?? 'cliaas',
      createdAt: ticket.createdAt, workspaceId: this.options.workspaceId, ...more,
    });
  }
}
