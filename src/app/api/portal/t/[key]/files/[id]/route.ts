import { NextResponse, type NextRequest } from 'next/server';
import { fileAnswer } from '@/lib/desk/http';
import { openWorkspace } from '@/lib/desk/open';
import { withPortal } from '@/lib/portal/desk';
import { filesOf } from '@/lib/portal/ticket';
import { ticketOfKey } from '@/lib/portal/ticket-key';

export const dynamic = 'force-dynamic';

/** A file of the ticket this key opens, and of no other one. Not those of a note. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string; id: string }> }) {
  const { key, id } = await params;
  return withPortal(request, async (desk) => {
    const ticketId = ticketOfKey(desk, key);
    const open = ticketId ? await openWorkspace(desk.workspaceId) : null;
    const thread = await open?.thread(ticketId!);
    const theirs = thread?.messages.some((m) => m.kind === 'reply' && filesOf(m).some((f) => f.id === id));
    const file = theirs ? await open!.store.file(id) : null;
    return file ? fileAnswer(file) : NextResponse.json({ error: 'There is no such file.' }, { status: 404 });
  });
}
