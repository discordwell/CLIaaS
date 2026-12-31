/** Taking only a part of an export, and saying who is a teammate. People, companies and articles come along whole. */

import type { Choice, ImportModel, Ticket } from './types';

export const isOpen = (t: Ticket): boolean => t.status !== 'solved' && t.status !== 'closed';

export function choose(model: ImportModel, { onlyOpen, since, team }: Choice): ImportModel {
  let chosen = model;
  if (onlyOpen || since) {
    const from = since ? new Date(since).toISOString() : '';
    const tickets = model.tickets.filter((t) => (!onlyOpen || isOpen(t)) && t.updatedAt >= from);
    const taken = new Set(tickets.map((t) => t.id));
    chosen = { ...model, tickets, messages: model.messages.filter((m) => taken.has(m.ticketId)) };
  }
  if (team && Object.keys(team).length) {
    const people = [...model.team.map((p) => ({ p, was: true })), ...model.customers.map((p) => ({ p, was: false }))].map(({ p, was }) => ({ p, is: team[p.id] ?? was }));
    chosen = { ...chosen, team: people.filter((x) => x.is).map((x) => x.p), customers: people.filter((x) => !x.is).map((x) => x.p) };
  }
  return chosen;
}
