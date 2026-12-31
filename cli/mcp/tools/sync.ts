import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult, errorResult } from '../util.js';

export function registerSyncTools(server: McpServer): void {
  server.tool(
    'sync_status',
    'Show sync cursors and last sync time for connectors',
    {
      connector: z.string().optional().describe('Filter by connector name (e.g. zendesk, kayako)'),
    },
    async ({ connector }) => {
      try {
        const { getSyncStatus, listConnectors } = await import('../../sync/engine.js');
        const statuses = getSyncStatus(connector);

        if (statuses.length === 0) {
          return textResult({
            message: 'No sync data found',
            supportedConnectors: listConnectors(),
          });
        }

        return textResult({
          connectors: statuses,
          supportedConnectors: listConnectors(),
        });
      } catch (err) {
        return errorResult(`Failed to get sync status: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'sync_trigger',
    'Trigger an immediate sync cycle for a connector',
    {
      connector: z.string().describe('Connector name (e.g. zendesk, kayako, kayako-classic)'),
      fullSync: z.boolean().optional().describe('Force full sync, ignoring existing cursor'),
      ingest: z.boolean().optional().describe('Ingest exported data into Postgres after sync'),
    },
    async ({ connector, fullSync, ingest }) => {
      try {
        if (ingest) {
          const { syncAndIngest } = await import('../../sync/pull.js');
          const result = await syncAndIngest(connector, { fullSync, ingest: true });

          if (result.error) {
            return errorResult(`Sync failed: ${result.error}`);
          }

          return textResult({
            message: `Sync cycle complete for ${connector}`,
            mode: result.fullSync ? 'full' : 'incremental',
            durationMs: result.durationMs,
            counts: result.counts,
            cursorsUpdated: result.cursorState ? Object.keys(result.cursorState).length : 0,
            ingested: result.ingested,
            ingestSkipped: result.ingestSkipped,
            ingestError: result.ingestError,
          });
        }

        const { runSyncCycle } = await import('../../sync/engine.js');
        const stats = await runSyncCycle(connector, { fullSync });

        if (stats.error) {
          return errorResult(`Sync failed: ${stats.error}`);
        }

        return textResult({
          message: `Sync cycle complete for ${connector}`,
          mode: stats.fullSync ? 'full' : 'incremental',
          durationMs: stats.durationMs,
          counts: stats.counts,
          cursorsUpdated: stats.cursorState ? Object.keys(stats.cursorState).length : 0,
        });
      } catch (err) {
        return errorResult(`Sync trigger failed: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'connector_capabilities',
    'Show read/write capability matrix for all connectors',
    {
      connector: z.string().optional().describe('Filter by connector name'),
    },
    async ({ connector }) => {
      try {
        const { getAllCapabilities, getCapabilities, getSyncTier } = await import('../../sync/capabilities.js');

        if (connector) {
          const cap = getCapabilities(connector);
          if (!cap) {
            return errorResult(`Unknown connector: ${connector}`);
          }
          return textResult({ connector, capabilities: cap, tier: getSyncTier(cap) });
        }

        const all = getAllCapabilities();
        const result = Object.entries(all).map(([name, cap]) => ({
          connector: name,
          ...cap,
          tier: getSyncTier(cap),
        }));
        return textResult({ connectors: result });
      } catch (err) {
        return errorResult(`Failed to get capabilities: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  // ---- Upstream sync tools (push changes back to source platforms) ----

  server.tool(
    'upstream_push',
    'Push pending upstream changes to source platforms (Zendesk, Freshdesk, etc.)',
    {
      connector: z.string().optional().describe('Filter by connector name'),
    },
    async ({ connector }) => {
      try {
        const { upstreamPush } = await import('../../sync/upstream.js');
        const result = await upstreamPush(connector);

        return textResult({
          message: 'Upstream push complete',
          pushed: result.pushed,
          skipped: result.skipped,
          failed: result.failed,
          errors: result.errors.length > 0 ? result.errors : undefined,
        });
      } catch (err) {
        return errorResult(`Upstream push failed: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'upstream_status',
    'Show upstream outbox counts by connector and status',
    {
      connector: z.string().optional().describe('Filter by connector name'),
    },
    async ({ connector }) => {
      try {
        const { upstreamStatus } = await import('../../sync/upstream.js');
        const statuses = await upstreamStatus(connector);

        if (statuses.length === 0) {
          return textResult({ message: 'No upstream outbox entries', connectors: [] });
        }

        return textResult({ connectors: statuses });
      } catch (err) {
        return errorResult(`Failed to get upstream status: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'upstream_retry',
    'Retry failed upstream entries (max 3 retries per entry)',
    {
      connector: z.string().optional().describe('Filter by connector name'),
    },
    async ({ connector }) => {
      try {
        const { upstreamRetryFailed } = await import('../../sync/upstream.js');
        const result = await upstreamRetryFailed(connector);

        return textResult({
          message: 'Upstream retry complete',
          pushed: result.pushed,
          skipped: result.skipped,
          failed: result.failed,
          errors: result.errors.length > 0 ? result.errors : undefined,
        });
      } catch (err) {
        return errorResult(`Upstream retry failed: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  // ---- Hybrid sync tools ----

  server.tool(
    'sync_pull',
    'Pull data from hosted API into local DB (hybrid mode)',
    {},
    async () => {
      try {
        const { syncPull } = await import('../../sync/hybrid.js');
        const result = await syncPull();
        if (result.errors.length) return errorResult(`Pull failed after ${result.ticketsPulled} tickets: ${result.errors.join('; ')}`);

        return textResult({
          message: 'Pull complete',
          ticketsPulled: result.ticketsPulled,
          articlesPulled: result.articlesPulled,
          conflicts: result.conflicts,
        });
      } catch (err) {
        return errorResult(`Pull failed: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'sync_push',
    'Push pending local changes (outbox) to hosted API (hybrid mode)',
    {},
    async () => {
      try {
        const { syncPush } = await import('../../sync/hybrid.js');
        const result = await syncPush();

        return textResult({
          message: 'Push complete',
          pushed: result.pushed,
          conflicts: result.conflicts,
          failed: result.failed,
          errors: result.errors.length > 0 ? result.errors : undefined,
        });
      } catch (err) {
        return errorResult(`Push failed: ${err instanceof Error ? err.message : err}`);
      }
    },
  );

  server.tool(
    'sync_conflicts',
    'List unresolved sync conflicts (hybrid mode)',
    {},
    async () => {
      try {
        const { listConflicts } = await import('../../sync/hybrid.js');
        const conflicts = await listConflicts();

        if (conflicts.length === 0) {
          return textResult({ message: 'No unresolved conflicts', conflicts: [] });
        }

        return textResult({
          message: `${conflicts.length} unresolved conflict(s)`,
          conflicts,
        });
      } catch (err) {
        return errorResult(`Failed to list conflicts: ${err instanceof Error ? err.message : err}`);
      }
    },
  );
}
