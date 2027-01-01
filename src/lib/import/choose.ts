/** Taking only a part of an export, and saying who is a teammate and what is over. People, companies and articles come along whole. */

import type { Choice, ImportModel, Ticket } from './types';

export const isOpen = (t: Ticket): boolean => t.status !== 'solved' && t.status !== 'closed';

/** When somebody last wrote on each ticket. */
export function lastWords(model: ImportModel): Map<string, string> {
  const last = new Map<string, string>();
  for (const m of model.messages) if (m.type !== 'system' && m.createdAt > (last.get(m.ticketId) ?? '')) last.set(m.ticketId, m.createdAt);
  for (const t of model.tickets) if (!last.has(t.id)) last.set(t.id, t.updatedAt);
  return last;
}

export function choose(model: ImportModel, { onlyOpen, since, quiet, team }: Choice, last?: Map<string, string>): ImportModel {
  let chosen = model;
  if (onlyOpen || since) {
    const from = since ? new Date(since).toISOString() : '';
    const tickets = model.tickets.filter((t) => (!onlyOpen || isOpen(t)) && t.updatedAt >= from);
    const taken = new Set(tickets.map((t) => t.id));
    chosen = { ...model, tickets, messages: model.messages.filter((m) => taken.has(m.ticketId)) };
  }
  if (quiet) {
    const words = last ?? lastWords(model);
    const from = new Date(quiet).toISOString();
    chosen = { ...chosen, tickets: chosen.tickets.map((t) => (isOpen(t) && words.get(t.id)! < from ? { ...t, said: t.said ?? t.status ?? 'open', status: 'closed', quiet: true } : t)) };
  }
  if (team && Object.keys(team).length) {
    const people = [...model.team.map((p) => ({ p, was: true })), ...model.customers.map((p) => ({ p, was: false }))].map(({ p, was }) => ({ p, is: team[p.id] ?? was }));
    chosen = { ...chosen, team: people.filter((x) => x.is).map((x) => x.p), customers: people.filter((x) => !x.is).map((x) => x.p) };
  }
  return chosen;
}
