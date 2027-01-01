import { NextResponse } from 'next/server';
import { accountsAt, sameAddress } from '@/lib/auth/account';
import { createIntermediateToken, startSession } from '@/lib/auth';
import { codeIsRight, hasSecondFactor } from '@/lib/auth/mfa-helpers';
import { rememberUrl } from '@/lib/auth/url';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { hashPassword, verifyPassword } from '@/lib/password';
import { getClientIp } from '@/lib/security/client-ip';
import { checkRateLimit } from '@/lib/security/rate-limiter';

export const dynamic = 'force-dynamic';

const TRIES = { windowMs: 10 * 60_000, maxRequests: 10 };
/** From wherever: nobody tries a password list from a thousand machines. */
const TRIES_IN_ALL = { windowMs: 10 * 60_000, maxRequests: 100 };

/** Compared with when there is no such account, so that the time taken does not say so. */
let nobody: Promise<string> | undefined;

export async function POST(request: Request) {
  const parsed = await parseJsonBody<{ email?: string; password?: string; code?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { email, password, code } = parsed.data;
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
  }
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: 'Database not configured. Set DATABASE_URL to enable auth.' }, { status: 503 });
  }

  const address = sameAddress(email);
  if (!checkRateLimit(`signin:${getClientIp(request)}:${address}`, TRIES).allowed || !checkRateLimit(`signin:${address}`, TRIES_IN_ALL).allowed) {
    return NextResponse.json({ error: 'Too many tries. Wait ten minutes, or ask for a new link.' }, { status: 429 });
  }

  try {
    // The same address may be known to several desks: the password says which is meant.
    const accounts = (await accountsAt(address)).filter((a) => a.passwordHash);
    if (!accounts.length) await verifyPassword(password, await (nobody ??= hashPassword('nobody')));
    let shutOut = false;
    for (const account of accounts) {
      if (!(await verifyPassword(password, account.passwordHash!))) continue;
      if (account.status !== 'active') { shutOut = true; continue; }
      if (await hasSecondFactor(account.id)) {
        if (!code) return NextResponse.json({ mfaRequired: true, intermediateToken: await createIntermediateToken(account) });
        const checked = await codeIsRight(account.id, String(code));
        if (checked !== true) return NextResponse.json({ error: checked, mfaRequired: true }, { status: 401 });
      }
      await startSession(account);
      await rememberUrl(request, account);
      const { id, name, role, workspaceId } = account;
      return NextResponse.json({ user: { id, email: account.email, name, role }, workspaceId });
    }
    return shutOut
      ? NextResponse.json({ error: 'This account was closed. Ask an admin of your team.' }, { status: 403 })
      : NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Sign-in failed') }, { status: 500 });
  }
}
