/**
 * CLI commands for AI resolution management.
 */

import type { Command } from 'commander';

export function registerAICommands(program: Command): void {
  const ai = program.command('ai').description('AI resolution management');

  // ---- ai config ----
  ai.command('config')
    .description('Show AI agent configuration')
    .action(async () => {
      const { getAgentConfig } = await import('@/lib/ai/store.js');
      const config = await getAgentConfig('default');
      console.log(JSON.stringify(config, null, 2));
    });

  // ---- ai config set ----
  ai.command('config-set')
    .description('Update AI agent configuration')
    .option('--enabled <bool>', 'Enable/disable AI agent')
    .option('--mode <mode>', 'Mode: suggest, approve, auto')
    .option('--threshold <n>', 'Confidence threshold (0-1)')
    .option('--provider <name>', 'AI provider: claude, openai')
    .option('--model <name>', 'Model name')
    .option('--max-tokens <n>', 'Max tokens')
    .option('--pii-detection <bool>', 'Enable PII detection')
    .option('--max-per-hour <n>', 'Max auto-resolves per hour')
    .action(async (opts) => {
      const { saveAgentConfig } = await import('@/lib/ai/store.js');

      const updates: Record<string, unknown> = { workspaceId: 'default' };
      if (opts.enabled !== undefined) updates.enabled = opts.enabled === 'true';
      if (opts.mode) updates.mode = opts.mode;
      if (opts.threshold) updates.confidenceThreshold = parseFloat(opts.threshold);
      if (opts.provider) updates.provider = opts.provider;
      if (opts.model) updates.model = opts.model;
      if (opts.maxTokens) updates.maxTokens = parseInt(opts.maxTokens, 10);
      if (opts.piiDetection !== undefined) updates.piiDetection = opts.piiDetection === 'true';
      if (opts.maxPerHour) updates.maxAutoResolvesPerHour = parseInt(opts.maxPerHour, 10);

      const config = await saveAgentConfig(updates as Parameters<typeof saveAgentConfig>[0]);
      console.log('Updated config:');
      console.log(JSON.stringify(config, null, 2));
    });

  // ---- ai resolve ----
  ai.command('resolve')
    .description('Let the connected model draft an answer to a ticket')
    .argument('<ticketId>', 'Ticket number or ID')
    .action(async (ticketId: string) => {
      const [{ openDesk }, { draft }] = await Promise.all([import('@/lib/desk/open.js'), import('@/lib/desk/draft.js')]);
      const done = await draft(await openDesk(), ticketId);
      console.log(JSON.stringify(done.ok ? { did: done.did, proposal: done.proposal, handoff: done.ticket.handoff } : { error: done.error }, null, 2));
      if (!done.ok) process.exitCode = 1;
    });

  // ---- ai resolutions ----
  ai.command('resolutions')
    .description('List AI resolutions')
    .option('--status <status>', 'Filter by status (pending, auto_resolved, approved, rejected, escalated, error)')
    .option('--limit <n>', 'Max results', '20')
    .action(async (opts) => {
      const { listResolutions } = await import('@/lib/ai/store.js');
      const { records, total } = await listResolutions({
        status: opts.status,
        limit: parseInt(opts.limit, 10),
      });

      console.log(`Showing ${records.length} of ${total} resolutions:`);
      for (const r of records) {
        console.log(`  [${r.status}] ${r.id} ticket=${r.ticketId} conf=${r.confidence} ${r.createdAt}`);
      }
    });

  // ---- ai stats ----
  ai.command('stats')
    .description('Show AI resolution statistics')
    .action(async () => {
      const { getResolutionStats } = await import('@/lib/ai/store.js');
      const stats = await getResolutionStats();
      console.log(JSON.stringify(stats, null, 2));
    });

  // ---- ai approve, ai reject ----
  for (const type of ['approve', 'reject'] as const) {
    ai.command(type)
      .description(type === 'approve' ? 'Approve the draft on a ticket and send it' : 'Reject the draft on a ticket')
      .argument('<ticketId>', 'Ticket number or ID')
      .action(async (ticketId: string) => {
        const { openDesk } = await import('@/lib/desk/open.js');
        const done = await (await openDesk()).act(ticketId, { type });
        console.log(done.ok ? `${type === 'approve' ? 'Sent' : 'Rejected'}: #${done.ticket.number}` : done.error);
        if (!done.ok) process.exitCode = 1;
      });
  }
}
