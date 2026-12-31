/** Automation rules. They live in the database. */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult, errorResult } from '../util.js';
import { withConfirmation, recordMCPAction } from './confirm.js';
import { scopeGuard } from './scopes.js';

export function registerRuleTools(server: McpServer): void {

  // ---- rule_create ----
  server.tool(
    'rule_create',
    'Create an automation rule (requires confirm=true)',
    {
      name: z.string().describe('Rule name'),
      type: z.enum(['trigger', 'macro', 'automation', 'sla']).describe('Rule type'),
      conditions: z.record(z.string(), z.unknown()).optional().describe('Rule conditions (JSON)'),
      actions: z.array(z.record(z.string(), z.unknown())).optional().describe('Rule actions (JSON array)'),
      description: z.string().optional().describe('Rule description'),
      confirm: z.boolean().optional().describe('Must be true to create the rule'),
    },
    async ({ name, type, conditions, actions, description, confirm }) => {
      const guard = scopeGuard('rule_create');
      if (guard) return guard;

      const ruleData = { name, type, conditions: conditions ?? {}, actions: actions ?? [], description };

      const result = withConfirmation(confirm, {
        description: `Create ${type} rule "${name}"`,
        preview: ruleData,
        execute: async () => {
          const { tryDb, getDefaultWorkspaceId } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'Rules need a database. Set DATABASE_URL. Nothing was created.' };
          const [row] = await conn.db.insert(conn.schema.rules).values({
            workspaceId: await getDefaultWorkspaceId(conn.db, conn.schema),
            name,
            type,
            description: description ?? null,
            conditions: conditions ?? { all: [], any: [] },
            actions: actions ?? [],
          }).returning();
          const { invalidateRuleCache } = await import('@/lib/automation/bootstrap.js');
          invalidateRuleCache();
          recordMCPAction({
            tool: 'rule_create', action: 'create', params: ruleData, timestamp: new Date().toISOString(), result: 'success',
          });
          return { created: true, ruleId: row.id, ...ruleData };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );

  // ---- rule_toggle ----
  server.tool(
    'rule_toggle',
    'Enable or disable an automation rule (requires confirm=true)',
    {
      ruleId: z.string().describe('Rule ID'),
      enabled: z.boolean().describe('true to enable, false to disable'),
      confirm: z.boolean().optional().describe('Must be true to toggle the rule'),
    },
    async ({ ruleId, enabled, confirm }) => {
      const guard = scopeGuard('rule_toggle');
      if (guard) return guard;

      const result = withConfirmation(confirm, {
        description: `${enabled ? 'Enable' : 'Disable'} rule ${ruleId}`,
        preview: { ruleId, enabled },
        execute: async () => {
          const { tryDb } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'Rules need a database. Set DATABASE_URL. Nothing was changed.' };
          const { eq } = await import('drizzle-orm');
          const [row] = await conn.db.update(conn.schema.rules)
            .set({ enabled, updatedAt: new Date() })
            .where(eq(conn.schema.rules.id, ruleId))
            .returning({ id: conn.schema.rules.id });
          if (!row) return { error: `Rule "${ruleId}" not found` };
          const { invalidateRuleCache } = await import('@/lib/automation/bootstrap.js');
          invalidateRuleCache();
          recordMCPAction({
            tool: 'rule_toggle', action: enabled ? 'enable' : 'disable', params: { ruleId, enabled }, timestamp: new Date().toISOString(), result: 'success',
          });
          return { toggled: true, ruleId, enabled };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );

  // ---- rule_list ----
  server.tool(
    'rule_list',
    'List automation rules with optional filters',
    {
      type: z.enum(['trigger', 'macro', 'automation', 'sla']).optional().describe('Filter by rule type'),
      enabled: z.boolean().optional().describe('Filter by enabled status'),
    },
    async ({ type, enabled }) => {
      const guard = scopeGuard('rule_list');
      if (guard) return guard;

      try {
        const { tryDb } = await import('@/lib/store-helpers.js');
        const conn = await tryDb();
        if (!conn) return textResult({ rules: [], message: 'DB not available' });

        const { eq, and } = await import('drizzle-orm');
        const conditions = [];
        if (type) conditions.push(eq(conn.schema.rules.type, type));
        if (enabled !== undefined) conditions.push(eq(conn.schema.rules.enabled, enabled));

        const rows = await conn.db.select().from(conn.schema.rules)
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(conn.schema.rules.createdAt);

        return textResult({
          count: rows.length,
          rules: rows.map(r => ({
            id: r.id, name: r.name, type: r.type, enabled: r.enabled,
            description: r.description, executionCount: r.executionCount,
          })),
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to list rules');
      }
    },
  );

  // ---- rule_get ----
  server.tool(
    'rule_get',
    'Get rule details and recent executions',
    {
      ruleId: z.string().describe('Rule ID'),
    },
    async ({ ruleId }) => {
      const guard = scopeGuard('rule_get');
      if (guard) return guard;

      try {
        const { tryDb } = await import('@/lib/store-helpers.js');
        const conn = await tryDb();
        if (!conn) return errorResult('DB not available');

        const { eq } = await import('drizzle-orm');
        const [rule] = await conn.db.select().from(conn.schema.rules)
          .where(eq(conn.schema.rules.id, ruleId)).limit(1);

        if (!rule) return errorResult(`Rule "${ruleId}" not found`);

        const { queryAuditLog } = await import('@/lib/automation/audit-store.js');
        const executions = await queryAuditLog({ ruleId, limit: 10 });

        return textResult({ rule, recentExecutions: executions });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to get rule');
      }
    },
  );

  // ---- rule_update ----
  server.tool(
    'rule_update',
    'Update an automation rule (requires confirm=true)',
    {
      ruleId: z.string().describe('Rule ID'),
      name: z.string().optional().describe('New name'),
      description: z.string().optional().describe('New description'),
      conditions: z.record(z.string(), z.unknown()).optional().describe('New conditions'),
      actions: z.array(z.record(z.string(), z.unknown())).optional().describe('New actions'),
      confirm: z.boolean().optional().describe('Must be true to update'),
    },
    async ({ ruleId, name, description, conditions, actions, confirm }) => {
      const guard = scopeGuard('rule_update');
      if (guard) return guard;

      const updates = { name, description, conditions, actions };
      const result = withConfirmation(confirm, {
        description: `Update rule ${ruleId}`,
        preview: { ruleId, updates },
        execute: async () => {
          const { tryDb } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'DB not available' };

          const { eq } = await import('drizzle-orm');
          const set: Record<string, unknown> = { updatedAt: new Date() };
          if (name !== undefined) set.name = name;
          if (description !== undefined) set.description = description;
          if (conditions !== undefined) set.conditions = conditions;
          if (actions !== undefined) set.actions = actions;

          const [updated] = await conn.db.update(conn.schema.rules)
            .set(set).where(eq(conn.schema.rules.id, ruleId)).returning();

          if (!updated) return { error: `Rule "${ruleId}" not found` };

          const { invalidateRuleCache } = await import('@/lib/automation/bootstrap.js');
          invalidateRuleCache();

          return { updated: true, rule: { id: updated.id, name: updated.name } };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );

  // ---- rule_delete ----
  server.tool(
    'rule_delete',
    'Delete an automation rule (requires confirm=true)',
    {
      ruleId: z.string().describe('Rule ID'),
      confirm: z.boolean().optional().describe('Must be true to delete'),
    },
    async ({ ruleId, confirm }) => {
      const guard = scopeGuard('rule_delete');
      if (guard) return guard;

      const result = withConfirmation(confirm, {
        description: `Delete rule ${ruleId}`,
        preview: { ruleId },
        execute: async () => {
          const { tryDb } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'DB not available' };

          const { eq } = await import('drizzle-orm');
          const [deleted] = await conn.db.delete(conn.schema.rules)
            .where(eq(conn.schema.rules.id, ruleId))
            .returning({ id: conn.schema.rules.id });

          if (!deleted) return { error: `Rule "${ruleId}" not found` };

          const { invalidateRuleCache } = await import('@/lib/automation/bootstrap.js');
          invalidateRuleCache();

          return { deleted: true, ruleId };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );

  // ---- rule_test ----
  server.tool(
    'rule_test',
    'Dry-run test a rule against sample ticket data',
    {
      ruleId: z.string().optional().describe('Rule ID to test (from DB)'),
      conditions: z.record(z.string(), z.unknown()).optional().describe('Inline conditions'),
      actions: z.array(z.record(z.string(), z.unknown())).optional().describe('Inline actions'),
      ticket: z.record(z.string(), z.unknown()).describe('Sample ticket data'),
    },
    async ({ ruleId, conditions, actions, ticket }) => {
      const guard = scopeGuard('rule_test');
      if (guard) return guard;

      try {
        const { evaluateRule } = await import('@/lib/automation/engine.js');

        let rule: { id: string; type: string; name: string; enabled: boolean; conditions: unknown; actions: unknown };

        if (ruleId) {
          const { tryDb } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return errorResult('DB not available');

          const { eq } = await import('drizzle-orm');
          const [row] = await conn.db.select().from(conn.schema.rules)
            .where(eq(conn.schema.rules.id, ruleId)).limit(1);

          if (!row) return errorResult(`Rule "${ruleId}" not found`);
          rule = { id: row.id, type: row.type, name: row.name, enabled: true, conditions: row.conditions, actions: row.actions };
        } else if (conditions || actions) {
          rule = {
            id: 'inline-test',
            type: 'trigger',
            name: 'Inline test',
            enabled: true,
            conditions: conditions ?? {},
            actions: actions ?? [],
          };
        } else {
          return errorResult('Either ruleId or conditions/actions required');
        }

        // Forward every field the condition evaluator can read (source,
        // previous_*/event, hours_since_*, message_body, custom fields) — not
        // just the base fields — so a dry-run of a rule keyed on those matches
        // correctly instead of evaluating against `undefined`.
        const { buildSampleTicketContext } = await import('@/lib/automation/ticket-from-event.js');
        const ticketCtx = buildSampleTicketContext(ticket);

        const result = evaluateRule(rule as Parameters<typeof evaluateRule>[0], ticketCtx);
        return textResult({
          matched: result.matched,
          actionsExecuted: result.actionsExecuted,
          changes: result.changes,
          notifications: result.notifications.length,
          webhooks: result.webhooks.length,
          errors: result.errors,
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Test failed');
      }
    },
  );

  // ---- rule_executions ----
  server.tool(
    'rule_executions',
    'Query rule execution history',
    {
      ruleId: z.string().optional().describe('Filter by rule ID'),
      ticketId: z.string().optional().describe('Filter by ticket ID'),
      limit: z.number().optional().describe('Max entries (default 20)'),
    },
    async ({ ruleId, ticketId, limit }) => {
      const guard = scopeGuard('rule_executions');
      if (guard) return guard;

      try {
        const { queryAuditLog } = await import('@/lib/automation/audit-store.js');
        const entries = await queryAuditLog({
          ruleId,
          ticketId,
          limit: limit ?? 20,
        });

        return textResult({ count: entries.length, executions: entries });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to query executions');
      }
    },
  );

  // ---- macro_list ----
  server.tool(
    'macro_list',
    'List available macros',
    {},
    async () => {
      const guard = scopeGuard('macro_list');
      if (guard) return guard;

      try {
        const { tryDb } = await import('@/lib/store-helpers.js');
        const conn = await tryDb();
        if (!conn) return textResult({ macros: [], message: 'DB not available' });

        const { eq } = await import('drizzle-orm');
        const rows = await conn.db.select().from(conn.schema.rules)
          .where(eq(conn.schema.rules.type, 'macro'))
          .orderBy(conn.schema.rules.name);

        return textResult({
          count: rows.length,
          macros: rows.map(r => ({
            id: r.id, name: r.name, enabled: r.enabled,
            description: r.description,
            actions: (r.actions as unknown[])?.length ?? 0,
          })),
        });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to list macros');
      }
    },
  );
}
