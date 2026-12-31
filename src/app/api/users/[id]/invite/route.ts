import { NextResponse } from 'next/server';
import { inviteToken } from '@/lib/auth/invite';
import { requirePerm } from '@/lib/rbac';
import { getUser } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

/** The link once more, for somebody who has not come yet. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePerm(request, 'admin:users', 'admin');
  if ('error' in auth) return auth.error;
  const user = await getUser((await params).id, auth.user.workspaceId).catch(() => null);
  if (user?.status !== 'invited') return NextResponse.json({ error: 'Nobody is invited under this.' }, { status: 404 });
  return NextResponse.json({ invite: await inviteToken(user.id) });
}
