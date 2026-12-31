import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult, errorResult } from '../util.js';
import { openHere } from '../../desk.js';
import { scopeGuard } from './scopes.js';
import { withConfirmation, recordMCPAction } from './confirm.js';

export function registerTagTools(server: McpServer): void {
  server.tool(
    'tag_list',
    'List all tags with usage counts',
    {},
    async () => {
      try {
        const { tryDb, getDefaultWorkspaceId } = await import('@/lib/store-helpers.js');
        const conn = await tryDb();
        if (!conn) {
          const count = new Map<string, number>();
          for (const t of await (await openHere()).rows()) for (const tag of t.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
          return textResult({ count: count.size, tags: [...count].sort((a, b) => b[1] - a[1]).map(([name, usageCount]) => ({ name, usageCount })) });
        }

        const wsId = await getDefaultWorkspaceId(conn.db, conn.schema);
        const { eq, sql } = await import('drizzle-orm');

        const rows = await conn.db
          .select({
            id: conn.schema.tags.id,
            name: conn.schema.tags.name,
            color: conn.schema.tags.color,
            description: conn.schema.tags.description,
            usageCount: sql<number>`(SELECT COUNT(*) FROM ticket_tags WHERE tag_id = ${conn.schema.tags.id})`,
          })
          .from(conn.schema.tags)
          .where(eq(conn.schema.tags.workspaceId, wsId))
          .orderBy(conn.schema.tags.name);

        return textResult({ count: rows.length, tags: rows });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed');
      }
    },
  );

  server.tool(
    'tag_create',
    'Create a new tag (requires confirm=true)',
    {
      name: z.string().describe('Tag name'),
      color: z.string().optional().describe('Tag color hex (default #71717a)'),
      description: z.string().optional().describe('Tag description'),
      confirm: z.boolean().optional(),
    },
    async ({ name, color, description, confirm }) => {
      const guard = scopeGuard('tag_create');
      if (guard) return guard;

      const result = withConfirmation(confirm, {
        description: `Create tag "${name}"`,
        preview: { name, color: color ?? '#71717a', description },
        execute: async () => {
          const { tryDb, getDefaultWorkspaceId } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'DB not available' };

          const wsId = await getDefaultWorkspaceId(conn.db, conn.schema);
          const [row] = await conn.db.insert(conn.schema.tags).values({
            workspaceId: wsId,
            name: name.trim(),
            color: color ?? '#71717a',
            description: description ?? null,
          }).onConflictDoNothing().returning();

          recordMCPAction({
            tool: 'tag_create', action: 'create',
            params: { name }, timestamp: new Date().toISOString(), result: 'success',
          });

          return row ? { created: true, tag: row } : { created: false, message: 'Tag already exists' };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );

  server.tool(
    'tag_delete',
    'Delete a tag entirely (requires confirm=true)',
    {
      tagId: z.string().describe('Tag ID'),
      confirm: z.boolean().optional(),
    },
    async ({ tagId, confirm }) => {
      const guard = scopeGuard('tag_delete');
      if (guard) return guard;

      const result = withConfirmation(confirm, {
        description: `Delete tag ${tagId}`,
        preview: { tagId },
        execute: async () => {
          const { tryDb } = await import('@/lib/store-helpers.js');
          const conn = await tryDb();
          if (!conn) return { error: 'DB not available' };

          const { eq } = await import('drizzle-orm');

          // Use transaction and sync tickets.tags array
          let found = false;
          await conn.db.transaction(async (tx) => {
            const affected = await tx
              .select({ ticketId: conn.schema.ticketTags.ticketId })
              .from(conn.schema.ticketTags)
              .where(eq(conn.schema.ticketTags.tagId, tagId));

            await tx.delete(conn.schema.ticketTags).where(eq(conn.schema.ticketTags.tagId, tagId));
            const [deleted] = await tx.delete(conn.schema.tags)
              .where(eq(conn.schema.tags.id, tagId)).returning({ id: conn.schema.tags.id });
            if (!deleted) return;
            found = true;

            for (const { ticketId } of affected) {
              const remaining = await tx
                .select({ name: conn.schema.tags.name })
                .from(conn.schema.ticketTags)
                .innerJoin(conn.schema.tags, eq(conn.schema.tags.id, conn.schema.ticketTags.tagId))
                .where(eq(conn.schema.ticketTags.ticketId, ticketId));
              await tx
                .update(conn.schema.tickets)
                .set({ tags: remaining.map((r: { name: string }) => r.name) })
                .where(eq(conn.schema.tickets.id, ticketId));
            }
          });

          if (!found) return { error: 'Tag not found' };

          recordMCPAction({
            tool: 'tag_delete', action: 'delete',
            params: { tagId }, timestamp: new Date().toISOString(), result: 'success',
          });
          return { deleted: true, tagId };
        },
      });

      if (result.needsConfirmation) return result.result;
      return textResult(await result.value);
    },
  );
}
