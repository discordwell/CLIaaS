import { NextResponse, type NextRequest } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { withDesk } from '@/lib/desk/http';

export const dynamic = 'force-dynamic';

/** Who sits here, and at which desk. For the menu. */
export async function GET(request: NextRequest) {
  const auth = await requireAuth(request);
  if ('error' in auth) return auth.error;
  return withDesk(request, 'tickets:view', async (desk) => {
    const account = !desk.sample && !!process.env.DATABASE_URL;
    return NextResponse.json({
      name: desk.me.name, sample: desk.sample, account,
      ...(account ? { email: auth.user.email, role: auth.user.role } : {}),
    });
  });
}
