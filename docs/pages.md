# Every page of CLIaaS, and how finished it is (2027-01-01)

**On** = finished enough to use. **Off** = in the code, its page is switched off until it is finished (`src/lib/features/unfinished.ts`; `CLIAAS_UNFINISHED=1` switches all on). The API of the parts that are off answers as before. **Gone** = deleted, with the reason: (a) showed invented numbers from lists in the code and had no server side, (b) another page or part does the same and is in use, (c) nobody imports it any more.

## In the menu
| Page | |
|---|---|
| /tickets, /tickets/[id], /tickets/[id]/more | Inbox. Where one lands after signing in |
| /customers, /customers/[id] | On. From the desk; a customer shows their tickets and leads into the inbox |
| /kb, /kb/new, /kb/[id], /kb/[id]/edit | On. Read, write, edit, delete, also without a database |
| /automation, /automation/replies, /automation/agents | On, new. Rules (they run now), canned responses and macros, what agents may do |
| /reports | On, new. Counted from the desk |
| /settings | On. One line per thing, with how it stands |

## Behind Settings
/settings/profile, /settings/team, /settings/reply-times, /settings/tags, /billing, /import, /settings/email, /settings/connections, /settings/webhooks, /settings/api-keys. Under More: /portal, /docs.

## On, not in the menu: for visitors, customers, and links from elsewhere
/, /try, /sign-in, /sign-up, /sign-up/workspace, /onboarding, /offline, /docs, /portal, /portal/tickets (leads to /portal), /portal/tickets/new, /portal/tickets/[id], /portal/kb, /portal/kb/[slug], /portal/csat/[ticketId]; as they were: /help/[brand] with its pages, /portal/survey/[token], /portal/forums with its pages, /chat/embed.

## Off until finished
| Page | leads to | what is missing |
|---|---|---|
| /campaigns, /campaigns/[id], .../analytics | /settings | nothing sends a campaign; with Postgres a new one never shows up in the list |
| /messages, /tours, /tours/[id] | /settings | stored, but no client asks for them |
| /forums | /settings | nobody can write a post |
| /chat, /chatbots, /chatbots/builder/[id], /chatbots/[id]/analytics | /settings | closing a chat saves no ticket; the window may not be framed by another site; analytics page breaks |
| /channels, /dashboard/channels/voice | /settings | SMS, calls and social messages never become a ticket |
| /workflows | /automation | their rules did nothing; with the switch on they run now |
| /settings/routing, /analytics/routing | /automation | nobody can be marked as online, so nobody gets a ticket |
| /sla, /business-hours | /settings/reply-times | only shown; no edit, no timer |
| /wfm | /settings | plans that nothing uses |
| /qa | /settings | with Postgres a new scorecard vanishes |
| /ai, /dashboard/ai/procedures, /dashboard/ai/safety | /automation/agents | approvals are in the inbox now; the rest needs a queue (Redis) |
| /reports/custom (was /reports), /reports/custom/[id], /analytics, /dashboards, /dashboards/[id], /dashboards/live | /reports | saving needs Postgres; shared links answer raw data |
| /kb/analytics, /kb/content-gaps | /kb | analytics breaks without Postgres |
| /settings/views, /views/new, /views/[id]/edit | /settings | the inbox does not read them |
| /settings/signatures | /settings | no reply carries one |
| /custom-objects, /custom-objects/[typeKey] | /settings | nothing uses a record |
| /brands, /brands/[id] | /settings | the help centre reads only name and languages |
| /marketplace, /marketplace/[pluginId], /dashboard/marketplace/publish, /dashboard/plugins | /settings | the catalogue is empty |
| /integrations | /settings/connections | with Postgres the keys for Jira, Linear and CRM are not found again. Webhooks have a page of their own now |
| /settings/roles | /settings/team | only to look at; roles are enforced only with RBAC_ENABLED |
| /dashboard/settings/sso | /settings | **does not work at all with Postgres**: a provider made there is stored in the database, the sign-in reads only the file: `404 SSO provider not found` (tried). Two routes and the SAML answer would have to ask `getProviderAsync`; safe since love a690ca34 |
| /dashboard/settings/scim | /settings | **does not let anybody in**: a person made through SCIM (201) is not among the users and cannot sign in (tried) |
| /compliance | /settings | scanning needs Redis; the export tab asks for the wrong field |
| /enterprise | /settings | six tabs that repeat other pages |
| /sandbox | /settings | copies files only, never Postgres |
| /setup | /onboarding | checks an address and saves nothing |

## Gone
| What | why |
|---|---|
| /dashboard | (b) Reports |
| /dashboard/ai | (b) second AI centre; its "+2.4 satisfaction" was a constant |
| /dashboard/ai/performance | (a) "2,184 requests" and all the rest were numbers in the file |
| /dashboard/ai/channels, /dashboard/ai/setup | (a) kept nothing: what one set or typed was gone on leaving the page |
| /dashboard/channels | (a) nine channels "Connected" from a list in the file |
| /dashboard/marketplace | (a) twelve invented plugins with installs and stars; /marketplace has the real, empty catalogue |
| /dashboard/qa/auto | (a) invented agents and scores; (b) /qa |
| /dashboard/wfm | (b) /wfm shows the same store; its buttons did nothing |
| layouts of dashboard/qa and dashboard/wfm | (c) |
| /security, /api/security/access-review, src/lib/security/access-review.ts | (a) the review was ten people from a list in the code (Alice Chen, Bob Martinez ...), whoever really worked there |
| /api/security/controls, /api/security/evidence, src/lib/security/evidence.ts | (a) SOC 2 controls "implemented" with evidence such as "Employee training records", written into the code and dated "7 days ago" on each call. The audit log beside it is real and stayed: /api/security/audit, .../verify, .../export |
| /rules with RuleForm, ConditionBuilder, ActionBuilder, DryRunPanel | (b) /automation; its API stayed |
| /settings/macros, /settings/canned-responses | (b) /automation/replies |
| Sidebar, AppNav, AppNavWrapper, CommandPalette, NotificationBell, ShortcutHelpOverlay (and 5 tests of them) | (b) the new menu, search, News and keys |
| ConnectorCard, CustomerTableClient, ArticleEditor, ActivityFeed, DensityProvider, DensityToggle, GoogleAuthButton, ProfileSection, TeamSection, SettingsUserSections, portal EventMarker, lib/portal/ui.ts (and 2 tests) | (b) replaced by what the pages use now |
| Invented rows with which stores began: campaigns, in-app messages, tours, forum posts, reviews, brands, SMS and social chats, custom fields, sandboxes, shifts and people of WFM, time entries, audit entries, customer notes, signatures, canned responses, macros, three webhooks | (a) they were shown as one's own. The three webhooks were switched on and got every real ticket (hooks.example.com) |
