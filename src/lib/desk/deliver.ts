/** Carrying a stored reply further: to the helpdesk the ticket lives in, or by e-mail. */

import { holdsConnectors } from '../workspace-in-hand';
import type { Delivery, DeskMessage, DeskRow, DeskThread, Edits } from './types';

export interface Way {
  /** The sample desk sends nothing, whatever is configured. */
  sample: boolean;
  /** Set for a workspace in a shared installation: its helpdesk changes wait in the outbox. */
  workspaceId?: string;
}

async function helpdesk(ticket: DeskRow, way: Way) {
  if (!ticket.source || !(await holdsConnectors(way.workspaceId))) return null;
  const { resolveConnectorAuth } = await import('@cli/sync/auth');
  const auth = resolveConnectorAuth(ticket.source);
  if (!auth) return null;
  const { getUpstreamAdapter } = await import('@cli/sync/upstream-adapters/index');
  return getUpstreamAdapter(ticket.source, auth);
}

export async function route(ticket: DeskRow, way: Way): Promise<Pick<Delivery, 'via' | 'to'>> {
  if (way.sample) return { via: 'here' };
  if (await helpdesk(ticket, way)) return { via: 'helpdesk', to: ticket.source! };
  const { addressees } = await import('../mail/send');
  const to = await addressees(ticket, way.workspaceId);
  return to ? { via: 'email', to: [to.to, ...to.cc].map((a) => a.address).join(', ') } : { via: 'here' };
}

/** `byHand`: somebody asked for this very mail. */
export async function deliverReply(thread: DeskThread, message: DeskMessage, way: Way, byHand = false): Promise<Delivery> {
  const { ticket } = thread;
  const { body } = message;
  const to = await route(ticket, way);
  try {
    if (to.via === 'helpdesk') {
      await upstream(ticket, 'create_reply', { body }, way, (desk) => desk.postReply(ticket.externalId ?? ticket.number, { body }));
    } else if (to.via === 'email') {
      const { sendAnswer } = await import('../mail/send');
      const error = await sendAnswer(thread, message, way.workspaceId, byHand);
      if (error) return { ...to, ok: false, error };
    }
    return { ...to, ok: true };
  } catch (err) {
    return { ...to, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Notes and field changes follow a ticket only into a connected helpdesk. Returns the error, if any. */
export async function mirror(ticket: DeskRow, what: { note: string } | { edits: Edits }, way: Way): Promise<string | null> {
  if (way.sample) return null;
  try {
    if ('note' in what) {
      await upstream(ticket, 'create_note', { body: what.note }, way, (desk) => desk.postNote(ticket.externalId ?? ticket.number, { body: what.note }));
    } else {
      const fields = {
        ...(what.edits.status ? { status: ticket.status } : {}),
        ...(what.edits.priority ? { priority: ticket.priority } : {}),
        ...(what.edits.addTags || what.edits.removeTags ? { tags: ticket.tags } : {}),
      };
      if (Object.keys(fields).length) await upstream(ticket, 'update_ticket', fields, way, (desk) => desk.updateTicket(ticket.externalId ?? ticket.number, fields));
    }
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

type Adapter = NonNullable<Awaited<ReturnType<typeof helpdesk>>>;

async function upstream(
  ticket: DeskRow, operation: 'create_reply' | 'create_note' | 'update_ticket', payload: Record<string, unknown>, way: Way,
  direct: (desk: Adapter) => Promise<unknown>,
): Promise<void> {
  const desk = await helpdesk(ticket, way);
  if (!desk) return;
  if (way.workspaceId) {
    const { enqueueUpstream } = await import('@cli/sync/upstream');
    await enqueueUpstream({ connector: ticket.source!, operation, ticketId: ticket.id, externalId: ticket.externalId ?? ticket.number, payload, workspaceId: way.workspaceId });
  } else {
    await direct(desk);
  }
}
