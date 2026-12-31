import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { answer, withDesk } from '@/lib/desk/http';
import { parseJsonBody } from '@/lib/parse-json-body';
import { requirePerm } from '@/lib/rbac';
import { notifyMentioned } from '@/lib/mentions';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requirePerm(request, 'tickets:reply_internal');
  if ('error' in auth) return auth.error;

  const { id } = await params;
  const parsed = await parseJsonBody<{ body: string; mentions?: string[] }>(request);
  if ('error' in parsed) return parsed.error;
  const { body, mentions } = parsed.data;
  if (!body?.trim()) {
    return NextResponse.json({ error: 'Note body is required' }, { status: 400 });
  }

  return withDesk(request, 'tickets:reply_internal', async (desk) => {
    const done = await desk.act(id, { type: 'note', body });
    if (!done.ok) return answer(done);
    const note = done.message!;
    await notifyMentioned({ messageId: note.id, ticketId: done.ticket.id, body, userIds: mentions, user: auth.user });
    return NextResponse.json({ message: { id: note.id, body: note.body, createdAt: note.at } });
  });
}
