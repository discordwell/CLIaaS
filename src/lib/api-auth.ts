/**
 * Who asks. The session or the API key only says which account it belongs to;
 * role and status come from the database at every request. Without a database
 * there is one desk and everybody at this machine is its owner.
 */

import { NextResponse } from 'next/server';
import { KEY_PREFIX, ROLE_HIERARCHY, type Role } from './auth/roles';
import { COOKIE_NAME } from './auth/token';
import { FILES_WORKSPACE } from './desk/paths';
import { SAMPLE_HEADER, isSampleId } from './desk/sample-id';

export { ROLE_HIERARCHY, type Role };

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  workspaceId: string;
  authType?: 'session' | 'api-key';
  name?: string;
  tenantId?: string;
  scopes?: string[];
}

const DEMO_USER: AuthUser = {
  id: 'demo-user',
  email: 'demo@cliaas.local',
  role: 'owner',
  workspaceId: FILES_WORKSPACE,
  authType: 'session',
};

/** Null: nobody, or somebody who was shut out. */
export async function getAuthUser(request: Request): Promise<AuthUser | null> {
  const sample = request.headers.get(SAMPLE_HEADER);
  if (isSampleId(sample)) {
    return { id: `sample-${sample}`, email: 'you@sample.example', name: 'You', role: 'agent', workspaceId: `sample-${sample}`, authType: 'session' };
  }

  if (!process.env.DATABASE_URL) {
    return DEMO_USER;
  }

  const sent = request.headers.get('authorization') ?? '';
  if (sent.startsWith(`Bearer ${KEY_PREFIX}`)) {
    try {
      const { validateApiKey } = await import('@/lib/api-keys');
      return await validateApiKey(sent.slice('Bearer '.length));
    } catch {
      return null;
    }
  }

  const { verifyToken } = await import('@/lib/auth');
  const token = cookieIn(request.headers, COOKIE_NAME);
  const user = token ? await verifyToken(token) : null;
  return user && { ...user, authType: 'session' };
}

const cookieIn = (headers: Headers, name: string): string | undefined =>
  headers.get('cookie')?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);

export type AuthSuccess = { user: AuthUser };
export type AuthError = { error: NextResponse };

/**
 * Require an authenticated user. Returns the user or a 401 response.
 */
export async function requireAuth(request: Request): Promise<AuthSuccess | AuthError> {
  const user = await getAuthUser(request);
  if (!user) {
    return {
      error: NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      ),
    };
  }
  return { user };
}
