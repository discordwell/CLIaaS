import { NextResponse } from 'next/server';
import { startSession } from '@/lib/auth';
import { AccountExistsError, signUp } from '@/lib/auth/create-account';
import { urlOf } from '@/lib/auth/url';
import { validateEmail } from '@/lib/email-validation';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { hashPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/** A desk of one's own. Teammates come in by a link (auth/link). */
export async function POST(request: Request) {
  const parsed = await parseJsonBody<{ email?: string; password?: string; name?: string; workspaceName?: string; timeZone?: string }>(request);
  if ('error' in parsed) return parsed.error;
  const { email, password, name, workspaceName, timeZone } = parsed.data;
  if (!email || !password || !name?.trim()) return bad('Email, password, and name are required');
  const emailCheck = validateEmail(email);
  if (!emailCheck.valid) return bad(emailCheck.reason);
  if (!workspaceName?.trim()) return bad('What is your company called?');
  if (password.length < 8) return bad('Password must be at least 8 characters');
  if (!process.env.DATABASE_URL) {
    return NextResponse.json({ error: 'Database not configured. Set DATABASE_URL to enable auth.' }, { status: 503 });
  }

  try {
    const { user, workspaceId } = await signUp({ email, name, workspaceName: workspaceName.slice(0, 80), passwordHash: await hashPassword(password), url: urlOf(request), timeZone });
    await startSession(user);
    return NextResponse.json({ user, workspaceId });
  } catch (err) {
    if (err instanceof AccountExistsError) return NextResponse.json({ error: err.message }, { status: 409 });
    return NextResponse.json({ error: safeErrorMessage(err, 'Signup failed') }, { status: 500 });
  }
}
