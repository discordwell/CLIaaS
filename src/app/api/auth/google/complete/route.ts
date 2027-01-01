import { NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { getJwtSecret, startSession } from '@/lib/auth';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { signUp, AccountExistsError } from '@/lib/auth/create-account';
import { urlOf } from '@/lib/auth/url';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request);
  if ('error' in parsed) return parsed.error;

  const { token, workspaceName } = parsed.data;

  if (!token) {
    return NextResponse.json(
      { error: 'Token is required' },
      { status: 400 }
    );
  }

  // Verify the short-lived signup token
  let email: string;
  let name: string;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (payload.purpose !== 'google-signup') {
      return NextResponse.json({ error: 'Invalid token' }, { status: 400 });
    }
    email = payload.email as string;
    name = payload.name as string;
  } catch {
    return NextResponse.json({ error: 'Token expired or invalid' }, { status: 400 });
  }

  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: 'Database not configured' },
      { status: 503 }
    );
  }

  try {
    const { user, workspaceId } = await signUp({ email, name, workspaceName: String(workspaceName ?? '').slice(0, 80), passwordHash: null, url: urlOf(request) });
    await startSession(user);
    return NextResponse.json({ user, workspaceId });
  } catch (err) {
    if (err instanceof AccountExistsError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const message = safeErrorMessage(err, 'Signup failed');
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
