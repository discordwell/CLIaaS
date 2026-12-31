import { NextResponse } from 'next/server';
import { hashPassword } from '@/lib/password';
import { createToken, setSessionCookie } from '@/lib/auth';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { createOrJoinAccount, AccountExistsError } from '@/lib/auth/create-account';
import { isPersonalEmail } from '@/lib/auth/personal-domains';
import { validateEmail } from '@/lib/email-validation';


export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const parsed = await parseJsonBody(request);
  if ('error' in parsed) return parsed.error;

  try {
    const { email, password, name, workspaceName, invite } = parsed.data;

    if (invite) {
      if (!name?.trim() || !password || password.length < 8) {
        return NextResponse.json({ error: 'A name and a password of at least 8 characters are needed.' }, { status: 400 });
      }
      const { acceptInvite } = await import('@/lib/auth/invite');
      const joined = await acceptInvite(String(invite), name.trim(), await hashPassword(password));
      if (!joined) return NextResponse.json({ error: 'This invitation is too old or was used already. Ask for a new one.' }, { status: 410 });
      await setSessionCookie(await createToken({
        ...joined.user, role: joined.user.role as 'owner' | 'admin' | 'agent', workspaceId: joined.workspaceId, tenantId: joined.tenantId,
      }));
      return NextResponse.json({ user: joined.user, workspaceId: joined.workspaceId, joined: true, orgName: null });
    }

    if (!email || !password || !name) {
      return NextResponse.json(
        { error: 'Email, password, and name are required' },
        { status: 400 }
      );
    }
    const emailCheck = validateEmail(email);
    if (!emailCheck.valid) {
      return NextResponse.json(
        { error: emailCheck.reason },
        { status: 400 }
      );
    }
    if (isPersonalEmail(email) && !workspaceName) {
      return NextResponse.json(
        { error: 'Workspace name is required for personal email addresses' },
        { status: 400 }
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters' },
        { status: 400 }
      );
    }

    if (!process.env.DATABASE_URL) {
      return NextResponse.json(
        { error: 'Database not configured. Set DATABASE_URL to enable auth.' },
        { status: 503 }
      );
    }

    const passwordHash = await hashPassword(password);
    const result = await createOrJoinAccount({ email, name, workspaceName, passwordHash });

    const token = await createToken({
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      role: result.user.role as 'owner' | 'admin' | 'agent',
      workspaceId: result.workspaceId,
      tenantId: result.tenantId,
    });

    await setSessionCookie(token);

    return NextResponse.json({
      user: result.user,
      workspaceId: result.workspaceId,
      joined: result.joined,
      orgName: result.orgName,
    });
  } catch (err) {
    if (err instanceof AccountExistsError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    const message = safeErrorMessage(err, 'Signup failed');
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
