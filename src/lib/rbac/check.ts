/**
 * The one guard of the routes: may whoever asks do this? The answer is in
 * BUILTIN_ROLE_MATRIX (constants.ts). With RBAC_ENABLED a workspace may have
 * changed the table for itself (role_permissions).
 */

import { NextResponse } from 'next/server';
import { requireAuth, type AuthError, type AuthSuccess, type AuthUser, type Role } from '@/lib/api-auth';
import { closedHere } from '@/lib/features/kept-together';
import { BUILTIN_ROLE_MATRIX, type PermissionKey } from './constants';
import { isRbacEnabled } from './feature-flag';
import { resolveUserPermissions } from './permissions';

const no = (error: string): AuthError => ({ error: NextResponse.json({ error }, { status: 403 }) });

/** What to tell a person, who may not know that there are roles. */
function refusal(role: Role, permission: PermissionKey): string {
  if (!BUILTIN_ROLE_MATRIX.admin.includes(permission)) return 'Only the owner may do that.';
  return role === 'viewer' && BUILTIN_ROLE_MATRIX.agent.includes(permission) ? 'You may only read here. An admin can change that.' : 'Only an admin may do that.';
}

/** A key made for a part of the desk does that part. One without any limit does what an agent may. */
function keyCovers(scopes: string[], permission: PermissionKey): boolean {
  const [area, what] = permission.split(':');
  return !scopes.length || scopes.includes('*') || scopes.includes(`${area}:write`) || (what === 'view' && scopes.includes(`${area}:read`));
}

export async function may(user: AuthUser, permission: PermissionKey): Promise<boolean> {
  const rights: readonly string[] = isRbacEnabled() ? await resolveUserPermissions(user.role, user.workspaceId) : BUILTIN_ROLE_MATRIX[user.role] ?? [];
  return rights.includes(permission);
}

export async function requirePerm(
  request: Request,
  permission: PermissionKey,
  /** `singleTickets`: the route shows a collaborator only the tickets they were added to. Others do not let them in. */
  options: { singleTickets?: boolean } = {},
): Promise<AuthSuccess | AuthError> {
  const auth = await requireAuth(request);
  if ('error' in auth) return auth;
  const { user } = auth;
  if (user.role === 'collaborator' && !options.singleTickets) return no('You may only see the tickets you were added to.');
  if (!(await may(user, permission))) return no(refusal(user.role, permission));
  if (await closedHere(request, user.workspaceId)) return no('This part cannot keep several companies apart yet, so it is closed for your desk on this installation.');
  if (user.authType === 'api-key' && !keyCovers(user.scopes ?? [], permission)) return no(`This API key was not made for that (${permission}).`);
  return auth;
}

/** For what belongs to one person alone, like their second factor: whoever is signed in, and no program with a key. */
export async function requirePerson(request: Request): Promise<AuthSuccess | AuthError> {
  const auth = await requireAuth(request);
  return 'user' in auth && auth.user.authType === 'api-key' ? no('An API key cannot do that. Sign in.') : auth;
}
