/** Tickets that belong together, or apart. */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getDataProvider } from '@/lib/data-provider/index.js';
import { openHere, threadOf } from '../../desk.js';
import { rowText } from '../text.js';
import { errorResult, textResult } from '../util.js';

const reason = (err: unknown) => errorResult(`Not done. ${err instanceof Error ? err.message : String(err)}`);

/** Share of letter pairs two subjects have in common. */
function similarity(a: string, b: string): number {
  const pairs = (s: string) => {
    const t = s.toLowerCase().replace(/^((re|fwd?|aw|wg):\s*)+/, '').replace(/\s+/g, ' ').trim();
    return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)));
  };
  const [x, y] = [pairs(a), pairs(b)];
  if (!x.size || !y.size) return 0;
  return (2 * [...x].filter((p) => y.has(p)).length) / (x.size + y.size);
}

export function registerMergeTools(server: McpServer): void {
  server.tool('find_duplicates', 'Tickets that are not done and have almost the same subject.',
    { similarity: z.number().min(0.5).max(1).optional().describe('Default 0.8') },
    async (input) => {
      try {
        const rows = (await (await openHere()).rows()).filter((t) => t.status !== 'closed' && t.status !== 'solved')
          .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)).slice(-3000);
        const used = new Set<string>();
        const groups = rows.flatMap((first, i) => {
          if (used.has(first.id)) return [];
          const same = rows.slice(i + 1).filter((t) => !used.has(t.id) && similarity(first.subject, t.subject) >= (input.similarity ?? 0.8));
          for (const t of same) used.add(t.id);
          return same.length ? [[first, ...same]] : [];
        });
        return textResult(groups.length ? groups.slice(0, 30).map((g) => g.map(rowText).join('\n')).join('\n\n') : 'No two open tickets have almost the same subject.');
      } catch (err) {
        return reason(err);
      }
    });

  server.tool('merge_tickets', 'Move the messages of duplicate tickets into the one that stays. Needs a database.',
    { keep: z.string().describe('Number of the ticket that stays'), merge: z.array(z.string()).min(1).describe('Numbers of its duplicates') },
    async ({ keep, merge }) => {
      try {
        const desk = await openHere();
        const [stays, ...gone] = await Promise.all([keep, ...merge].map((ref) => threadOf(desk, ref)));
        const done = await (await getDataProvider()).mergeTickets({ primaryTicketId: stays.ticket.id, mergedTicketIds: gone.map((t) => t.ticket.id) });
        return textResult(`${gone.map((t) => `#${t.ticket.number}`).join(', ')} went into #${stays.ticket.number}, ${done.movedMessageCount} messages moved.`);
      } catch (err) {
        return reason(err);
      }
    });

  server.tool('split_ticket', 'Move messages of a ticket into a new one. Needs a database.',
    { ticket: z.string(), messages: z.array(z.number().int().min(1)).min(1).describe('Position in the conversation, the first message is 1'), subject: z.string().optional() },
    async ({ ticket, messages, subject }) => {
      try {
        const from = await threadOf(await openHere(), ticket);
        const ids = messages.map((n) => {
          const m = from.messages[n - 1];
          if (!m) throw new Error(`#${from.ticket.number} has only ${from.messages.length} messages.`);
          return m.id;
        });
        const done = await (await getDataProvider()).splitTicket({ ticketId: from.ticket.id, messageIds: ids, newSubject: subject });
        const made = await (await openHere()).thread(done.newTicketId);
        return textResult(`${done.movedMessageCount} messages went into the new ticket #${made?.ticket.number ?? done.newTicketId}.`);
      } catch (err) {
        return reason(err);
      }
    });
}
