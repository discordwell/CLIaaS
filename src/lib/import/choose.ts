/** Taking only a part of an export. People, companies and articles come along whole. */

import type { Choice, ImportModel } from './types';

export function choose(model: ImportModel, { onlyOpen, since }: Choice): ImportModel {
  if (!onlyOpen && !since) return model;
  const from = since ? new Date(since).toISOString() : '';
  const tickets = model.tickets.filter((t) => (!onlyOpen || (t.status !== 'solved' && t.status !== 'closed')) && t.updatedAt >= from);
  const taken = new Set(tickets.map((t) => t.id));
  return { ...model, tickets, messages: model.messages.filter((m) => taken.has(m.ticketId)) };
}
