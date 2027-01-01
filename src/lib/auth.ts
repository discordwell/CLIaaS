import { SignJWT, jwtVerify } from 'jose';
import { cookies, headers } from 'next/headers';
import type { Role } from '@/lib/api-auth';
import { trackToken, consumeToken } from '@/lib/auth/mfa-token-store';
import { COOKIE_NAME, getJwtSecret } from '@/lib/auth/token';
import { accountOf, forgetAccount } from '@/lib/auth/account';
import { SAMPLE_COOKIE } from '@/lib/desk/sample-id';

export { getJwtSecret, COOKIE_NAME };

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  workspaceId: string;
  tenantId: string;
}

/** Says which account, and nothing about it: that is asked at every request (auth/account.ts). */
export async function createToken(user: { id: string }): Promise<string> {
  const v = process.env.DATABASE_URL ? (await accountOf(user.id))?.sessionVersion ?? 0 : 0;
  return new SignJWT({ id: user.id, v })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

/** Whose session this is, as the account is now. Null: no session, one that was ended, or an account that was shut out. */
export async function verifyToken(token: string): Promise<SessionUser | null> {
  const said = await jwtVerify(token, getJwtSecret()).then((t) => t.payload, () => null);
  // `mfaPending`: the password was right, the code is still missing.
  if (!said || said.mfaPending || typeof said.id !== 'string') return null;
  let account = await accountOf(said.id);
  if (account && account.sessionVersion !== said.v) {
    // Perhaps the password was changed a moment ago in another process: then this is the new session and we know the old number.
    forgetAccount(said.id);
    account = await accountOf(said.id);
  }
  if (!account?.active || account.sessionVersion !== said.v) return null;
  const { id, email, name, role, workspaceId, tenantId } = account;
  return { id, email, name, role, workspaceId, tenantId };
}

/** Null also where there is no request at all. */
export async function getSession(): Promise<SessionUser | null> {
  if (!process.env.DATABASE_URL) return null;
  const token = await cookies().then((c) => c.get(COOKIE_NAME)?.value, () => undefined);
  return token ? verifyToken(token) : null;
}

export const INDICATOR_COOKIE = 'cliaas-logged-in';

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  const cookieOpts = {
    // A browser drops a secure cookie that comes over http, and an office may run this on a machine in the corner.
    secure: process.env.NEXT_PUBLIC_BASE_URL?.startsWith('https:') || (await headers()).get('x-forwarded-proto') === 'https',
    sameSite: 'lax' as const,
    maxAge: 7 * 24 * 60 * 60,
    path: '/',
  };
  cookieStore.set(COOKIE_NAME, token, { ...cookieOpts, httpOnly: true });
  cookieStore.delete(SAMPLE_COOKIE);
  // Non-httpOnly indicator so client JS can detect login state
  cookieStore.set(INDICATOR_COOKIE, '1', { ...cookieOpts, httpOnly: false });
}

/** From now on this browser is this account. */
export const startSession = async (user: { id: string }): Promise<void> => setSessionCookie(await createToken(user));

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(COOKIE_NAME);
  cookieStore.delete(INDICATOR_COOKIE);
  cookieStore.delete(SAMPLE_COOKIE);
}

/**
 * Create a short-lived intermediate token for MFA pending state.
 * This token cannot be used for API access — only for completing MFA verification.
 * Includes a JTI (JWT ID) for single-use enforcement.
 */
export async function createIntermediateToken(user: { id: string }): Promise<string> {
  const jti = crypto.randomUUID();
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
  trackToken(jti, expiresAt);

  return new SignJWT({ id: user.id, mfaPending: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(getJwtSecret());
}

/**
 * Verify an intermediate MFA token. Says who it is only if
 * the token has mfaPending: true, is still valid, and has not been used before.
 * Consumes the JTI to prevent replay attacks.
 */
export async function verifyIntermediateToken(token: string): Promise<{ id: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.mfaPending) return null;

    // Enforce single-use via JTI — reject tokens without a JTI
    if (!payload.jti || !consumeToken(payload.jti)) return null;

    return typeof payload.id === 'string' ? { id: payload.id } : null;
  } catch {
    return null;
  }
}
