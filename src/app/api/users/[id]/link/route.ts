import { NextResponse } from 'next/server';
import { makeLink } from '@/lib/auth/link';
import { requirePerm } from '@/lib/rbac';
import { addressOf, getUser, mayManage } from '@/lib/user-service';

export const dynamic = 'force-dynamic';

/** The invitation once more, or a new sign-in link for a teammate who forgot the password. `{ email }` for whoever an import knew by name only. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePerm(request, 'admin:users');
  if ('error' in auth) return auth.error;
  const user = await getUser((await params).id, auth.user.workspaceId);
  if (!user || !['active', 'invited'].includes(user.status)) return NextResponse.json({ error: 'There is nobody to make a link for.' }, { status: 404 });
  // Whoever has the link is that person: an admin must not become the owner by it.
  if (!mayManage(auth.user, user)) return NextResponse.json({ error: 'Only for teammates who may not do more than you.' }, { status: 403 });
  if (!user.email) {
    const { email } = (await request.json().catch(() => ({}))) as { email?: unknown };
    const problem = await addressOf(user, typeof email === 'string' ? email : '');
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }
  return NextResponse.json({ link: await makeLink(user) });
}
