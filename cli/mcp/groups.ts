/**
 * Everything beyond the default tools. A client that lists them all spends some 20,000 tokens
 * before it has read one ticket, so they load only on request: `cliaas mcp --tools kb,reports`,
 * `--tools all`, or CLIAAS_TOOLS.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

type Register = (server: McpServer) => void;

interface Group {
  about: string;
  load: () => Promise<Register[]>;
}

export const GROUPS: Record<string, Group> = {
  tickets: {
    about: 'duplicates, merge, split, the list of tags, side conversations',
    load: async () => [
      (await import('./tools/merge.js')).registerMergeTools, (await import('./tools/tags.js')).registerTagTools,
      (await import('./tools/side-conversations.js')).registerSideConversationTools,
    ],
  },
  kb: {
    about: 'translations, feedback and gaps of articles, canned responses, macros, semantic search',
    load: async () => [
      (await import('./tools/kb.js')).registerKBTools, (await import('./tools/canned.js')).registerCannedTools, (await import('./tools/rag.js')).registerRagTools,
    ],
  },
  automation: {
    about: 'rules, settings of the built-in agent',
    load: async () => [(await import('./tools/rules.js')).registerRuleTools, (await import('./tools/ai.js')).registerAITools],
  },
  people: {
    about: 'customers, roles, groups',
    load: async () => [(await import('./tools/customers.js')).registerCustomerTools, (await import('./tools/roles.js')).registerRoleTools],
  },
  reports: {
    about: 'reports, surveys, business hours',
    load: async () => [
      (await import('./tools/reports.js')).registerReportTools, (await import('./tools/surveys.js')).registerSurveyTools,
      (await import('./tools/business-hours.js')).registerBusinessHoursTools,
    ],
  },
  connect: {
    about: 'sync with other helpdesks, Jira, Linear, CRM',
    load: async () => [
      (await import('./tools/sync.js')).registerSyncTools, (await import('./tools/engineering.js')).registerEngineeringTools,
      (await import('./tools/crm.js')).registerCrmTools, (await import('./tools/config.js')).registerConfigTools,
    ],
  },
};

/** "all", or names separated by commas. */
export async function registerGroups(server: McpServer, wanted: string | undefined): Promise<void> {
  const names = (wanted ?? '').split(',').map((n) => n.trim().toLowerCase()).filter((n) => n && n !== 'desk');
  const unknown = names.filter((n) => n !== 'all' && !GROUPS[n]);
  if (unknown.length) throw new Error(`There is no tool group "${unknown.join('", "')}". There are: ${Object.keys(GROUPS).join(', ')}, or all.`);
  for (const name of names.includes('all') ? Object.keys(GROUPS) : new Set(names)) {
    for (const register of await GROUPS[name].load()) register(server);
  }
}
