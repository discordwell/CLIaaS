/** A ticket in the shape the quality scoring and the predictions read: they tell customers from us by the author's name. */

import type { Message, Ticket } from '@/lib/data-provider/types';
import { Unknown, openHere, threadOf } from './desk.js';

export async function scoringInput(ref: string): Promise<{ ticket: Ticket; messages: Message[]; responseText: string }> {
  const { ticket: t, messages } = await threadOf(await openHere(), ref);
  const answer = messages.filter((m) => m.kind === 'reply' && m.from.kind !== 'customer').pop();
  if (!answer) throw new Unknown(`#${t.number} has no answer yet, so there is nothing to judge.`);
  const requester = t.requester.email ?? t.requester.name;
  return {
    ticket: {
      id: t.id, externalId: t.number, source: (t.source ?? 'cliaas') as Ticket['source'], subject: t.subject, status: t.status, priority: t.priority,
      requester, tags: t.tags, createdAt: t.createdAt, updatedAt: t.updatedAt, ...(t.assignee ? { assignee: t.assignee.name } : {}),
    },
    messages: messages.map((m) => ({ id: m.id, ticketId: t.id, author: m.from.kind === 'customer' ? requester : m.from.name, body: m.body, type: m.kind, createdAt: m.at })),
    responseText: answer.body,
  };
}
