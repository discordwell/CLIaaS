import { safeErrorMessage } from '@/lib/parse-json-body';
import { NextResponse } from 'next/server';
import { inviteToken } from '@/lib/auth/invite';
import { requirePerm } from '@/lib/rbac';
import { inviteUser, sanitizeUser } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requirePerm(request, 'admin:users', 'admin');
  if ('error' in auth) return auth.error;

  try {
    const body = await request.json();
    const { email, name, role } = body;

    if (!email || !name) {
      return NextResponse.json(
        { error: 'Email and name are required' },
        { status: 400 },
      );
    }

    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: 'Invalid email address' },
        { status: 400 },
      );
    }

    const user = await inviteUser(
      auth.user.workspaceId,
      { email, name, role },
      auth.user.tenantId,
      auth.user.role,
    );
    return NextResponse.json({ user: sanitizeUser(user), invite: await inviteToken(user.id) }, { status: 201 });
  } catch (err: unknown) {
    const message = safeErrorMessage(err, 'Invite failed');
    const status = message.includes('already exists') ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
