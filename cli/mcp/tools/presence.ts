/**
 * New replies on a ticket since a point in time. Who is looking at a ticket right now
 * is known only inside the web server; who has it in hand is on the ticket (read_ticket).
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { loadTickets } from '../../data.js';
import { textResult, errorResult, findTicket } from '../util.js';

export function registerPresenceTools(server: McpServer): void {
  // ---- ticket_collision_check ----
  server.tool(
    'ticket_collision_check',
    "Check if new replies have been added to a ticket since a given timestamp. Use before replying to avoid duplicate responses.",
    {
      ticketId: z.string().describe('Ticket ID or external ID'),
      since: z.string().describe('ISO timestamp — check for replies after this time'),
      dir: z.string().optional().describe('Export directory override'),
    },
    async ({ ticketId, since, dir }) => {
      try {
        const sinceDate = new Date(since);
        if (isNaN(sinceDate.getTime())) {
          return errorResult('Invalid since timestamp');
        }

        const tickets = await loadTickets(dir);
        const ticket = findTicket(tickets, ticketId);
        if (!ticket) return errorResult(`Ticket "${ticketId}" not found.`);

        const { checkForNewReplies } = await import('@/lib/realtime/collision.js');
        const { hasNewReplies, newReplies } = await checkForNewReplies(ticket.id, sinceDate, dir);

        return textResult({
          ticketId: ticket.id,
          since,
          hasNewReplies,
          newReplyCount: newReplies.length,
          newReplies,
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Collision check failed');
      }
    },
  );
}
