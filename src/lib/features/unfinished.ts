/**
 * Pages of parts that nobody can really use yet. They stay in the code and are
 * switched off: not in the menu, not in the search, their addresses lead
 * elsewhere. The middleware does that, and this list is all it knows.
 * CLIAAS_UNFINISHED=1 switches them on, all at once.
 *
 * Only pages of the signed-in program are here. Their API stays as it is, and so
 * do pages that others reach by a link (help centre, surveys, forums of the
 * portal, the chat window): we do not know who has connected something to them.
 *
 * When a part is finished, take it off this list and give it a place in Settings.
 */

export interface Unfinished {
  name: string;
  /** Beginnings of addresses: `/campaigns` is also `/campaigns/12`. */
  pages: string[];
  /** Where they lead meanwhile, when there is something better than the settings. */
  instead?: string;
  /** The page to begin with, when that is not the first of `pages`. */
  open?: string;
}

export const UNFINISHED: readonly Unfinished[] = [
  { name: 'Campaigns', pages: ['/campaigns'] },
  { name: 'Messages inside your product', pages: ['/messages'] },
  { name: 'Product tours', pages: ['/tours'] },
  { name: 'Forums', pages: ['/forums'] },
  { name: 'Chat and chatbots', pages: ['/chat', '/chatbots'] },
  { name: 'SMS, voice and social channels', pages: ['/channels', '/dashboard/channels'] },
  { name: 'Workflows', pages: ['/workflows'], instead: '/automation' },
  { name: 'Routing', pages: ['/settings/routing', '/analytics/routing'], instead: '/automation' },
  { name: 'SLA policies and business hours', pages: ['/sla', '/business-hours'], instead: '/settings/reply-times' },
  { name: 'Workforce planning', pages: ['/wfm', '/dashboard/wfm'] },
  { name: 'Quality reviews', pages: ['/qa', '/dashboard/qa'] },
  { name: 'AI centre: procedures, safety, routing', pages: ['/ai', '/dashboard/ai'], instead: '/automation/agents' },
  { name: 'Report builder and dashboards', pages: ['/reports/custom', '/analytics', '/dashboards'], instead: '/reports' },
  { name: 'Article votes and gaps', pages: ['/kb/analytics', '/kb/content-gaps'], instead: '/kb' },
  { name: 'Saved views', pages: ['/settings/views', '/views'] },
  { name: 'Signatures', pages: ['/settings/signatures'] },
  { name: 'Custom objects', pages: ['/custom-objects'] },
  { name: 'Brands', pages: ['/brands'] },
  { name: 'Plugins and marketplace', pages: ['/marketplace', '/dashboard/marketplace', '/dashboard/plugins'] },
  { name: 'Jira, Linear, CRM, Slack and Teams', pages: ['/integrations'], instead: '/settings/connections' },
  { name: 'Roles', pages: ['/settings/roles'], instead: '/settings/team' },
  { name: 'Single sign-on and SCIM', pages: ['/dashboard/settings'], open: '/dashboard/settings/sso' },
  { name: 'Compliance: personal data, retention, HIPAA', pages: ['/compliance'] },
  { name: 'Enterprise: audit log, time tracking, custom fields', pages: ['/enterprise'] },
  { name: 'Sandboxes', pages: ['/sandbox'] },
  { name: 'Setup check', pages: ['/setup'], instead: '/onboarding' },
];

/** Under one of them, but opened from another website. */
const FROM_OUTSIDE = ['/chat/embed'];

export const unfinishedOn = (): boolean => process.env.CLIAAS_UNFINISHED === '1';

const under = (pathname: string, start: string): boolean => pathname === start || pathname.startsWith(`${start}/`);

export const unfinishedAt = (pathname: string): Unfinished | undefined =>
  FROM_OUTSIDE.some((start) => under(pathname, start)) ? undefined : UNFINISHED.find((part) => part.pages.some((start) => under(pathname, start)));
