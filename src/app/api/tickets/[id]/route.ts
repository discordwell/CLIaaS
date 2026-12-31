import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { loadTickets, loadMessages } from "@/lib/data";
import { parseJsonBody } from '@/lib/parse-json-body';
import { answer, withDesk } from '@/lib/desk/http';
import type { Edits } from '@/lib/desk/types';
import { requirePerm } from '@/lib/rbac';
import { canCollaboratorAccessTicket } from '@/lib/rbac/collaborator-scope';

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await requirePerm(request, 'tickets:view');
  if ('error' in authResult) return authResult.error;

  const { id } = await params;

  // Collaborator scoping
  if (authResult.user.role === 'collaborator') {
    const allowed = await canCollaboratorAccessTicket(authResult.user.id, id, authResult.user.workspaceId);
    if (!allowed) {
      return NextResponse.json({ error: 'Ticket not found' }, { status: 404 });
    }
  }

  const tickets = await loadTickets();
  const ticket = tickets.find((t) => t.id === id || t.externalId === id);

  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }

  const messages = await loadMessages(ticket.id);
  messages.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  return NextResponse.json({ ticket, messages });
}

/** Change status, priority, assignee or tags. The inbox uses /api/desk; this is the older form of the same step. */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const parsed = await parseJsonBody<Omit<Edits, 'assignee'> & { assignee?: string | null }>(request);
  if ('error' in parsed) return parsed.error;
  const { status, priority, addTags, removeTags, assignee } = parsed.data;
  if (!status && !priority && !addTags?.length && !removeTags?.length && assignee === undefined) {
    return NextResponse.json({ error: "No updates provided" }, { status: 400 });
  }

  return withDesk(request, 'tickets:update_status', async (desk) => {
    const edits: Edits = { status, priority, addTags, removeTags };
    if (assignee !== undefined) {
      const found = assignee ? (await desk.people()).find((p) => p.id === assignee || p.name === assignee) : null;
      if (found === undefined) return NextResponse.json({ error: `Nobody here is called ${assignee}.` }, { status: 400 });
      edits.assignee = found;
    }
    const done = await desk.act(id, { type: 'set', ...edits });
    if (!done.ok) return answer(done);
    return NextResponse.json({ status: 'ok', updated: JSON.parse(JSON.stringify(parsed.data)) });
  });
}
