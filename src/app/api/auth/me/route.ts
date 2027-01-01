import { safeErrorMessage } from '@/lib/parse-json-body';
import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getUserBitfield, isRbacEnabled } from '@/lib/rbac';
import { updateProfile } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  const permissions = isRbacEnabled() ? String(await getUserBitfield(session.role, session.workspaceId)) : undefined;
  return NextResponse.json({ user: session, ...(permissions ? { permissions } : {}) });
}

export async function PATCH(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const { name } = await request.json();
    if (typeof name !== 'string' || !name.trim()) return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    return NextResponse.json({ user: await updateProfile(session.id, { name: name.trim().slice(0, 80) }) });
  } catch (err: unknown) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Update failed') }, { status: 400 });
  }
}
