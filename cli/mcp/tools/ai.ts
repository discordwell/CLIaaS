/**
 * MCP AI tools: ai_config, ai_stats, ai_approve, ai_reject.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult, errorResult } from '../util.js';
import { withConfirmation, recordMCPAction } from './confirm.js';
import { scopeGuard } from './scopes.js';

export function registerAITools(server: McpServer): void {
  // ---- ai_config ----
  server.tool(
    'ai_config',
    'Get or set AI agent configuration for the workspace',
    {
      action: z.enum(['get', 'set']).optional().describe('Action: get (default) or set'),
      enabled: z.boolean().optional().describe('Enable/disable AI agent'),
      mode: z.enum(['suggest', 'approve', 'auto']).optional().describe('AI mode'),
      confidenceThreshold: z.number().optional().describe('Confidence threshold (0-1)'),
      provider: z.string().optional().describe('AI provider: claude, openai'),
      model: z.string().optional().describe('Model name override'),
      maxTokens: z.number().optional().describe('Max tokens for AI response'),
      piiDetection: z.boolean().optional().describe('Enable PII detection'),
      maxAutoResolvesPerHour: z.number().optional().describe('Rate limit for auto mode'),
    },
    async ({ action, ...updates }) => {
      const guard = scopeGuard('ai_config');
      if (guard) return guard;

      try {
        const { getAgentConfig, saveAgentConfig } = await import('@/lib/ai/store.js');

        if (action === 'set') {
          const config = await saveAgentConfig({
            workspaceId: 'default',
            ...updates,
          });
          recordMCPAction({
            tool: 'ai_config', action: 'set',
            params: updates,
            timestamp: new Date().toISOString(), result: 'success',
          });
          return textResult({ updated: true, config });
        }

        const config = await getAgentConfig('default');
        return textResult({ config });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to get/set AI config');
      }
    },
  );

  // ---- ai_stats ----
  server.tool(
    'ai_stats',
    'Get AI resolution statistics',
    {
      from: z.string().optional().describe('Start date (ISO format)'),
      to: z.string().optional().describe('End date (ISO format)'),
    },
    async ({ from, to }) => {
      const guard = scopeGuard('ai_stats');
      if (guard) return guard;

      try {
        const { getResolutionStats } = await import('@/lib/ai/store.js');
        const dateRange = from && to ? { from, to } : undefined;
        const stats = await getResolutionStats('default', dateRange);
        return textResult({ stats });
      } catch (err) {
        return errorResult(err instanceof Error ? err.message : 'Failed to get stats');
      }
    },
  );

}
