import { safeErrorMessage } from '@/lib/parse-json-body';
import { NextResponse } from 'next/server';
import { requirePerm } from '@/lib/rbac';
import { seedWorkspaceWithSampleData } from '@/lib/onboarding/seed-sample-data';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requirePerm(request, 'admin:settings', 'admin');
  if ('error' in auth) return auth.error;

  if (!process.env.DATABASE_URL) {
    return NextResponse.json(
      { error: 'Database not configured' },
      { status: 503 }
    );
  }

  try {
    await seedWorkspaceWithSampleData({ workspaceId: auth.user.workspaceId });
    return NextResponse.json({ ok: true, message: 'Sample data loaded successfully' });
  } catch (err) {
    const message = safeErrorMessage(err, 'Failed to seed data');
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
