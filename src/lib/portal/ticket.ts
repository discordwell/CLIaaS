/** What a customer may see of a ticket: what was said to them and by them. No notes, no tags, no drafts, no reasons. */

import { openWorkspace } from '../desk/open';
import { FILES } from '../desk/plan';
import type { DeskMessage, Status } from '../desk/types';
import type { PortalDesk } from './desk';
import { ratingOf } from './rating';

export interface CustomerTicket {
  number: string;
  subject: string;
  status: Status;
  messages: Array<{ id: string; at: string; from: 'you' | 'person' | 'agent'; name: string; body: string; files: Array<{ name: string; size?: number; /** Missing: it is not kept here. */ id?: string }> }>;
  rating: number | null;
}

export const filesOf = ({ attachments = [] }: DeskMessage): CustomerTicket['messages'][number]['files'] =>
  attachments.map(({ name, size, url }) => ({ name, ...(size ? { size } : {}), ...(url?.startsWith(FILES) ? { id: url.slice(FILES.length) } : {}) }));

export async function customerView(desk: PortalDesk, ticketId: string): Promise<CustomerTicket | null> {
  const thread = await (await openWorkspace(desk.workspaceId)).thread(ticketId);
  if (!thread) return null;
  const { ticket } = thread;
  return {
    number: ticket.number, subject: ticket.subject, status: ticket.status, rating: (await ratingOf(ticket.id))?.rating ?? null,
    messages: thread.messages.filter((m) => m.kind === 'reply').map((m) => ({
      id: m.id, at: m.at, body: m.body, files: filesOf(m), name: m.from.name, from: m.from.kind === 'customer' ? 'you' : m.from.kind === 'agent' ? 'agent' : 'person',
    })),
  };
}
