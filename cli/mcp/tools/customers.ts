/**
 * MCP customer tools: customer_show, customer_timeline, customer_note, customer_merge.
 * customer_note and customer_merge use the confirmation pattern.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult, errorResult } from '../util.js';
import { getDataProvider } from '@/lib/data-provider/index.js';
import { getCustomerActivities, getCustomerNotes } from '@/lib/customers/customer-store.js';

export function registerCustomerTools(server: McpServer): void {
  // ---- customer_show ----
  server.tool(
    'customer_show',
    'Show enriched customer detail by ID or email',
    {
      identifier: z.string().describe('Customer ID or email address'),
      dir: z.string().optional().describe('Export directory override'),
    },
    async ({ identifier, dir }) => {
      try {
        const provider = await getDataProvider(dir);
        const customers = await provider.loadCustomers();
        const lower = identifier.toLowerCase();
        const customer = customers.find(
          (c) => c.id === identifier || c.email?.toLowerCase() === lower,
        );

        if (!customer) {
          return errorResult(`Customer not found: "${identifier}"`);
        }

        const activities = await getCustomerActivities(customer.id);
        const notes = await getCustomerNotes(customer.id);

        return textResult({
          ...customer,
          activityCount: activities.length,
          noteCount: notes.length,
          recentActivities: activities.slice(0, 5),
          recentNotes: notes.slice(0, 3),
        });
      } catch (err) {
        return errorResult(
          err instanceof Error ? err.message : 'Failed to load customer',
        );
      }
    },
  );

  // ---- customer_timeline ----
  server.tool(
    'customer_timeline',
    'List recent activities for a customer',
    {
      customerId: z.string().describe('Customer ID'),
      limit: z.number().optional().describe('Max activities to return (default 20)'),
    },
    async ({ customerId, limit }) => {
      try {
        const activities = await getCustomerActivities(customerId);
        const maxItems = limit ?? 20;

        if (activities.length === 0) {
          return textResult({
            customerId,
            activities: [],
            message: 'No activities found for this customer.',
          });
        }

        return textResult({
          customerId,
          total: activities.length,
          showing: Math.min(activities.length, maxItems),
          activities: activities.slice(0, maxItems),
        });
      } catch (err) {
        return errorResult(
          err instanceof Error ? err.message : 'Failed to load timeline',
        );
      }
    },
  );

}
