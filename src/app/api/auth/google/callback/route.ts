import { NextResponse } from 'next/server';
import { SignJWT, jwtVerify } from 'jose';
import { eq } from 'drizzle-orm';
import { getJwtSecret, startSession } from '@/lib/auth';
import { accountsAt, forgetAccount } from '@/lib/auth/account';
import { rememberUrl } from '@/lib/auth/url';

export const dynamic = 'force-dynamic';

/** Resolve the public base URL — respects reverse proxy headers. */
function publicBase(request: Request): string {
  if (process.env.NEXT_PUBLIC_BASE_URL) return process.env.NEXT_PUBLIC_BASE_URL;
  const proto = request.headers.get('x-forwarded-proto') || 'http';
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export async function GET(request: Request) {
  const base = publicBase(request);
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  if (error) {
    return NextResponse.redirect(`${base}/sign-in?error=google_denied`);
  }

  if (!code || !state) {
    return NextResponse.redirect(`${base}/sign-in?error=google_missing_params`);
  }

  // Verify state — the state is a signed JWT, so we verify the signature
  // instead of comparing against a cookie. This is immune to the race
  // condition where multiple tabs overwrite each other's state cookie.
  try {
    const { payload } = await jwtVerify(state, getJwtSecret());
    if (payload.purpose !== 'google-oauth-state') {
      return NextResponse.redirect(`${base}/sign-in?error=google_state_mismatch`);
    }
  } catch {
    return NextResponse.redirect(`${base}/sign-in?error=google_state_mismatch`);
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(`${base}/sign-in?error=google_not_configured`);
  }

  const callbackUrl = `${base}/api/auth/google/callback`;

  // Exchange code for tokens
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: callbackUrl,
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(`${base}/sign-in?error=google_token_exchange`);
  }

  const tokenData = await tokenRes.json();

  // Fetch user info from Google
  const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userRes.ok) {
    return NextResponse.redirect(`${base}/sign-in?error=google_userinfo`);
  }

  const googleUser = await userRes.json();
  const email = googleUser.email as string;
  const name = (googleUser.name as string) || email.split('@')[0];

  // An address Google has not checked says nothing about who this is.
  if (!email || googleUser.verified_email !== true) {
    return NextResponse.redirect(`${base}/sign-in?error=google_no_email`);
  }

  // Check if user already exists
  if (!process.env.DATABASE_URL) {
    return NextResponse.redirect(`${base}/sign-in?error=db_not_configured`);
  }

  // Google vouches for the address. Known to several desks, it opens the one this person was in first.
  const accounts = (await accountsAt(email)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const account = accounts.find((a) => a.status === 'active') ?? accounts.find((a) => a.status === 'invited');
  if (account) {
    if (account.status === 'invited') {
      const [{ db }, { users }] = await Promise.all([import('@/db'), import('@/db/schema')]);
      await db.update(users).set({ status: 'active', linkHash: null, linkUntil: null, updatedAt: new Date() }).where(eq(users.id, account.id));
      forgetAccount(account.id);
    }
    await startSession(account);
    await rememberUrl(request, account);
    return NextResponse.redirect(`${base}/tickets`);
  }
  if (accounts.length) return NextResponse.redirect(`${base}/sign-in?error=account_off`);

  // New user — create a short-lived token and redirect to workspace step
  const signupToken = await new SignJWT({ email, name, purpose: 'google-signup' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(getJwtSecret());

  return NextResponse.redirect(
    `${base}/sign-up/workspace?token=${encodeURIComponent(signupToken)}`
  );
}
