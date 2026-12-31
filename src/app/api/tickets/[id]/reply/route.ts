import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { answer, withDesk } from '@/lib/desk/http';
import { parseJsonBody } from '@/lib/parse-json-body';
import { requirePerm } from '@/lib/rbac';
import { notifyMentioned } from '@/lib/mentions';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requirePerm(request, 'tickets:reply_public');
  if ('error' in auth) return auth.error;

  // Light agents cannot send public replies
  if (auth.user.role === 'light_agent') {
    return NextResponse.json({ error: 'Light agents cannot send public replies' }, { status: 403 });
  }

  const { id } = await params;
  const parsed = await parseJsonBody<{ message: string; isNote?: boolean; mentionedUserIds?: string[] }>(request);
  if ('error' in parsed) return parsed.error;
  const { message, isNote, mentionedUserIds } = parsed.data;
  if (!message?.trim()) {
    return NextResponse.json({ error: 'Message is required' }, { status: 400 });
  }

  return withDesk(request, 'tickets:reply_public', async (desk) => {
    const done = await desk.act(id, { type: isNote ? 'note' : 'reply', body: message });
    if (!done.ok) return answer(done);
    if (done.message) {
      await notifyMentioned({ messageId: done.message.id, ticketId: done.ticket.id, body: message, userIds: mentionedUserIds, user: auth.user });
    }
    return NextResponse.json({ status: 'ok', messageId: done.message?.id, delivery: done.delivery });
  });
}
