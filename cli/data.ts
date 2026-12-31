/** The older shape of tickets, messages and articles, read from the desk wherever it is. */

import { getDataProvider } from '@/lib/data-provider/index.js';
import type { KBArticle, Message, Ticket } from './schema/types.js';

/** `dir`: a folder with an export instead of the desk. */
export const loadTickets = async (dir?: string): Promise<Ticket[]> => (await getDataProvider(dir)).loadTickets() as Promise<Ticket[]>;
export const loadMessages = async (dir?: string): Promise<Message[]> => (await getDataProvider(dir)).loadMessages() as Promise<Message[]>;
export const loadKBArticles = async (dir?: string): Promise<KBArticle[]> => (await getDataProvider(dir)).loadKBArticles() as Promise<KBArticle[]>;

export const getTicketMessages = (ticketId: string, messages: Message[]): Message[] => messages.filter((m) => m.ticketId === ticketId);
