import { NextResponse, type NextRequest } from 'next/server';
import { openWorkspace } from '@/lib/desk/open';
import { withMail } from '@/lib/mail/admin';
import { takeAfterAll } from '@/lib/mail/reader';

export const dynamic = 'force-dynamic';

/** A mail that was left out becomes a ticket. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withMail(request, async (mail, workspaceId) => {
    const done = await takeAfterAll(mail, await openWorkspace(workspaceId), id);
    return NextResponse.json(done, { status: 'error' in done ? 409 : 200 });
  });
}
