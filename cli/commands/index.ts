/** Which commands there are. Only the everyday ones are loaded at start, the rest when somebody asks for one. */

import type { Command } from 'commander';
import { unfinished } from '../unfinished.js';
import { Unknown } from '../desk.js';
import { registerApproveCommand } from './approve.js';
import { registerEverydayCommands } from './everyday.js';
import { registerWatchCommand } from './watch.js';

type Load = () => Promise<(program: Command) => void>;

export interface More {
  about: string;
  /** Writes only to the data folder, also when the desk is in Postgres. */
  files?: true;
  load: Load;
}

export const SETUP: Record<string, More> = {
  demo: { about: 'a sample company with 46 tickets, to try things out', load: async () => (await import('./demo.js')).registerDemoCommand },
  init: { about: 'set this folder up for Claude Code', load: async () => (await import('./init.js')).registerInitCommand },
  mcp: { about: 'the server Claude Code talks to; "cliaas mcp test" tries it', load: async () => (await import('./mcp.js')).registerMcpCommands },
  config: { about: 'keys, and a desk on a server', load: async () => (await import('./config.js')).registerConfigCommand },
  setup: { about: 'where the desk is, who you are, and what is missing', load: async () => (await import('./setup.js')).registerSetupCommand },
};

/** Not finished: hidden, and off without CLIAAS_UNFINISHED=1. */
export const UNFINISHED: Record<string, More> = {
  'business-hours': { about: 'business hours and holidays', files: true, load: async () => (await import('./business-hours.js')).registerBusinessHoursCommands },
  reports: { about: 'reports', load: async () => (await import('./reports.js')).registerReportsCommands },
  campaigns: { about: 'campaigns; nothing is sent yet', files: true, load: async () => (await import('./campaigns.js')).registerCampaignCommands },
  chatbot: { about: 'chatbots; no visitor reaches them yet', load: async () => (await import('./chatbot.js')).registerChatbotCommands },
  tours: { about: 'product tours', files: true, load: async () => (await import('./tours.js')).registerTourCommands },
  messages: { about: 'in-app messages', files: true, load: async () => (await import('./messages.js')).registerMessageCommands },
  forums: { about: 'forums', files: true, load: async () => (await import('./forums.js')).registerForumCommands },
  wfm: { about: 'schedules, time off, forecasts', files: true, load: async () => (await import('./wfm.js')).registerWfmCommands },
  time: { about: 'time tracking', files: true, load: async () => (await import('./time.js')).registerTimeCommands },
  qa: { about: 'quality reviews', files: true, load: async () => (await import('./qa.js')).registerQACommands },
  predict: { about: 'how content customers will be', files: true, load: async () => (await import('./qa.js')).registerQACommands },
  routing: { about: 'who should get which ticket', files: true, load: async () => (await import('./routing.js')).registerRoutingCommands },
  views: { about: 'saved views', load: async () => (await import('./views.js')).registerViewCommands },
  objects: { about: 'custom objects', files: true, load: async () => (await import('./custom-objects.js')).registerCustomObjectCommands },
  plugins: { about: 'plugins', load: async () => (await import('./plugins.js')).registerPluginCommands },
  compliance: { about: 'personal data, HIPAA', load: async () => (await import('./compliance.js')).registerComplianceCommands },
  sandbox: { about: 'copies of a workspace', load: async () => (await import('./sandbox.js')).registerSandboxCommands },
  voice: { about: 'phone calls', load: async () => (await import('./voice.js')).registerVoiceCommands },
  notifications: { about: 'notifications', load: async () => (await import('./notifications.js')).registerNotificationCommands },
  kb: { about: 'translations, feedback and gaps of articles, in the web app', load: async () => (await import('./kb.js')).registerKBCommand },
  roles: { about: 'roles and permissions', load: async () => (await import('./roles.js')).registerRoleCommands },
  groups: { about: 'groups of teammates', load: async () => (await import('./roles.js')).registerRoleCommands },
  collaborators: { about: 'more people on a ticket', load: async () => (await import('./roles.js')).registerRoleCommands },
  'side-conversation': { about: 'talks beside a ticket', load: async () => (await import('./side-conversations.js')).registerSideConversationCommands },
  signature: { about: 'e-mail signatures; no reply uses them yet', files: true, load: async () => (await import('./signature.js')).registerSignatureCommands },
};

export const MORE: Record<string, More> = {
  merge: { about: 'put duplicates together (database)', load: async () => (await import('./merge.js')).registerMergeCommands },
  split: { about: 'move messages into a new ticket (database)', load: async () => (await import('./merge.js')).registerMergeCommands },
  duplicates: { about: 'tickets with nearly the same subject', load: async () => (await import('./duplicates.js')).registerDuplicatesCommand },
  import: { about: 'an export of your old helpdesk, or a spreadsheet', load: async () => (await import('./import.js')).registerImportCommand },
  export: { about: 'tickets as CSV or Markdown', load: async () => (await import('./export.js')).registerExportCommand },
  stats: { about: 'what came in, what was answered and how fast', load: async () => (await import('./stats.js')).registerStatsCommand },
  triage: { about: 'a model sorts the open tickets (key)', load: async () => (await import('./triage.js')).registerTriageCommand },
  draft: { about: 'the built-in agent writes a draft for a ticket', load: async () => (await import('./draft.js')).registerDraftCommand },
  summarize: { about: 'a model sums up the queue (key)', load: async () => (await import('./summarize.js')).registerSummarizeCommand },
  sentiment: { about: 'a model reads the mood of customers (key)', load: async () => (await import('./sentiment.js')).registerSentimentCommand },
  customers: {
    about: 'who writes to you, and their tickets',
    load: async () => {
      const { registerCustomerCommands } = await import('./customers.js');
      if (!unfinished()) return registerCustomerCommands;
      const { registerQACommands } = await import('./qa.js'); // adds `customers health` and `customers at-risk`
      return (program) => { registerCustomerCommands(program); registerQACommands(program); };
    },
  },
  tags: { about: 'the list of tags', load: async () => (await import('./tags.js')).registerTagCommands },
  canned: { about: 'canned responses', files: true, load: async () => (await import('./canned.js')).registerCannedCommands },
  macro: { about: 'macros', files: true, load: async () => (await import('./canned.js')).registerCannedCommands },
  crm: { about: 'Salesforce, HubSpot', load: async () => (await import('./crm.js')).registerCrmCommands },
  jira: { about: 'Jira', load: async () => (await import('./engineering.js')).registerJiraCommands },
  linear: { about: 'Linear', load: async () => (await import('./engineering.js')).registerLinearCommands },
  rag: { about: 'semantic search (pgvector)', load: async () => (await import('./rag.js')).registerRagCommands },
  'sign-in-link': { about: 'a new password for somebody, on the server', load: async () => (await import('./sign-in-link.js')).registerSignInLinkCommand },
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

export function commandGroup(name: string): More | undefined {
  const known = [SETUP, MORE, UNFINISHED].find((some) => Object.hasOwn(some, name));
  if (known === UNFINISHED && !unfinished()) {
    throw new Unknown(`cliaas ${name} is not finished and switched off. To look at it all the same: CLIAAS_UNFINISHED=1 cliaas ${name}`);
  }
  return known?.[name];
}
