import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { startSession, verifyIntermediateToken } from '@/lib/auth';
import { accountOf } from '@/lib/auth/account';
import { codeIsRight, getMfaDeps, getMfaRecord, requireDatabase } from '@/lib/auth/mfa-helpers';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { requirePerson } from '@/lib/rbac';

export const dynamic = 'force-dynamic';

const status = (why: string): number => (why.startsWith('Too many') ? 429 : why.startsWith('MFA is not') ? 404 : 401);

/**
 * POST /api/auth/mfa/verify — Verify a TOTP code.
 *
 * Two modes:
 * 1. Setup confirmation: called with session auth to finalize MFA setup
 * 2. Login verification: called with intermediate token to complete MFA login
 */
export async function POST(request: NextRequest) {
  const parsed = await parseJsonBody<{ code?: string; intermediateToken?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { code, intermediateToken } = parsed.data;
  if (!code) return NextResponse.json({ error: 'code is required' }, { status: 400 });

  try {
    const dbError = requireDatabase();
    if (dbError) return dbError;

    if (intermediateToken) {
      const who = await verifyIntermediateToken(intermediateToken);
      const account = who && (await accountOf(who.id));
      if (!account?.active) return NextResponse.json({ error: 'Invalid or expired intermediate token' }, { status: 401 });
      const checked = await codeIsRight(account.id, code);
      if (checked !== true) return NextResponse.json({ error: checked }, { status: status(checked) });
      await startSession(account);
      const { id, email, name, role, workspaceId } = account;
      return NextResponse.json({ verified: true, user: { id, email, name, role }, workspaceId });
    }

    const auth = await requirePerson(request);
    if ('error' in auth) return auth.error;
    const checked = await codeIsRight(auth.user.id, code);
    if (checked !== true) return NextResponse.json({ error: checked }, { status: status(checked) });
    if ((await getMfaRecord(auth.user.id))?.enabledAt) return NextResponse.json({ verified: true });
    const { db, userMfa, eq } = await getMfaDeps();
    await db.update(userMfa).set({ enabledAt: new Date() }).where(eq(userMfa.userId, auth.user.id));
    return NextResponse.json({ verified: true, mfaEnabled: true });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'MFA verification failed') }, { status: 500 });
  }
}
