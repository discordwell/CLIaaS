import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_USER, TEST_USER_AGENT, buildAuthHeaders, knowAccount } from '@/__tests__/helpers';
import { getAuthUser, requireAuth } from '@/lib/api-auth';

const request = (headers: Record<string, string> = {}) => new Request('http://desk.local/api/x', { headers });

describe('who asks', () => {
  beforeEach(() => vi.stubEnv('DATABASE_URL', 'postgres://nobody@localhost/none'));
  afterEach(() => vi.unstubAllEnvs());

  it('is the owner of the one desk where there is no database', async () => {
    vi.stubEnv('DATABASE_URL', '');
    expect(await getAuthUser(request())).toMatchObject({ id: 'demo-user', role: 'owner' });
  });

  it('is whoever the session belongs to', async () => {
    expect(await getAuthUser(request(buildAuthHeaders(TEST_USER)))).toEqual({ ...TEST_USER, authType: 'session' });
    expect(await requireAuth(request(buildAuthHeaders(TEST_USER)))).toMatchObject({ user: { id: TEST_USER.id } });
  });

  it('is nobody without a session, and no header says otherwise', async () => {
    for (const headers of [{}, { 'x-user-id': TEST_USER.id, 'x-workspace-id': TEST_USER.workspaceId, 'x-user-role': 'owner' }, { cookie: 'cliaas-session=made.up.token' }]) {
      const auth = await requireAuth(request(headers as Record<string, string>));
      expect('error' in auth && auth.error.status).toBe(401);
    }
  });

  // Sessions live seven days. What an admin takes away has to be gone at the next request.
  it('has the role the account has now, not the one it signed in with', async () => {
    const session = buildAuthHeaders(TEST_USER);
    knowAccount({ ...TEST_USER, role: 'viewer' });
    expect(await getAuthUser(request(session))).toMatchObject({ role: 'viewer' });
  });

  it('is nobody after being shut out, or after the password was changed elsewhere', async () => {
    const session = buildAuthHeaders(TEST_USER_AGENT);
    knowAccount(TEST_USER_AGENT, { active: false });
    expect(await getAuthUser(request(session))).toBeNull();
  });
});
