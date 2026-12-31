/** The older shape of tickets, messages and articles, read from the desk wherever it is. */

import { getDataProvider } from '@/lib/data-provider/index.js';
import { openHere } from './desk.js';
import type { KBArticle, Message, Ticket } from './schema/types.js';

/** `dir`: a folder with an export instead of the desk. */
export async function loadTickets(dir?: string): Promise<Ticket[]> {
  if (dir) return (await getDataProvider(dir)).loadTickets() as Promise<Ticket[]>;
  // From the desk itself: only there a ticket has the number people know it by, in Postgres too.
  return (await (await openHere()).rows()).map((t) => ({
    id: t.id, externalId: t.number, source: (t.source ?? 'cliaas') as Ticket['source'], subject: t.subject, status: t.status, priority: t.priority,
    requester: t.requester.email ?? t.requester.name, tags: t.tags, createdAt: t.createdAt, updatedAt: t.updatedAt, ...(t.assignee ? { assignee: t.assignee.name } : {}),
  }));
}
export const loadMessages = async (dir?: string): Promise<Message[]> => (await getDataProvider(dir)).loadMessages() as Promise<Message[]>;
export const loadKBArticles = async (dir?: string): Promise<KBArticle[]> => (await getDataProvider(dir)).loadKBArticles() as Promise<KBArticle[]>;

export const getTicketMessages = (ticketId: string, messages: Message[]): Message[] => messages.filter((m) => m.ticketId === ticketId);
