import type { BuiltinRole } from './types';

/**
 * All 35 permission keys with stable bit-index assignments.
 * NEVER reorder — bit indices are baked into JWTs.
 */
export const PERMISSION_KEYS = [
  'tickets:view',            // 0
  'tickets:reply_public',    // 1
  'tickets:reply_internal',  // 2
  'tickets:create',          // 3
  'tickets:update_status',   // 4
  'tickets:update_priority', // 5
  'tickets:update_assignee', // 6
  'tickets:delete',          // 7
  'tickets:merge',           // 8
  'kb:view',                 // 9
  'kb:edit',                 // 10
  'customers:view',          // 11
  'customers:edit',          // 12
  'customers:merge',         // 13
  'customers:delete',        // 14
  'analytics:view',          // 15
  'analytics:export',        // 16
  'automation:view',         // 17
  'automation:edit',         // 18
  'admin:users',             // 19
  'admin:settings',          // 20
  'admin:billing',           // 21
  'admin:api_keys',          // 22
  'admin:sso',               // 23
  'admin:roles',             // 24
  'channels:view',           // 25
  'channels:edit',           // 26
  'qa:view',                 // 27
  'qa:review',               // 28
  'forums:view',             // 29
  'forums:moderate',         // 30
  'campaigns:view',          // 31
  'campaigns:send',          // 32
  'time:view',               // 33
  'time:log',                // 34
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

/** Maps permission key → bit index. */
export const BIT_INDEX_MAP: Record<string, number> = Object.fromEntries(
  PERMISSION_KEYS.map((key, i) => [key, i]),
);

/** Human-readable category for each permission. */
export const PERMISSION_CATEGORIES: Record<string, string> = {
  'tickets:view': 'tickets',
  'tickets:reply_public': 'tickets',
  'tickets:reply_internal': 'tickets',
  'tickets:create': 'tickets',
  'tickets:update_status': 'tickets',
  'tickets:update_priority': 'tickets',
  'tickets:update_assignee': 'tickets',
  'tickets:delete': 'tickets',
  'tickets:merge': 'tickets',
  'kb:view': 'kb',
  'kb:edit': 'kb',
  'customers:view': 'customers',
  'customers:edit': 'customers',
  'customers:merge': 'customers',
  'customers:delete': 'customers',
  'analytics:view': 'analytics',
  'analytics:export': 'analytics',
  'automation:view': 'automation',
  'automation:edit': 'automation',
  'admin:users': 'admin',
  'admin:settings': 'admin',
  'admin:billing': 'admin',
  'admin:api_keys': 'admin',
  'admin:sso': 'admin',
  'admin:roles': 'admin',
  'channels:view': 'channels',
  'channels:edit': 'channels',
  'qa:view': 'qa',
  'qa:review': 'qa',
  'forums:view': 'forums',
  'forums:moderate': 'forums',
  'campaigns:view': 'campaigns',
  'campaigns:send': 'campaigns',
  'time:view': 'time',
  'time:log': 'time',
};

/** Human-readable labels for each permission. */
export const PERMISSION_LABELS: Record<string, string> = {
  'tickets:view': 'View tickets',
  'tickets:reply_public': 'Send public replies',
  'tickets:reply_internal': 'Add internal notes',
  'tickets:create': 'Create tickets',
  'tickets:update_status': 'Update ticket status',
  'tickets:update_priority': 'Update ticket priority',
  'tickets:update_assignee': 'Reassign tickets',
  'tickets:delete': 'Delete tickets',
  'tickets:merge': 'Merge tickets',
  'kb:view': 'View knowledge base',
  'kb:edit': 'Edit KB articles',
  'customers:view': 'View customers',
  'customers:edit': 'Edit customers',
  'customers:merge': 'Merge customers',
  'customers:delete': 'Delete customers',
  'analytics:view': 'View analytics',
  'analytics:export': 'Export analytics',
  'automation:view': 'View automation rules',
  'automation:edit': 'Edit automation rules',
  'admin:users': 'Manage users',
  'admin:settings': 'Manage settings',
  'admin:billing': 'Manage billing',
  'admin:api_keys': 'Manage API keys',
  'admin:sso': 'Manage SSO',
  'admin:roles': 'Manage roles',
  'channels:view': 'View channels',
  'channels:edit': 'Edit channels',
  'qa:view': 'View QA reviews',
  'qa:review': 'Perform QA reviews',
  'forums:view': 'View forums',
  'forums:moderate': 'Moderate forums',
  'campaigns:view': 'View campaigns',
  'campaigns:send': 'Send campaigns',
  'time:view': 'View time entries',
  'time:log': 'Log time',
};

const VIEWS = PERMISSION_KEYS.filter((key) => key.endsWith(':view'));

/**
 * Who may do what: the one table, and every route asks for one of these keys.
 * In words: a viewer reads everything and changes nothing; an agent works on
 * tickets, articles and customers; what holds for the whole desk (rules, reply
 * times, what agents may send, team, keys, webhooks, import, the portal) is for
 * admins, and the bill for the owner. An API key is at most an agent
 * (lib/api-keys.ts).
 */
export const BUILTIN_ROLE_MATRIX: Record<BuiltinRole, readonly PermissionKey[]> = {
  owner: PERMISSION_KEYS,

  admin: PERMISSION_KEYS.filter((key) => key !== 'admin:billing'),

  agent: [
    ...VIEWS,
    'tickets:reply_public',
    'tickets:reply_internal',
    'tickets:create',
    'tickets:update_status',
    'tickets:update_priority',
    'tickets:update_assignee',
    'tickets:merge',
    'kb:edit',
    'customers:edit',
    'customers:merge',
    'qa:review',
    'time:log',
  ],

  /** Reads and writes notes. */
  light_agent: [...VIEWS, 'tickets:reply_internal'],

  /** Only tickets this person was added to: a route has to look at which ones (`requirePerm` with `singleTickets`). */
  collaborator: ['tickets:view', 'tickets:reply_internal'],

  viewer: VIEWS,
};

/** What a key can be limited to: `tickets:read`, `tickets:write` and so on, or `*` for everything an agent may. Writing includes reading. */
export const KEY_SCOPES: readonly string[] = [
  '*', ...new Set(BUILTIN_ROLE_MATRIX.agent.map((key) => key.split(':')[0]).flatMap((area) => [`${area}:read`, `${area}:write`])),
];
