import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser, Role } from '@/lib/api-auth';
import { TEST_USER, buildAuthHeaders } from '@/__tests__/helpers';
import { requirePerm, requirePerson } from '../check';
import type { PermissionKey } from '../constants';

const asks = (role: Role) => new Request('http://desk.local/api/x', { headers: buildAuthHeaders({ role }) });

let ofKey: Partial<AuthUser> = {};
vi.mock('@/lib/api-keys', () => ({ validateApiKey: async () => ({ ...TEST_USER, role: 'agent', authType: 'api-key', ...ofKey }) }));
const withKey = (scopes: string[]) => { ofKey = { scopes }; return new Request('http://desk.local/api/x', { headers: { authorization: 'Bearer cliaas_x' } }); };

const answers = async (request: Request, permission: PermissionKey, options?: { singleTickets?: boolean }) => {
  const auth = await requirePerm(request, permission, options);
  return 'error' in auth ? auth.error.status : 200;
};

describe('who may do what', () => {
  beforeEach(() => vi.stubEnv('DATABASE_URL', 'postgres://nobody@localhost/none'));
  afterEach(() => vi.unstubAllEnvs());

  // The table in words: reading needs a viewer, answering an agent, what holds for the whole desk an admin, the bill the owner.
  const TABLE: Array<[PermissionKey, Partial<Record<Role, number>>]> = [
    ['tickets:view', { viewer: 200, light_agent: 200, agent: 200, admin: 200, owner: 200 }],
    ['customers:view', { viewer: 200 }], ['analytics:view', { viewer: 200 }], ['automation:view', { viewer: 200 }], ['kb:view', { viewer: 200 }],
    ['tickets:reply_internal', { viewer: 403, light_agent: 200, agent: 200 }],
    ['tickets:reply_public', { viewer: 403, light_agent: 403, agent: 200, admin: 200 }],
    ['tickets:create', { viewer: 403, agent: 200 }], ['tickets:update_status', { viewer: 403, agent: 200 }], ['kb:edit', { viewer: 403, agent: 200 }], ['customers:edit', { viewer: 403, agent: 200 }],
    ['automation:edit', { viewer: 403, agent: 403, admin: 200 }], ['admin:settings', { viewer: 403, agent: 403, admin: 200, owner: 200 }],
    ['admin:users', { agent: 403, admin: 200 }], ['admin:api_keys', { agent: 403, admin: 200 }], ['channels:edit', { agent: 403, admin: 200 }], ['analytics:export', { agent: 403, admin: 200 }],
    ['admin:billing', { admin: 403, owner: 200 }],
  ];
  for (const [permission, roles] of TABLE) {
    it(permission, async () => {
      for (const [role, expected] of Object.entries(roles)) expect([role, await answers(asks(role as Role), permission)]).toEqual([role, expected]);
    });
  }

  it('lets a collaborator in only where a route looks at single tickets', async () => {
    expect(await answers(asks('collaborator'), 'tickets:view')).toBe(403);
    expect(await answers(asks('collaborator'), 'tickets:view', { singleTickets: true })).toBe(200);
    expect(await answers(asks('collaborator'), 'customers:view', { singleTickets: true })).toBe(403);
  });

  it('holds a key to what it was made for; a key without limits is an agent', async () => {
    expect(await answers(withKey(['tickets:read']), 'tickets:view')).toBe(200);
    expect(await answers(withKey(['tickets:read']), 'tickets:reply_public')).toBe(403);
    expect(await answers(withKey(['tickets:write']), 'tickets:view')).toBe(200);
    expect(await answers(withKey(['tickets:write']), 'kb:edit')).toBe(403);
    for (const all of [['*'], []]) {
      expect(await answers(withKey(all), 'tickets:reply_public')).toBe(200);
      for (const closed of ['admin:api_keys', 'admin:users', 'admin:settings', 'automation:edit'] as const) expect(await answers(withKey(all), closed)).toBe(403);
    }
    expect('error' in (await requirePerson(withKey(['*'])))).toBe(true);
    expect('user' in (await requirePerson(asks('viewer')))).toBe(true);
  });
});
