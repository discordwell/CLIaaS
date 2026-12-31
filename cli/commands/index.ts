/** Which commands there are. Only the everyday ones are loaded at start, the rest when somebody asks for one. */

import type { Command } from 'commander';
import { registerApproveCommand } from './approve.js';
import { registerEverydayCommands } from './everyday.js';
import { registerWatchCommand } from './watch.js';

type Load = () => Promise<(program: Command) => void>;

interface More {
  about: string;
  load: Load;
}

export const SETUP: Record<string, More> = {
  demo: { about: 'a sample company with 46 tickets, to try things out', load: async () => (await import('./demo.js')).registerDemoCommand },
  init: { about: 'set this folder up for Claude Code', load: async () => (await import('./init.js')).registerInitCommand },
  mcp: { about: 'the server Claude Code talks to; "cliaas mcp test" tries it', load: async () => (await import('./mcp.js')).registerMcpCommands },
  config: { about: 'keys, and a desk on a server', load: async () => (await import('./config.js')).registerConfigCommand },
  setup: { about: 'check database, keys and data', load: async () => (await import('./setup.js')).registerSetupCommand },
};

export const MORE: Record<string, More> = {
  merge: { about: 'put duplicates together (database)', load: async () => (await import('./merge.js')).registerMergeCommands },
  split: { about: 'move messages into a new ticket (database)', load: async () => (await import('./merge.js')).registerMergeCommands },
  duplicates: { about: 'tickets with nearly the same subject', load: async () => (await import('./duplicates.js')).registerDuplicatesCommand },
  export: { about: 'tickets as CSV or Markdown', load: async () => (await import('./export.js')).registerExportCommand },
  stats: { about: 'numbers about the queue', load: async () => (await import('./stats.js')).registerStatsCommand },
  sla: { about: 'who waits too long', load: async () => (await import('./sla.js')).registerSLACommand },
  kb: { about: 'translations, feedback and gaps of articles', load: async () => (await import('./kb.js')).registerKBCommand },
  triage: { about: 'a model sorts the open tickets (key)', load: async () => (await import('./triage.js')).registerTriageCommand },
  draft: { about: 'a model writes a draft for a ticket (key)', load: async () => (await import('./draft.js')).registerDraftCommand },
  summarize: { about: 'a model sums up the queue (key)', load: async () => (await import('./summarize.js')).registerSummarizeCommand },
  sentiment: { about: 'a model reads the mood of customers (key)', load: async () => (await import('./sentiment.js')).registerSentimentCommand },
  customers: { about: 'customers and their history', load: async () => (await import('./customers.js')).registerCustomerCommands },
  tags: { about: 'the list of tags', load: async () => (await import('./tags.js')).registerTagCommands },
  views: { about: 'saved views', load: async () => (await import('./views.js')).registerViewCommands },
  canned: { about: 'canned responses', load: async () => (await import('./canned.js')).registerCannedCommands },
  macro: { about: 'macros', load: async () => (await import('./canned.js')).registerCannedCommands },
  signature: { about: 'e-mail signatures', load: async () => (await import('./canned.js')).registerCannedCommands },
  reports: { about: 'reports', load: async () => (await import('./reports.js')).registerReportsCommands },
  qa: { about: 'quality reviews', load: async () => (await import('./qa.js')).registerQACommands },
  wfm: { about: 'schedules, time off, forecasts', load: async () => (await import('./wfm.js')).registerWfmCommands },
  time: { about: 'time tracking', load: async () => (await import('./time.js')).registerTimeCommands },
  'business-hours': { about: 'business hours and holidays', load: async () => (await import('./business-hours.js')).registerBusinessHoursCommands },
  routing: { about: 'who gets which ticket', load: async () => (await import('./routing.js')).registerRoutingCommands },
  roles: { about: 'roles and permissions', load: async () => (await import('./roles.js')).registerRoleCommands },
  ai: { about: 'the built-in agent', load: async () => (await import('./ai.js')).registerAICommands },
  chatbot: { about: 'chatbots', load: async () => (await import('./chatbot.js')).registerChatbotCommands },
  campaigns: { about: 'campaigns', load: async () => (await import('./campaigns.js')).registerCampaignCommands },
  tours: { about: 'product tours', load: async () => (await import('./tours.js')).registerTourCommands },
  messages: { about: 'in-app messages', load: async () => (await import('./messages.js')).registerMessageCommands },
  forums: { about: 'forums', load: async () => (await import('./forums.js')).registerForumCommands },
  'side-conversation': { about: 'talks beside a ticket', load: async () => (await import('./side-conversations.js')).registerSideConversationCommands },
  notifications: { about: 'notifications', load: async () => (await import('./notifications.js')).registerNotificationCommands },
  voice: { about: 'voice agents and calls', load: async () => (await import('./voice.js')).registerVoiceCommands },
  sandbox: { about: 'copies of a workspace', load: async () => (await import('./sandbox.js')).registerSandboxCommands },
  compliance: { about: 'personal data, HIPAA', load: async () => (await import('./compliance.js')).registerComplianceCommands },
  objects: { about: 'custom objects', load: async () => (await import('./custom-objects.js')).registerCustomObjectCommands },
  plugins: { about: 'plugins', load: async () => (await import('./plugins.js')).registerPluginCommands },
  crm: { about: 'Salesforce, HubSpot', load: async () => (await import('./crm.js')).registerCrmCommands },
  jira: { about: 'Jira', load: async () => (await import('./engineering.js')).registerJiraCommands },
  linear: { about: 'Linear', load: async () => (await import('./engineering.js')).registerLinearCommands },
  rag: { about: 'semantic search (pgvector)', load: async () => (await import('./rag.js')).registerRagCommands },
  db: { about: 'load an export into Postgres', load: async () => (await import('./db.js')).registerDbCommands },
  sync: { about: 'keep in step with another helpdesk', load: async () => (await import('./sync.js')).registerSyncCommands },
  migrate: { about: 'move from one helpdesk to another', load: async () => (await import('./migrate.js')).registerMigrateCommand },
  zendesk: { about: 'Zendesk', load: async () => (await import('./zendesk.js')).registerZendeskCommands },
  freshdesk: { about: 'Freshdesk', load: async () => (await import('./freshdesk.js')).registerFreshdeskCommands },
  intercom: { about: 'Intercom', load: async () => (await import('./intercom.js')).registerIntercomCommands },
  helpscout: { about: 'Help Scout', load: async () => (await import('./helpscout.js')).registerHelpScoutCommands },
  hubspot: { about: 'HubSpot', load: async () => (await import('./hubspot.js')).registerHubSpotCommands },
  groove: { about: 'Groove', load: async () => (await import('./groove.js')).registerGrooveCommands },
  helpcrunch: { about: 'HelpCrunch', load: async () => (await import('./helpcrunch.js')).registerHelpcrunchCommands },
  'zoho-desk': { about: 'Zoho Desk', load: async () => (await import('./zoho-desk.js')).registerZohoDeskCommands },
  kayako: { about: 'Kayako', load: async () => (await import('./kayako.js')).registerKayakoCommands },
  'kayako-classic': { about: 'Kayako Classic', load: async () => (await import('./kayako-classic.js')).registerKayakoClassicCommands },
};

export function registerDaily(program: Command): void {
  registerEverydayCommands(program);
  registerApproveCommand(program);
  registerWatchCommand(program);
}

export const loaderOf = (name: string): Load | undefined => (Object.hasOwn(SETUP, name) ? SETUP[name] : Object.hasOwn(MORE, name) ? MORE[name] : undefined)?.load;
