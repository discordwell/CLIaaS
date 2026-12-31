/**
 * Parts of the program that have a server side but that nobody can really use yet.
 * They stay in the code and are switched off: not in the menu, not in the search,
 * their pages lead elsewhere and their API answers 404. The middleware does that,
 * and this list is all it knows. CLIAAS_UNFINISHED=1 switches them on, all at once.
 *
 * When one is finished, take it off this list and give it a place in Settings.
 */

export interface Unfinished {
  name: string;
  /** Beginnings of addresses: `/campaigns` is also `/campaigns/12`. */
  pages: string[];
  api: string[];
  /** Where its pages lead meanwhile, when there is something better than the settings. */
  instead?: string;
  /** The page to begin with, when that is not the first of `pages`. */
  open?: string;
}

export const UNFINISHED: readonly Unfinished[] = [
  { name: 'Campaigns', pages: ['/campaigns'], api: ['/api/campaigns', '/api/segments'] },
  { name: 'Messages inside your product', pages: ['/messages'], api: ['/api/messages', '/api/portal/messages'] },
  { name: 'Product tours', pages: ['/tours'], api: ['/api/tours', '/api/portal/tours'] },
  { name: 'Forums', pages: ['/forums'], api: ['/api/forums', '/api/portal/forums'] },
  { name: 'Forums in the customer portal', pages: ['/portal/forums'], api: [], instead: '/portal' },
  { name: 'Chat and chatbots', pages: ['/chat', '/chatbots'], api: ['/api/chat', '/api/chatbots'] },
  { name: 'SMS, voice and social channels', pages: ['/channels', '/dashboard/channels'], api: ['/api/channels'] },
  { name: 'Surveys', pages: ['/portal/survey'], open: '/portal/survey/example', api: ['/api/surveys'], instead: '/portal' },
  { name: 'Workflows', pages: ['/workflows'], api: ['/api/workflows', '/api/automations'], instead: '/automation' },
  { name: 'Rule history and versions', pages: [], api: ['/api/rules/executions', '/api/rules/dry-run'] },
  { name: 'Routing', pages: ['/settings/routing', '/analytics/routing'], api: ['/api/routing', '/api/agents'], instead: '/automation' },
  { name: 'SLA policies and business hours', pages: ['/sla', '/business-hours'], api: ['/api/sla', '/api/business-hours', '/api/holidays'], instead: '/settings/reply-times' },
  { name: 'Workforce planning', pages: ['/wfm', '/dashboard/wfm'], api: ['/api/wfm'] },
  { name: 'Quality reviews', pages: ['/qa', '/dashboard/qa'], api: ['/api/qa', '/api/ai/qa'] },
  { name: 'AI centre: procedures, safety, routing', pages: ['/ai', '/dashboard/ai'], api: ['/api/ai'], instead: '/automation/agents' },
  { name: 'Predictions', pages: [], api: ['/api/predictions'] },
  { name: 'Report builder and dashboards', pages: ['/reports/custom', '/analytics', '/dashboards'], api: ['/api/reports', '/api/report-schedules', '/api/dashboards', '/api/dashboard', '/api/analytics'], instead: '/reports' },
  { name: 'Article votes and gaps', pages: ['/kb/analytics', '/kb/content-gaps'], api: ['/api/kb/content-gaps', '/api/kb/feedback'], instead: '/kb' },
  { name: 'Saved views', pages: ['/settings/views', '/views'], api: ['/api/views'] },
  { name: 'Signatures', pages: ['/settings/signatures'], api: ['/api/signatures'] },
  { name: 'Custom objects and fields', pages: ['/custom-objects'], api: ['/api/custom-objects', '/api/custom-fields', '/api/custom-forms'] },
  { name: 'Brands and help centre', pages: ['/brands'], api: ['/api/brands'] },
  { name: 'Help centre', pages: ['/help'], api: [], instead: '/portal/kb', open: '/help/default' },
  { name: 'Plugins and marketplace', pages: ['/marketplace', '/dashboard/marketplace', '/dashboard/plugins'], api: ['/api/marketplace', '/api/plugins'] },
  { name: 'Jira, Linear, CRM, Slack and Teams', pages: ['/integrations'], api: ['/api/integrations'], instead: '/settings/connections' },
  { name: 'Roles and groups', pages: ['/settings/roles'], api: ['/api/roles', '/api/groups', '/api/permissions'], instead: '/settings/team' },
  { name: 'Single sign-on and SCIM', pages: ['/dashboard/settings'], open: '/dashboard/settings/sso', api: ['/api/auth/sso', '/api/scim', '/api/settings/scim-token'] },
  { name: 'Compliance: personal data, retention, HIPAA', pages: ['/compliance'], api: ['/api/compliance'] },
  { name: 'Audit log, time tracking and the rest of Enterprise', pages: ['/enterprise'], api: ['/api/audit', '/api/security', '/api/time'] },
  { name: 'Sandboxes', pages: ['/sandbox'], api: ['/api/sandbox'] },
  { name: 'Setup check', pages: ['/setup'], api: ['/api/setup'], instead: '/onboarding' },
];

export const unfinishedOn = (): boolean => process.env.CLIAAS_UNFINISHED === '1';

const under = (pathname: string, start: string): boolean => pathname === start || pathname.startsWith(`${start}/`);

/** The unfinished part this address belongs to. The longest beginning decides. */
export function unfinishedAt(pathname: string): Unfinished | undefined {
  let found: { part: Unfinished; length: number } | undefined;
  for (const part of UNFINISHED) {
    for (const start of [...part.pages, ...part.api]) {
      if (under(pathname, start) && start.length > (found?.length ?? 0)) found = { part, length: start.length };
    }
  }
  return found?.part;
}
