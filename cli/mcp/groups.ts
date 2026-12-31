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
    about: 'duplicates, merge, split, tags, saved views, side conversations',
    load: async () => [
      (await import('./tools/merge.js')).registerMergeTools, (await import('./tools/tags.js')).registerTagTools,
      (await import('./tools/views.js')).registerViewTools, (await import('./tools/side-conversations.js')).registerSideConversationTools,
    ],
  },
  kb: {
    about: 'translations, feedback and gaps of articles, canned responses, semantic search',
    load: async () => [
      (await import('./tools/kb.js')).registerKBTools, (await import('./tools/canned.js')).registerCannedTools, (await import('./tools/rag.js')).registerRagTools,
    ],
  },
  automation: {
    about: 'rules, workflows, chatbots, settings of the built-in agent',
    load: async () => [
      (await import('./tools/rules.js')).registerRuleTools, (await import('./tools/workflows.js')).registerWorkflowTools,
      (await import('./tools/chatbots.js')).registerChatbotTools, (await import('./tools/ai.js')).registerAITools,
    ],
  },
  people: {
    about: 'customers, roles, groups, routing',
    load: async () => [
      (await import('./tools/customers.js')).registerCustomerTools, (await import('./tools/roles.js')).registerRoleTools,
      (await import('./tools/routing.js')).registerRoutingTools,
    ],
  },
  reports: {
    about: 'reports, quality reviews, surveys',
    load: async () => [
      (await import('./tools/reports.js')).registerReportTools, (await import('./tools/qa.js')).registerQATools,
      (await import('./tools/surveys.js')).registerSurveyTools,
    ],
  },
  wfm: {
    about: 'schedules, time off, forecasts, business hours, time tracking',
    load: async () => [
      (await import('./tools/wfm.js')).registerWfmTools, (await import('./tools/business-hours.js')).registerBusinessHoursTools,
      (await import('./tools/time.js')).registerTimeTools,
    ],
  },
  outreach: {
    about: 'campaigns, product tours, in-app messages, forums',
    load: async () => [
      (await import('./tools/campaigns.js')).registerCampaignTools, (await import('./tools/tours.js')).registerTourTools,
      (await import('./tools/messages.js')).registerMessageTools, (await import('./tools/forums.js')).registerForumTools,
    ],
  },
  connect: {
    about: 'sync with other helpdesks, Jira, Linear, CRM, custom objects, plugins',
    load: async () => [
      (await import('./tools/sync.js')).registerSyncTools, (await import('./tools/engineering.js')).registerEngineeringTools,
      (await import('./tools/crm.js')).registerCrmTools, (await import('./tools/custom-objects.js')).registerCustomObjectTools,
      (await import('./tools/plugins.js')).registerPluginTools, (await import('./tools/config.js')).registerConfigTools,
    ],
  },
  compliance: {
    about: 'personal data, HIPAA',
    load: async () => [(await import('./tools/compliance.js')).registerComplianceTools],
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
