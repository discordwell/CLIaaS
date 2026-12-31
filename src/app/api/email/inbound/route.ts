import { NextResponse } from 'next/server';
import { parseInboundEmail, extractTicketId, extractEmailAddress } from '@/lib/email/parser';
import { parseJsonBody, safeErrorMessage } from '@/lib/parse-json-body';
import { openWorkspace } from '@/lib/desk/open';

export const dynamic = 'force-dynamic';

/**
 * Inbound email webhook endpoint.
 * Receives emails from SendGrid, Postmark, or generic webhooks
 * and creates tickets or adds replies to existing conversations.
 */
export async function POST(request: Request) {
  try {
    let body: Record<string, unknown>;

    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      body = Object.fromEntries(formData.entries()) as Record<string, unknown>;
    } else {
      const parsed = await parseJsonBody(request);
      if ('error' in parsed) return parsed.error;
      body = parsed.data;
    }

    const email = parseInboundEmail(body);
    const senderEmail = extractEmailAddress(email.from);
    const ticketId = extractTicketId(email.inReplyTo, email.references);

    let workspaceId: string | undefined;
    if (process.env.DATABASE_URL) {
      const [{ db }, schema] = await Promise.all([import('@/db'), import('@/db/schema')]);
      workspaceId = (await db.select({ id: schema.workspaces.id }).from(schema.workspaces).limit(1))[0]?.id;
      if (!workspaceId) return NextResponse.json({ error: 'No workspace configured' }, { status: 400 });
    }
    const desk = await openWorkspace(workspaceId);
    const text = email.textBody?.trim() || '(no text)';

    const thread = ticketId ? await desk.receive(ticketId, text) : null;
    if (thread) return NextResponse.json({ ok: true, action: 'reply_added', ticketId: thread.ticket.id });

    const requester = { email: senderEmail, name: email.fromName || senderEmail.split('@')[0] };
    const { ticket } = await desk.create({ subject: email.subject?.trim() || '(no subject)', body: text, requester, channel: 'email' }, { kind: 'customer', name: requester.name });
    return NextResponse.json({ ok: true, action: 'ticket_created', ticketId: ticket.id }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: safeErrorMessage(err, 'Failed to process email') },
      { status: 500 }
    );
  }
}
