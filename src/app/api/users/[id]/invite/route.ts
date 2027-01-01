import { NextResponse } from 'next/server';
import { inviteToken } from '@/lib/auth/invite';
import { requirePerm } from '@/lib/rbac';
import { addressOf, getUser } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

/** The link for somebody who has not come yet. `{ email }` for whoever an import knew by name only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePerm(request, 'admin:users', 'admin');
  if ('error' in auth) return auth.error;
  const user = await getUser((await params).id, auth.user.workspaceId).catch(() => null);
  if (user?.status !== 'invited') return NextResponse.json({ error: 'Nobody is invited under this.' }, { status: 404 });
  if (!user.email) {
    const { email } = (await request.json().catch(() => ({}))) as { email?: unknown };
    const problem = await addressOf(user, typeof email === 'string' ? email.trim().toLowerCase() : '');
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  return NextResponse.json({ invite: await inviteToken(user.id) });
}
