/**
 * Everything beyond the default tools. A client that lists them all spends over 10,000 tokens
 * before it has read one ticket, so they load only on request: `cliaas mcp --tools kb,people`,
 * `--tools all`, or CLIAAS_TOOLS.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { unfinished } from '../unfinished.js';

type Register = (server: McpServer) => void;

interface Group {
  about: string;
  /** Hidden, and off without CLIAAS_UNFINISHED=1. */
  unfinished?: true;
  load: () => Promise<Register[]>;
}

/**
 * Stores that write only to the data folder. When the desk itself is in Postgres that has to be said:
 * the web app reads the database and shows nothing of it.
 */
const inFiles = (register: Register): Register => (server) => register(!process.env.DATABASE_URL ? server : new Proxy(server, {
  get: (target, key) => (key !== 'tool' ? Reflect.get(target, key) : (...args: unknown[]) => {
    const run = args.pop() as (...call: unknown[]) => Promise<CallToolResult>;
    const onDesk = args[0] === 'apply_macro' || args[0] === 'route_ticket';
    return (target.tool as (...a: unknown[]) => unknown)(...args, async (...call: unknown[]) => {
      const result = await run(...call);
      return result.isError || onDesk ? result : { ...result, content: [...result.content, { type: 'text', text: IN_FILES }] };
    });
  }),
}));

export const IN_FILES = 'This is kept in files on this machine and not in the Postgres of the desk. The web app does not show it.';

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
      (await import('./tools/kb.js')).registerKBTools, inFiles((await import('./tools/canned.js')).registerCannedTools), (await import('./tools/rag.js')).registerRagTools,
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
  connect: {
    about: 'sync with other helpdesks, Jira, Linear, CRM',
    load: async () => [
      (await import('./tools/sync.js')).registerSyncTools, (await import('./tools/engineering.js')).registerEngineeringTools,
      inFiles((await import('./tools/crm.js')).registerCrmTools), (await import('./tools/config.js')).registerConfigTools,
    ],
  },
  reports: {
    unfinished: true,
    about: 'reports, surveys, business hours',
    load: async () => [
      (await import('./tools/reports.js')).registerReportTools, (await import('./tools/surveys.js')).registerSurveyTools,
      inFiles((await import('./tools/business-hours.js')).registerBusinessHoursTools),
    ],
  },
  outreach: {
    unfinished: true,
    about: 'campaigns (nothing is sent yet), product tours, in-app messages, forums',
    load: async () => [
      inFiles((await import('./tools/campaigns.js')).registerCampaignTools), inFiles((await import('./tools/tours.js')).registerTourTools),
      inFiles((await import('./tools/messages.js')).registerMessageTools), inFiles((await import('./tools/forums.js')).registerForumTools),
    ],
  },
  bots: {
    unfinished: true,
    about: 'chatbots (no visitor reaches them yet), workflows (they do not act yet)',
    load: async () => [(await import('./tools/chatbots.js')).registerChatbotTools, (await import('./tools/workflows.js')).registerWorkflowTools],
  },
  wfm: {
    unfinished: true,
    about: 'schedules, time off, forecasts, time tracking',
    load: async () => [inFiles((await import('./tools/wfm.js')).registerWfmTools), inFiles((await import('./tools/time.js')).registerTimeTools)],
  },
  quality: {
    unfinished: true,
    about: 'quality reviews, predictions, customer health',
    load: async () => [inFiles((await import('./tools/qa.js')).registerQATools)],
  },
  routing: {
    unfinished: true,
    about: 'who should get which ticket, saved views, new replies since',
    load: async () => [
      inFiles((await import('./tools/routing.js')).registerRoutingTools), (await import('./tools/views.js')).registerViewTools,
      (await import('./tools/presence.js')).registerPresenceTools,
    ],
  },
  extend: {
    unfinished: true,
    about: 'plugins, custom objects',
    load: async () => [(await import('./tools/plugins.js')).registerPluginTools, inFiles((await import('./tools/custom-objects.js')).registerCustomObjectTools)],
  },
  compliance: {
    unfinished: true,
    about: 'personal data, HIPAA',
    load: async () => [(await import('./tools/compliance.js')).registerComplianceTools],
  },
};

/** The groups that can be loaded here and now. */
export const openGroups = (): string[] => Object.keys(GROUPS).filter((n) => unfinished() || !GROUPS[n].unfinished);

/** "all", or names separated by commas. */
export async function registerGroups(server: McpServer, wanted: string | undefined): Promise<void> {
  const names = (wanted ?? '').split(',').map((n) => n.trim().toLowerCase()).filter((n) => n && n !== 'desk');
  const unknown = names.filter((n) => n !== 'all' && !GROUPS[n]);
  if (unknown.length) throw new Error(`There is no tool group "${unknown.join('", "')}". There are: ${openGroups().join(', ')}, or all.`);
  const off = names.filter((n) => n !== 'all' && !openGroups().includes(n));
  if (off.length) throw new Error(`The tool group "${off.join('", "')}" is not finished and switched off. CLIAAS_UNFINISHED=1 switches it on.`);
  for (const name of names.includes('all') ? openGroups() : new Set(names)) {
    for (const register of await GROUPS[name].load()) register(server);
  }
}
